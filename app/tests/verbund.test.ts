/**
 * Verbund mit Pleje: verbinden aus den Einstellungen und über
 * `POST /api/v1/verbund`, trennen auf beiden Seiten und die Kachel auf
 * „Heute“. Ein kleiner Server spielt Pleje und fragt wie das echte bei
 * Styr nach, bevor er zusagt.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer } from '#lib/server/db/schema';
import { schluessel_anlegen, schluessel_aufloesen, system_schluessel_anlegen, verbund_schluessel_aufraeumen } from '#lib/server/api_schluessel';
import { direkte_origin_setzen } from '#lib/server/ingress';
import { person_entfernen } from '#lib/server/personen';
import { pflege_deuten, pflege_heute, pflege_vergessen, pleje_lesen } from '#lib/server/pflege';
import { ANLAUF_S, annehmen, eigene_adressen, einlassen, pleje_stand, trennen, verbinden, verbund_nachholen, VerbundFehler } from '#lib/server/verbund';
import { adresse_glatt, pleje_deuten } from '#lib/verbund';
import { actions, load as einstellungen_load } from '../src/routes/einstellungen/verbindungen/+page.server';
import { instanz_info } from '#lib/server/haushalt';
import { GET as verbund_get, POST as verbund_post } from '../src/routes/api/v1/verbund/+server';
import { DELETE as verbund_delete } from '../src/routes/api/v1/verbund/[app]/+server';
import { herunterfahren, init } from '../src/hooks.server';
import { load as heute_load } from '../src/routes/heute/+page.server';
import { leeren } from './hilfe';

const SCHLUESSEL = 'pleje_gut';
let server: Server;
let url: string;
/** Was das falsche Pleje weiß und wie es sich verhält. */
let welt: {
	styr: { url: string; schluessel: string; link: string | null } | null;
	anfragen: string[];
	/** Kennung, mit der sich Styr zuletzt abgemeldet hat. */
	abgemeldet?: string;
	absage: [number, string] | null;
	/** Was Pleje zu seiner Verbindung mit Styr sagt, wenn man es danach fragt. */
	sicht?: { stand: string; instanz_id?: string };
	bestaetigung?: Record<string, unknown>;
	heute: unknown;
	langsam: number;
	info: Record<string, unknown>;
	/** Läuft, während Styr sich anmeldet. */
	dabei?: () => Promise<unknown>;
	/** Läuft, bevor Pleje ein Trennen von Styr bearbeitet. */
	vor_dem_trennen?: () => Promise<unknown>;
	/** Was statt Pleje auf das Trennen antwortet, etwa ein Proxy davor. */
	statt_trennen?: [number, object];
	/** Schlüssel, die Pleje annimmt. */
	gut: Set<string>;
};

beforeAll(async () => {
	server = createServer(async (q, r) => {
		let t = '';
		for await (const d of q) t += d;
		const antwort = (s: number, d: unknown) => {
			r.writeHead(s, { 'content-type': 'application/json' });
			r.end(JSON.stringify(d));
		};
		welt.anfragen.push(`${q.method} ${q.url}`);
		if (q.url === '/umleitung/api/v1/info') return void r.writeHead(302, { location: '/anmelden' }).end();
		if (q.method === 'DELETE' && welt.statt_trennen) return antwort(...welt.statt_trennen);
		if (!welt.gut.has(q.headers.authorization?.slice(7) ?? '')) return antwort(401, { fehler: 'nein' });
		if (q.url === '/api/v1/info') return antwort(200, { app: 'pleje', version: '0.2.0', instanz_id: 'pleje-1', link: null, ha_pfad: null, ...welt.info });
		if (q.url === '/api/v1/heute') {
			if (welt.langsam) await new Promise((f) => setTimeout(f, welt.langsam));
			return antwort(welt.heute ? 200 : 500, welt.heute);
		}
		if (q.url === '/api/v1/verbund' && q.method === 'GET') return welt.sicht ? antwort(200, { styr: { url: null, gegenseitig: true, ...welt.sicht } }) : antwort(404, {});
		if (q.url === '/api/v1/verbund') {
			if (welt.absage) return antwort(welt.absage[0], { fehler: welt.absage[1] });
			const d = JSON.parse(t);
			// Wie das echte: nur, wenn der mitgeschickte Schlüssel bei Styr gilt.
			if (d.app !== 'styr' || !(await schluessel_aufloesen(d.schluessel))) return antwort(422, { fehler: 'Unter dieser Adresse antwortet kein Styr.' });
			welt.styr = { url: d.url, schluessel: d.schluessel, link: d.link };
			const dabei = welt.dabei;
			welt.dabei = undefined;
			await dabei?.();
			return antwort(200, welt.bestaetigung ?? { app: 'pleje', instanz_id: 'pleje-1', version: '0.2.0', link: null, gegenseitig: true });
		}
		if (q.url === '/api/v1/verbund/styr' && q.method === 'DELETE') {
			welt.abgemeldet = String(q.headers['x-instanz'] ?? '');
			const erst = welt.vor_dem_trennen;
			welt.vor_dem_trennen = undefined;
			await erst?.();
			for (const s of welt.gut) if (s !== SCHLUESSEL) welt.gut.delete(s);
			welt.styr = null;
			return antwort(200, { app: 'styr', getrennt: true });
		}
		antwort(404, {});
	});
	await new Promise<void>((f) => server.listen(0, '127.0.0.1', f));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((f) => server.close(f)));

const HEUTE = {
	heute: '2026-12-22',
	zahlen: { ueberfaellig: 1, woche: 1, bald: 0, spaeter: 3, unbekannt: 0, jetzt: 2 },
	aufgaben: [{ id: 1, titel: 'Filter tauschen' }, { id: 2, titel: 'Entkalken' }]
};

beforeEach(async () => {
	await leeren();
	pflege_vergessen();
	direkte_origin_setzen('https://styr.example.net');
	welt = { styr: null, anfragen: [], absage: null, heute: HEUTE, langsam: 0, info: {}, gut: new Set([SCHLUESSEL]) };
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	// Styr läuft schon eine Weile.
	vi.spyOn(process, 'uptime').mockReturnValue(3600);
});

const schluessel_zahl = async () => (await db.select().from(apiSchluessel)).length;
/** Ein Schlüssel, den nicht der Verbund ausgestellt hat. */
const von_hand = (id: string) => ({ id, fuer: null, von: null, ueber: null });

async function person() {
	const [b] = await db.insert(benutzer).values({ oidcSub: 'test:anna', benutzername: 'anna', anzeigename: 'Anna' }).returning();
	return b;
}

/** Aktion der Einstellungsseite, angemeldet. */
async function aktion(name: 'verbinden' | 'trennen' | 'kachel', felder: Record<string, string> = {}, locals: Record<string, unknown> = {}) {
	const seite = 'https://styr.example.net/einstellungen/verbindungen';
	const request = new Request(seite, { method: 'POST', body: new URLSearchParams(felder) });
	const ich = (await db.select().from(benutzer))[0] ?? (await person());
	return (await actions[name]({ request, url: new URL(seite), locals: { benutzer: ich, ...locals } } as never)) as any;
}

const anfrage = (body: unknown) =>
	new Request('https://styr.example.net/api/v1/verbund', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('Adresse und Antwort deuten', () => {
	it('macht aus dem, was man kopiert, eine Adresse', () => {
		expect(adresse_glatt(' pleje.example.net/geraete ')).toBe('https://pleje.example.net');
		expect(adresse_glatt('http://pleje:3000/')).toBe('http://pleje:3000');
		for (const falsch of ['', 'zwei worte', 'ftp://pleje.example.net', 'https://anna:geheim@pleje.example.net', 'javascript:alert(1)']) expect(adresse_glatt(falsch)).toBeNull();
	});

	it('sagt, woran es liegt', () => {
		expect(pleje_deuten(401, null)).toEqual({ fehler: 'Pleje kennt diesen Schlüssel nicht.' });
		expect(pleje_deuten(302, null)).toHaveProperty('fehler');
		expect(pleje_deuten(503, null)).toEqual({ fehler: 'Pleje meldet einen Fehler (503).' });
		// Auch Styr selbst hat ein /api/v1/info; das ist kein Pleje.
		expect(pleje_deuten(200, { app: 'styr', instanz_id: 'x' })).toEqual({ fehler: 'Unter dieser Adresse antwortet kein Pleje.' });
	});

	it('übernimmt nur Links, die welche sind', () => {
		const info = (d: object) => pleje_deuten(200, { app: 'pleje', instanz_id: 'x', ...d });
		expect(info({ link: 'https://pleje.example.net', ha_pfad: '/app/abc_pleje' })).toMatchObject({
			info: { link: 'https://pleje.example.net', ha_pfad: '/app/abc_pleje' }
		});
		expect(info({ link: 'javascript:alert(1)', ha_pfad: 'https://boese.example' })).toMatchObject({ info: { link: null, ha_pfad: null } });
	});
});

describe('Verbinden aus den Einstellungen', () => {
	it('verbindet beide Seiten mit einer Eingabe', async () => {
		expect(await aktion('verbinden', { url: `${url}/faellig`, schluessel: SCHLUESSEL })).toEqual({ verbunden: true, grund: null });
		expect(welt.styr?.url).toBe('https://styr.example.net');
		const s = await schluessel_aufloesen(welt.styr!.schluessel);
		expect(s).toMatchObject({ name: 'Pleje', system: true, bereich: 'haushalt' });
		expect(await pleje_lesen()).toMatchObject({ url, instanzId: 'pleje-1', gegenseitig: true });
		expect(s!.herkunft.fuer).toBe('pleje');
		expect((await einstellungen_load({ locals: {} } as never)) as any).toMatchObject({ pleje: { stand: 'verbunden', url, version: '0.2.0', gegenseitig: true } });
	});

	it('zeigt den Schlüssel nie wieder', async () => {
		await aktion('verbinden', { url, schluessel: SCHLUESSEL });
		expect(JSON.stringify(await einstellungen_load({ locals: {} } as never))).not.toContain(SCHLUESSEL);
	});

	it.each(['/api/hassio_ingress/sitzung/faellig', '/hassio/ingress/abc_pleje', '/app/abc_pleje', '/ingress/abc_pleje', '/58ade7f9_pleje', '/local_pleje/faellig'])(
		'verlangt bei einer kopierten HA-Adresse (%s) die direkte Adresse, bevor es bei Pleje nachfragt',
		async (pfad) => {
			const adresse = url + pfad;
			const r = await aktion('verbinden', { url: adresse, schluessel: SCHLUESSEL });
			expect(r.status).toBe(400);
			expect(r.data.fehler).toMatch(/direkte Adresse von Pleje/);
			expect(JSON.stringify(r.data)).not.toContain(pfad);
			await expect(annehmen({ url: adresse, schluessel: SCHLUESSEL, link: null, brauche_schluessel: false, ersetzen: false })).rejects.toThrow(/direkte Adresse von Pleje/);
			expect(welt.anfragen).toEqual([]);
			expect(await pleje_lesen()).toBeNull();
		}
	);

	it('ersetzt einen widerrufenen Schlüssel an derselben Adresse erst nach erfolgreicher Prüfung', async () => {
		await aktion('verbinden', { url, schluessel: SCHLUESSEL });
		welt.gut = new Set(['pleje_neu']);
		expect(await pleje_stand()).toMatchObject({ stand: 'fehler' });
		expect((await aktion('verbinden', { url, schluessel: 'falsch' })).status).toBe(400);
		expect((await pleje_lesen())?.schluessel).toBe(SCHLUESSEL);
		expect(await aktion('verbinden', { url, schluessel: 'pleje_neu' })).toEqual({ verbunden: true, grund: null });
		expect(await pleje_stand()).toMatchObject({ stand: 'verbunden', gegenseitig: true });
		expect((await pleje_lesen())?.schluessel).toBe('pleje_neu');
	});

	it('sichert nichts, wenn Adresse oder Schlüssel nicht stimmen', async () => {
		const faelle: [string, string, RegExp][] = [
			['kein ort', SCHLUESSEL, /Bitte die Adresse/],
			[url, 'falsch', /kennt diesen Schlüssel nicht/],
			[url, '', /Schlüssel aus Pleje/],
			[`${url}`, 'mit\numbruch', /ohne Leerzeichen/],
			['http://127.0.0.1:9', SCHLUESSEL, /antwortet niemand/]
		];
		for (const [adresse, schluessel, text] of faelle) {
			const r = await aktion('verbinden', { url: adresse, schluessel });
			expect(r.status).toBe(400);
			expect(r.data.fehler).toMatch(text);
		}
		expect(await pleje_lesen()).toBeNull();
		expect(await schluessel_zahl()).toBe(0);
	});

	it('bleibt in einer Richtung verbunden, wenn Pleje Styr nicht erreicht, und räumt den Schlüssel weg', async () => {
		welt.absage = [422, 'Unter dieser Adresse antwortet niemand.'];
		expect(await aktion('verbinden', { url, schluessel: SCHLUESSEL })).toEqual({ verbunden: true, grund: 'Unter dieser Adresse antwortet niemand.' });
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: false });
		expect(await schluessel_zahl()).toBe(0);
	});

	it.each([{}, { app: 'vink', gegenseitig: true }, { app: 'pleje', gegenseitig: false }])(
		'verlangt auch bei HTTP 200 eine Bestätigung von Pleje (%j)',
		async (antwort) => {
			welt.bestaetigung = antwort;
			expect(await aktion('verbinden', { url, schluessel: SCHLUESSEL })).toEqual({
				verbunden: true,
				grund: 'Pleje hat die Verbindung zu Styr nicht bestätigt.'
			});
			expect(await pleje_lesen()).toMatchObject({ gegenseitig: false });
			expect(await schluessel_zahl()).toBe(0);
		}
	);

	it.each(['', '   '])('verwirft beim Anklopfen eine Zusage ohne eigenen Schlüssel (%j)', async (schluessel) => {
		welt.bestaetigung = { app: 'pleje', gegenseitig: true, schluessel };
		const z = { url, schluessel: SCHLUESSEL, eigene: 'https://styr.example.net', link: null, instanzId: 'pleje-1', davor: null };
		expect(await einlassen(z, {})).toMatchObject({ gegenseitig: false });
		expect(await pleje_lesen()).toBeNull();
		expect(await schluessel_zahl()).toBe(0);
	});

	it('holt nach Freigabe des direkten Ports den Rückweg ohne erneute Schlüsseleingabe nach', async () => {
		const ingress = { ingressPfad: '/api/hassio_ingress/abc' };
		direkte_origin_setzen(null);
		await aktion('verbinden', { url, schluessel: SCHLUESSEL }, ingress);
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: false });
		direkte_origin_setzen('http://ha.lan:3000');
		expect(await aktion('verbinden', { url }, ingress)).toEqual({ verbunden: true, grund: null });
		expect(welt.styr?.url).toBe('http://ha.lan:3000');
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: true });
		expect(await schluessel_zahl()).toBe(1);
	});

	it('nennt über Ingress nie die Adresse der Sitzung', async () => {
		direkte_origin_setzen(null);
		const r = await aktion('verbinden', { url, schluessel: SCHLUESSEL }, { ingressPfad: '/api/hassio_ingress/abc' });
		expect(r.grund).toMatch(/eigene Adresse nicht/);
		expect(welt.anfragen).not.toContain('POST /api/v1/verbund');
	});

	it('fragt nur angemeldete Personen', async () => {
		expect((await aktion('verbinden', { url, schluessel: SCHLUESSEL }, { benutzer: undefined })).status).toBe(401);
		expect((await aktion('trennen', {}, { benutzer: undefined })).status).toBe(401);
	});

	it('schickt den alten Schlüssel nie an eine neue Adresse', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		await expect(verbinden({ url: 'http://127.0.0.1:9', schluessel: '', vorschlag: null })).rejects.toThrow(/Schlüssel aus Pleje/);
		await expect(verbinden({ url, schluessel: '', vorschlag: null })).resolves.toMatchObject({ gegenseitig: true });
		// Neu verbunden heißt neuer Schlüssel, der alte ist weg.
		expect(await schluessel_zahl()).toBe(1);
	});

	it('kennt seine Adressen in der richtigen Reihenfolge und jede einmal', () => {
		expect(eigene_adressen('https://styr.example.net/')).toEqual(['https://styr.example.net']);
		expect(eigene_adressen('http://styr:3000')).toEqual(['http://styr:3000', 'https://styr.example.net']);
	});
});

describe('Wann ein Schlüssel von Pleje endet', () => {
	const altern = (id: string, wie: string) => db.execute(sql`update api_schluessel set angelegt_am = angelegt_am - ${wie}::interval, zuletzt_benutzt_am = zuletzt_benutzt_am - ${wie}::interval where id = ${id}`);
	it('mit der Person, die in den Einstellungen verbunden hat', async () => {
		const [anna, ben] = [await person(), (await db.insert(benutzer).values({ oidcSub: 'test:ben', benutzername: 'ben', anzeigename: 'Ben' }).returning())[0]];
		await aktion('verbinden', { url, schluessel: SCHLUESSEL }, { benutzer: ben });
		expect(await schluessel_aufloesen(welt.styr!.schluessel)).not.toBeNull();
		await person_entfernen(ben.id, anna.id);
		expect(await schluessel_aufloesen(welt.styr!.schluessel)).toBeNull();
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: false });
	});
	it('ein abgelöster erst, wenn Pleje den neuen wirklich benutzt; eine Nachfrage genügt nicht', async () => {
		const alt = await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje' });
		await altern(alt.id, '1 hour');
		const { schluessel: neu } = await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: true, ersetzen: false }, (await schluessel_aufloesen(alt.klartext))!.herkunft);
		await schluessel_aufloesen(neu!, { probe: true });
		expect(await schluessel_zahl()).toBe(2);
		await db.execute(sql`update api_schluessel set zuletzt_benutzt_am = null`);
		await schluessel_aufloesen(neu!);
		expect([await schluessel_zahl(), await schluessel_aufloesen(alt.klartext)]).toEqual([1, null]);
	});
	it('was liegen bleibt, nach einem Tag, aber nie der, der benutzt wird', async () => {
		const [a, b] = [await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje' }), await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje' })];
		await altern(b.id, '2 days');
		await schluessel_aufloesen(a.klartext);
		await verbund_schluessel_aufraeumen();
		expect((await db.select().from(apiSchluessel)).map((s) => s.id)).toEqual([a.id]);
	});
});

describe('Gleichzeitig', () => {
	it('zweimal verbinden: Es bleibt ein Schlüssel, und den hat Pleje', async () => {
		const r = await Promise.all([1, 2, 3].map(() => verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null })));
		expect(r.map((x) => x.gegenseitig)).toEqual([true, true, true]);
		expect(await schluessel_zahl()).toBe(1);
		expect(await schluessel_aufloesen(welt.styr!.schluessel)).not.toBeNull();
	});
	it('wird dabei getrennt, bleibt es getrennt', async () => {
		welt.dabei = () => trennen();
		expect(await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null })).toMatchObject({ gegenseitig: false, grund: expect.stringContaining('getrennt') });
		expect([await pleje_lesen(), await schluessel_zahl()]).toEqual([null, 0]);
		// Pleje hatte schon zugesagt und muss es wieder vergessen.
		expect(welt.anfragen.at(-1)).toBe('DELETE /api/v1/verbund/styr');
	});

	describe('trennen, während sich eine Seite anmeldet: am Ende beide oder keiner', () => {
		const seiner = () => 'pleje_' + Math.random().toString(36).slice(2);
		/** Pleje meldet sich mit einem Schlüssel aus Styr und stellt dafür selbst einen aus, wie das echte. */
		async function pleje_meldet_sich(mit: string, brauche_schluessel: boolean) {
			const s = seiner();
			welt.gut.add(s);
			const h = await schluessel_aufloesen(mit);
			const d = h ? await annehmen({ url, schluessel: s, link: null, brauche_schluessel, ersetzen: false }, h.herkunft).catch(() => null) : null;
			const eigener = d?.schluessel ?? mit;
			// Hat Styr inzwischen getrennt, gilt `s` nicht mehr, und Pleje sagt es Styr.
			if (d && welt.gut.has(s)) welt.styr = { url: 'x', schluessel: eigener, link: null };
			else {
				welt.gut.delete(s);
				const n = d && (await schluessel_aufloesen(eigener));
				if (n) await trennen(n.herkunft);
			}
		}
		const verbinden_ = (schluessel: string) => verbinden({ url, schluessel, vorschlag: null }).catch((f) => {
			// Ist schon getrennt, fehlt beim erneuten Prüfen der Schlüssel; das sagt Styr der Person.
			if (!(f instanceof VerbundFehler)) throw f;
		});
		it.each<[string, ((ha: string) => Promise<unknown>) | null, (ha: string) => Promise<unknown>]>([
			['Pleje meldet sich', null, (ha) => pleje_meldet_sich(ha, false)],
			['Pleje meldet sich mit geliehenem Schlüssel', null, (ha) => pleje_meldet_sich(ha, true)],
			['Styr meldet sich', null, () => verbinden_(SCHLUESSEL)],
			['schon verbunden, Styr prüft neu', () => verbinden_(SCHLUESSEL), () => verbinden_('')],
			['schon von Pleje aus verbunden, Styr prüft neu', (ha) => pleje_meldet_sich(ha, true), () => verbinden_('')]
		])('%s', async (_, vorher, anmelden) => {
			const falsch: unknown[] = [];
			const warten = async (bis: number) => { while (performance.now() < bis) await new Promise((f) => setImmediate(f)); };
			let dauer = 0;
			// Einmal ungestört messen, dann das Trennen gleichmäßig darüber verteilen: So liegt es einmal in jeder Lücke.
			for (let i = -1; i < 40; i++) {
				await leeren();
				welt.styr = null;
				welt.gut = new Set([SCHLUESSEL]);
				const ha = (await system_schluessel_anlegen('Home Assistant (App)', 'haushalt')).klartext;
				await vorher?.(ha);
				const los = performance.now();
				const lauf = anmelden(ha);
				if (i < 0) { await lauf; dauer = performance.now() - los; continue; }
				const spaeter = (dauer * i) / 36;
				await warten(los + spaeter);
				await Promise.all([lauf, trennen()]);
				const v = await pleje_lesen();
				const seiner = welt.styr && (await schluessel_aufloesen((welt.styr as { schluessel: string }).schluessel)) !== null;
				const uebrig = (await db.select().from(apiSchluessel)).filter((s) => s.fuer === 'pleje').length;
				const gut = v ? v.gegenseitig && welt.gut.has(v.schluessel) && seiner : !welt.styr && !uebrig;
				if (!gut) falsch.push({ spaeter, styr: v && { gilt: welt.gut.has(v.schluessel), gegenseitig: v.gegenseitig }, pleje: seiner, uebrig });
			}
			expect(falsch).toEqual([]);
		});
	});

	it('getrennt, und Pleje meldet sich sofort neu: Styr klopft noch einmal an, mit einem Schlüssel, den es gibt', async () => {
		const ha = await system_schluessel_anlegen('Home Assistant (App)', 'haushalt');
		welt.dabei = async () => {
			await trennen();
			welt.gut.add('pleje_neu');
			await annehmen({ url, schluessel: 'pleje_neu', link: null, brauche_schluessel: true, ersetzen: false }, von_hand(ha.id));
		};
		expect(await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null })).toMatchObject({ gegenseitig: true });
		expect(await schluessel_aufloesen(welt.styr!.schluessel)).not.toBeNull();
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: true, schluessel: 'pleje_neu' });
	});
	it('meldet sich Pleje neu, bevor es vom Trennen weiß, nimmt das die neue Verbindung mit: Sie endet auch hier', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		const ha = await system_schluessel_anlegen('Home Assistant (App)', 'haushalt');
		welt.vor_dem_trennen = async () => {
			welt.gut.add('pleje_neu');
			await annehmen({ url, schluessel: 'pleje_neu', link: null, brauche_schluessel: true, ersetzen: false }, von_hand(ha.id));
		};
		await trennen();
		expect([await pleje_lesen(), await schluessel_zahl()]).toEqual([null, 1]);
	});
	it('kommt das Trennen mit einem Schlüssel, der schon abgelöst ist, bleibt die neue Verbindung', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		await trennen({ ...von_hand('00000000-0000-4000-8000-000000000000'), fuer: 'pleje' });
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: true });
	});
	it('wer sich danach neu anmeldet, wartet, bis Pleje vom Trennen weiß', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		let weiter = () => {};
		welt.vor_dem_trennen = () => new Promise<void>((f) => (weiter = f));
		welt.anfragen = [];
		const weg = trennen();
		await vi.waitFor(() => expect(welt.anfragen).toContain('DELETE /api/v1/verbund/styr'));
		const wieder = verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		await new Promise((f) => setTimeout(f, 40));
		expect(welt.anfragen).toEqual(['DELETE /api/v1/verbund/styr']);
		weiter();
		await Promise.all([weg, wieder]);
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: true });
		expect(await schluessel_aufloesen(welt.styr!.schluessel)).not.toBeNull();
	});
	it('ein Schlüssel ist so alt, wie er wirklich ist, auch wenn die Transaktion schon länger wartet', async () => {
		const nach_beginn = await db.transaction(async (tx) => {
			await tx.execute(sql`select pg_sleep(0.05)`);
			const { id } = await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje' }, tx);
			const [z] = await tx.select({ ms: sql<string>`extract(epoch from ${apiSchluessel.angelegtAm} - now()) * 1000` }).from(apiSchluessel).where(eq(apiSchluessel.id, id));
			return Number(z.ms);
		});
		expect(nach_beginn).toBeGreaterThan(30);
	});
});

describe('Trennen', () => {
	it('sagt es Pleje und nimmt den Schlüssel mit', async () => {
		await aktion('verbinden', { url, schluessel: SCHLUESSEL });
		await aktion('trennen');
		expect(welt.styr).toBeNull();
		expect(await pleje_lesen()).toBeNull();
		expect(await schluessel_zahl()).toBe(0);
		expect(await pleje_stand()).toEqual({ stand: 'aus' });
	});

	it.each([[{ stand: 'verbunden' }, true], [{ stand: 'aus' }, false], [{ stand: 'fehler' }, false], [{ stand: 'verbunden', instanz_id: 'styr-2' }, false], [undefined, true]])('sagt Pleje %j, zeigt Styr gegenseitig: %s', async (sicht, gegenseitig) => {
		// Etwa weil jemand in Styr den Schlüssel widerrufen hat, mit dem Pleje hereinkommt.
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		welt.sicht = sicht;
		expect(await pleje_stand()).toMatchObject({ stand: 'verbunden', gegenseitig });
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: true });
	});

	it('nennt den Rückweg nicht verloren, nur weil Pleje Styr beim Neustart nicht erreicht hat', async () => {
		// Pleje merkt sich die Antwort 30 Sekunden lang.
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		welt.sicht = { stand: 'fehler' };
		vi.mocked(process.uptime).mockReturnValue(ANLAUF_S - 1);
		expect(await pleje_stand()).toMatchObject({ stand: 'verbunden', gegenseitig: true });
		vi.mocked(process.uptime).mockReturnValue(ANLAUF_S);
		expect(await pleje_stand()).toMatchObject({ stand: 'verbunden', gegenseitig: false });
		// Getrennt ist getrennt, auch gleich nach dem Start.
		vi.mocked(process.uptime).mockReturnValue(1);
		welt.sicht = { stand: 'aus' };
		expect(await pleje_stand()).toMatchObject({ stand: 'verbunden', gegenseitig: false });
	});

	it('kennen sich beide, weil auch Pleje Styr von Hand eingetragen hat, steht nicht „einseitig“ da', async () => {
		// Pleje erreicht Styr nicht unter ORIGIN, sondern nur unter der Adresse, die dort jemand eingetippt hat.
		welt.absage = [422, 'Unter dieser Adresse antwortet niemand.'];
		expect(await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null })).toMatchObject({ gegenseitig: false });
		const { instanz_id } = await instanz_info();
		for (const [sicht, gegenseitig] of [[{ stand: 'verbunden', instanz_id }, true], [{ stand: 'fehler', instanz_id }, false], [{ stand: 'verbunden', instanz_id: 'styr-2' }, false], [{ stand: 'verbunden' }, false]] as const) {
			welt.sicht = sicht;
			expect(await pleje_stand(), JSON.stringify(sicht)).toMatchObject({ stand: 'verbunden', gegenseitig });
		}
		vi.mocked(process.uptime).mockReturnValue(1);
		welt.sicht = { stand: 'fehler', instanz_id };
		expect(await pleje_stand()).toMatchObject({ gegenseitig: false });
	});

	it('erreicht Pleje Styr nach einem Umzug nicht mehr, meldet sich Styr beim Start neu an. Hat es getrennt, bleibt es dabei', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		direkte_origin_setzen('https://styr.neu.example.net');
		const angemeldet = () => welt.anfragen.filter((a) => a === 'POST /api/v1/verbund').length;
		for (const stand of ['verbunden', 'aus']) {
			welt.sicht = { stand };
			await verbund_nachholen();
		}
		expect(angemeldet()).toBe(1);
		welt.sicht = { stand: 'fehler' };
		await verbund_nachholen();
		expect(angemeldet()).toBe(2);
		expect(welt.styr).toMatchObject({ url: 'https://styr.neu.example.net' });
	});

	it('sieht nach dem Start nach und dann jeden Tag, bis Styr ausgeht', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		welt.sicht = { stand: 'verbunden' };
		const gefragt = () => welt.anfragen.filter((a) => a === 'GET /api/v1/verbund').length;
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
		try {
			await init();
			// Pleje antwortet aus einem Stand, der bis zu 30 Sekunden alt ist. Früher gefragt, wäre es noch der von vor dem Umzug.
			await vi.advanceTimersByTimeAsync(40_000);
			// Läuft der Reihe nach: Hätte Styr schon gefragt, wäre es danach fertig.
			await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
			expect(gefragt()).toBe(0);
			for (const [nach, oft] of [[10_000, 1], [24 * 3600_000, 2]]) {
				await vi.advanceTimersByTimeAsync(nach);
				await vi.waitFor(() => expect(gefragt()).toBe(oft));
			}
			await herunterfahren();
			await vi.advanceTimersByTimeAsync(48 * 3600_000);
			expect(gefragt()).toBe(2);
		} finally {
			vi.useRealTimers();
		}
	});

	it.each([
		['ein Proxy leitet um', [301, {}]],
		['der Proxy findet Pleje nicht', [404, { fehler: '404' }]],
		['es antwortet eine Anmeldeseite', [200, {}]],
		['davor steht ein Kennwort', [401, {}]]
	] as [string, [number, object]][])('sagt beim Trennen, wenn Pleje es nicht bestätigt: %s', async (_, statt_trennen) => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		welt.statt_trennen = statt_trennen;
		expect(await aktion('trennen')).toEqual({ getrennt: true, grund: 'Getrennt. Pleje hat es nicht bestätigt. Trenne dort auch.' });
		expect(await pleje_lesen()).toBeNull();
	});

	it.each([
		['dort ist schon getrennt', 401],
		['der Schlüssel durfte nur lesen, und Pleje kannte Styr nie', 403]
	])('sagt nichts, wenn Pleje selbst ablehnt: %s', async (_, status) => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		welt.statt_trennen = [status, { fehler: 'Dieser Schlüssel gilt nicht (mehr).' }];
		expect(await aktion('trennen')).toEqual({ getrennt: true });
	});

	it('trennt auch, wenn Pleje nicht mehr da ist', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		const { verbindung } = await import('#lib/server/db/schema');
		await db.update(verbindung).set({ url: 'http://127.0.0.1:9' });
		// Pleje kennt Styr dann noch. Das steht dort, wo man getrennt hat.
		expect(await aktion('trennen')).toMatchObject({ getrennt: true, grund: expect.stringContaining('Trenne dort auch') });
		expect(await pleje_lesen()).toBeNull();
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		expect(await aktion('trennen')).toEqual({ getrennt: true });
	});
});

describe('/api/v1/verbund', () => {
	const haushalt = { apiBereich: 'haushalt' as const };

	it('setzt jemand in Pleje einen eigenen Schlüssel ein, endet der, den Styr ihm davor gab. Sonst wäre er nach dem Widerruf noch da und Styr meldete sich neu', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		const { id } = await schluessel_anlegen((await person()).id, 'Von Hand', 'haushalt');
		await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: false, ersetzen: false }, { id, von: null, fuer: null, ueber: null });
		expect((await db.select().from(apiSchluessel)).map((s) => s.name)).toEqual(['Von Hand']);
	});

	it('nimmt Pleje an und behält dessen eigenen Schlüssel', async () => {
		const s = await system_schluessel_anlegen('Pleje', 'haushalt');
		const r = await verbund_post({
			request: anfrage({ app: 'pleje', url, schluessel: SCHLUESSEL, link: 'https://pleje.example.net' }),
			locals: { ...haushalt, apiSystem: { id: s.id, name: 'Pleje' }, apiSchluessel: von_hand(s.id) }
		} as never);
		expect(r.status).toBe(200);
		const d = await r.json();
		expect(d).toMatchObject({ app: 'styr', gegenseitig: true, link: 'https://styr.example.net' });
		expect(d.schluessel).toBeUndefined();
		expect(await pleje_lesen()).toMatchObject({ url, link: 'https://pleje.example.net', gegenseitig: true });
		// Von Hand angelegt: Den räumt Styr beim Trennen nicht weg.
		await trennen(von_hand(s.id));
		expect(await schluessel_aufloesen(s.klartext)).not.toBeNull();
	});

	it('gibt Pleje einen eigenen Schlüssel, wenn Home Assistant vermittelt', async () => {
		const geliehen = await system_schluessel_anlegen('Home Assistant (App)', 'haushalt');
		const d = await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: true, ersetzen: false }, von_hand(geliehen.id));
		const seiner = await schluessel_aufloesen(d.schluessel!);
		expect(seiner).toMatchObject({ name: 'Pleje', bereich: 'haushalt' });
		// Trennen nimmt nur den ausgestellten mit, nicht den von Home Assistant. Kommt es damit, weiß Pleje es schon.
		await trennen(seiner!.herkunft);
		expect(welt.anfragen).not.toContain('DELETE /api/v1/verbund/styr');
		expect(await schluessel_aufloesen(d.schluessel!)).toBeNull();
		expect(await schluessel_aufloesen(geliehen.klartext)).not.toBeNull();
	});

	it('meldet sich Pleje noch einmal, bleibt sein Schlüssel gültig', async () => {
		const geliehen = await system_schluessel_anlegen('Home Assistant (App)', 'haushalt');
		const d = await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: true, ersetzen: false }, von_hand(geliehen.id));
		const s = await schluessel_aufloesen(d.schluessel!);
		await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: false, ersetzen: false }, s!.herkunft);
		expect(await schluessel_aufloesen(d.schluessel!)).not.toBeNull();
	});

	it('ein eingetauschter Schlüssel endet mit dem, über den er kam', async () => {
		const [anna, ben] = [await person(), (await db.insert(benutzer).values({ oidcSub: 'test:ben', benutzername: 'ben', anzeigename: 'Ben' }).returning())[0]];
		const seiner = await schluessel_anlegen(ben.id, 'Kurzbefehl', 'haushalt');
		const tauschen = async (klartext: string) =>
			(await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: true, ersetzen: false }, (await schluessel_aufloesen(klartext))!.herkunft)).schluessel!;
		const erster = await tauschen(seiner.klartext);
		// Pleje tauscht noch einmal, mit seinem eigenen: Die Herkunft bleibt.
		const zweiter = await tauschen(erster);
		expect((await schluessel_aufloesen(zweiter))?.name).toBe('Pleje');
		await person_entfernen(ben.id, anna.id);
		expect(await schluessel_aufloesen(zweiter)).toBeNull();
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: false });
	});

	it('ohne Schlüssel gibt es keinen im Tausch', async () => {
		const anna = await person();
		const r = await verbund_post({ request: anfrage({ app: 'pleje', url, schluessel: SCHLUESSEL, brauche_schluessel: true }), locals: { benutzer: anna } } as never);
		expect(r.status).toBe(403);
		expect(await schluessel_zahl()).toBe(0);
	});

	it('trennt jemand anders, erfährt Pleje es', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		const ha = await system_schluessel_anlegen('Home Assistant (App)', 'haushalt');
		await verbund_delete({ params: { app: 'pleje' }, locals: { ...haushalt, apiSystem: { id: ha.id, name: 'HA' }, apiSchluessel: von_hand(ha.id) } } as never);
		expect(welt.anfragen.at(-1)).toBe('DELETE /api/v1/verbund/styr');
		expect(welt.styr).toBeNull();
	});

	it('meldet sich ein anderes Pleje ab, das Styr nie angenommen hat, bleibt die Verbindung', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		const s = await system_schluessel_anlegen('Zweites Pleje', 'haushalt');
		const abmelden = (instanz: string) =>
			verbund_delete({ params: { app: 'pleje' }, request: new Request('https://styr.example.net/', { headers: { 'x-instanz': instanz } }), locals: { ...haushalt, apiSystem: { id: s.id, name: 'Pleje' }, apiSchluessel: von_hand(s.id) } } as never);
		await abmelden('pleje-2');
		expect(welt.anfragen).not.toContain('DELETE /api/v1/verbund/styr');
		expect(await schluessel_aufloesen(welt.styr!.schluessel)).not.toBeNull();
		await abmelden('pleje-1');
		expect(await pleje_lesen()).toBeNull();
		// Auch Styr sagt dazu, wer sich abmeldet.
		expect(welt.abgemeldet).toBe((await instanz_info()).instanz_id);
	});

	it('ein anderes Pleje eingetragen: Was das alte bekommen hat, gilt nicht mehr, auch wenn der Rückweg fehlt', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		const seiner = welt.styr!.schluessel;
		welt.info = { instanz_id: 'pleje-2' };
		welt.absage = [422, 'Unter dieser Adresse antwortet kein Styr.'];
		expect(await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null })).toMatchObject({ gegenseitig: false });
		expect(await schluessel_aufloesen(seiner)).toBeNull();
		// Dasselbe Pleje noch einmal eingetragen: Sein Schlüssel bleibt.
		welt.absage = null;
		welt.bestaetigung = { app: 'pleje', gegenseitig: true };
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		const neu = welt.styr!.schluessel;
		welt.absage = [422, 'Unter dieser Adresse antwortet kein Styr.'];
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		expect(await schluessel_aufloesen(neu)).not.toBeNull();
	});

	it('lehnt ein zweites Pleje ab, außer es soll ersetzen', async () => {
		await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: false, ersetzen: false });
		const { verbindung } = await import('#lib/server/db/schema');
		await db.update(verbindung).set({ url: 'https://anderes.example.net', instanzId: 'pleje-2' });
		const zweites = { app: 'pleje', url, schluessel: SCHLUESSEL };
		expect((await verbund_post({ request: anfrage(zweites), locals: haushalt_mit_system } as never)).status).toBe(409);
		expect((await verbund_post({ request: anfrage({ ...zweites, ersetzen: true }), locals: haushalt_mit_system } as never)).status).toBe(200);
		// Dieselbe Instanz unter neuer Adresse ist kein zweites Pleje.
		await db.update(verbindung).set({ url: 'https://alt.example.net' });
		expect((await verbund_post({ request: anfrage(zweites), locals: haushalt_mit_system } as never)).status).toBe(200);
	});

	it('weist Falsches ab', async () => {
		const post = async (body: unknown, locals: unknown = haushalt_mit_system) => (await verbund_post({ request: anfrage(body), locals } as never)).status;
		expect(await post({ app: 'pleje', url, schluessel: SCHLUESSEL }, {})).toBe(401);
		expect(await post({ app: 'pleje', url, schluessel: SCHLUESSEL }, { ...haushalt_mit_system, apiBereich: 'liste' })).toBe(403);
		expect(await post({ app: 'vink', url, schluessel: SCHLUESSEL })).toBe(400);
		expect(await post({ app: 'pleje', url })).toBe(400);
		expect(await post({ app: 'pleje', url, schluessel: 'falsch' })).toBe(422);
		expect(await pleje_lesen()).toBeNull();
	});

	it('zeigt den Stand und trennt', async () => {
		const kvit = { stand: 'aus', url: null };
		const get = async () => (await verbund_get({ locals: haushalt_mit_system } as never)).json();
		expect(await get()).toEqual({ pleje: { stand: 'aus', url: null, gegenseitig: false }, kvit });
		await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: false, ersetzen: false });
		expect(await get()).toEqual({ pleje: { stand: 'verbunden', url, gegenseitig: true, instanz_id: 'pleje-1' }, kvit });
		expect((await verbund_delete({ params: { app: 'vink' }, locals: haushalt_mit_system } as never)).status).toBe(404);
		expect((await verbund_delete({ params: { app: 'pleje' }, locals: haushalt_mit_system } as never)).status).toBe(200);
		expect(await get()).toEqual({ pleje: { stand: 'aus', url: null, gegenseitig: false }, kvit });
	});

	it('geht mit dem Schlüssel einer Person genauso', async () => {
		const anna = await person();
		await schluessel_anlegen(anna.id, 'Pleje', 'haushalt');
		const r = await verbund_post({ request: anfrage({ app: 'pleje', url, schluessel: SCHLUESSEL }), locals: { benutzer: anna, apiBereich: 'haushalt' } } as never);
		expect(r.status).toBe(200);
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: true });
	});
});

const haushalt_mit_system = { apiBereich: 'haushalt' as const, apiSystem: { id: '00000000-0000-4000-8000-000000000000', name: 'Test' } };

describe('Kachel „Pflege“ auf Heute', () => {
	const kachel = async () => ((await heute_load({} as never)) as any).pflege;

	it('fehlt ohne Verbindung', async () => {
		expect(await kachel()).toBeNull();
		expect(welt.anfragen).toEqual([]);
	});

	it('zeigt Zahl und Namen und führt nach Pleje', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		expect(await kachel()).toEqual({ jetzt: 2, ueberfaellig: 1, namen: ['Filter tauschen', 'Entkalken'], link: url, ha_pfad: null });
	});

	it('blendet sich je Person aus', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		const anna = await person();
		await aktion('kachel', { an: 'aus' }, { benutzer: anna });
		const [z] = await db.select().from(benutzer);
		expect(z.pflegeZeigen).toBe(false);
		expect(((await heute_load({ locals: { benutzer: z } } as never)) as any).pflege).toBeNull();
		expect((await einstellungen_load({ locals: { benutzer: z } } as never)) as any).toMatchObject({ pflege_zeigen: false, pleje: { stand: 'verbunden' } });
		expect(await kachel()).toMatchObject({ jetzt: 2 });
	});

	it('verwendet nach Wechsel zu Ingress sofort den neuen Link und verwirft den veralteten Direktlink', async () => {
		welt.info = { link: 'https://pleje.example.net' };
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		expect(await kachel()).toMatchObject({ link: 'https://pleje.example.net', ha_pfad: null });
		welt.info = { ha_pfad: '/app/abc_pleje', link: null };
		expect(await pleje_stand()).toMatchObject({ stand: 'verbunden', link: null });
		expect(await kachel()).toMatchObject({ link: null, ha_pfad: '/app/abc_pleje' });
	});

	it('führt in Home Assistant auf die Seite dort', async () => {
		welt.info = { ha_pfad: '/app/abc_pleje' };
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		expect(await kachel()).toMatchObject({ link: null, ha_pfad: '/app/abc_pleje' });
	});

	it('hält die Seite nicht auf, wenn Pleje langsam ist oder ausfällt', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		welt.langsam = 3000;
		const los = Date.now();
		expect(await kachel()).toBeNull();
		expect(Date.now() - los).toBeLessThan(2000);
		pflege_vergessen();
		welt.langsam = 0;
		welt.heute = null;
		expect(await kachel()).toBeNull();
	});

	it('fragt innerhalb von 20 Sekunden nur einmal und danach im Hintergrund', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		await Promise.all([pflege_heute(), pflege_heute()]);
		await pflege_heute();
		const fragen = () => welt.anfragen.filter((a) => a === 'GET /api/v1/heute').length;
		expect(fragen()).toBe(1);
		welt.heute = { ...HEUTE, zahlen: { ...HEUTE.zahlen, jetzt: 1 } };
		const uhr = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
		expect((await pflege_heute())?.jetzt).toBe(2);
		await vi.waitFor(async () => expect((await pflege_heute())?.jetzt).toBe(1));
		uhr.mockRestore();
		expect(fragen()).toBe(2);
	});

	it('verträgt eine Antwort, die nicht passt', () => {
		expect(pflege_deuten(null)).toBeNull();
		expect(pflege_deuten({ zahlen: {} })).toEqual({ jetzt: 0, ueberfaellig: 0, namen: [] });
		expect(pflege_deuten({ zahlen: { jetzt: 'viele' }, aufgaben: [null, { titel: 3 }, { titel: 'Entkalken' }] })).toEqual({ jetzt: 0, ueberfaellig: 0, namen: ['Entkalken'] });
	});
});
