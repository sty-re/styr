/**
 * Verbund mit Pleje: verbinden aus den Einstellungen und über
 * `POST /api/v1/verbund`, trennen auf beiden Seiten und die Kachel auf
 * „Heute“. Ein kleiner Server spielt Pleje und fragt wie das echte bei
 * Styr nach, bevor er zusagt.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer } from '#lib/server/db/schema';
import { schluessel_anlegen, schluessel_aufloesen, system_schluessel_anlegen } from '#lib/server/api_schluessel';
import { direkte_origin_setzen } from '#lib/server/ingress';
import { pflege_deuten, pflege_heute, pflege_vergessen, pleje_lesen } from '#lib/server/pflege';
import { annehmen, eigene_adressen, pleje_stand, trennen, verbinden } from '#lib/server/verbund';
import { adresse_glatt, pleje_deuten } from '#lib/verbund';
import { actions, load as einstellungen_load } from '../src/routes/einstellungen/verbindungen/+page.server';
import { GET as verbund_get, POST as verbund_post } from '../src/routes/api/v1/verbund/+server';
import { DELETE as verbund_delete } from '../src/routes/api/v1/verbund/[app]/+server';
import { load as heute_load } from '../src/routes/heute/+page.server';
import { leeren } from './hilfe';

const SCHLUESSEL = 'pleje_gut';
let server: Server;
let url: string;
/** Was das falsche Pleje weiß und wie es sich verhält. */
let welt: {
	styr: { url: string; schluessel: string; link: string | null } | null;
	anfragen: string[];
	absage: [number, string] | null;
	heute: unknown;
	langsam: number;
	info: Record<string, unknown>;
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
		if (q.headers.authorization !== `Bearer ${SCHLUESSEL}`) return antwort(401, { fehler: 'nein' });
		if (q.url === '/api/v1/info') return antwort(200, { app: 'pleje', version: '0.2.0', instanz_id: 'pleje-1', link: null, ha_pfad: null, ...welt.info });
		if (q.url === '/api/v1/heute') {
			if (welt.langsam) await new Promise((f) => setTimeout(f, welt.langsam));
			return antwort(welt.heute ? 200 : 500, welt.heute);
		}
		if (q.url === '/api/v1/verbund') {
			if (welt.absage) return antwort(welt.absage[0], { fehler: welt.absage[1] });
			const d = JSON.parse(t);
			// Wie das echte: nur, wenn der mitgeschickte Schlüssel bei Styr gilt.
			if (d.app !== 'styr' || !(await schluessel_aufloesen(d.schluessel))) return antwort(422, { fehler: 'Unter dieser Adresse antwortet kein Styr.' });
			welt.styr = { url: d.url, schluessel: d.schluessel, link: d.link };
			return antwort(200, { app: 'pleje', instanz_id: 'pleje-1', version: '0.2.0', link: null, gegenseitig: true });
		}
		if (q.url === '/api/v1/verbund/styr' && q.method === 'DELETE') {
			welt.styr = null;
			return antwort(200, {});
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
	welt = { styr: null, anfragen: [], absage: null, heute: HEUTE, langsam: 0, info: {} };
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const schluessel_zahl = async () => (await db.select().from(apiSchluessel)).length;

async function person() {
	const [b] = await db.insert(benutzer).values({ oidcSub: 'test:anna', benutzername: 'anna', anzeigename: 'Anna' }).returning();
	return b;
}

/** Aktion der Einstellungsseite, angemeldet. */
async function aktion(name: 'verbinden' | 'trennen' | 'kachel', felder: Record<string, string> = {}, locals: Record<string, unknown> = {}) {
	const seite = 'https://styr.example.net/einstellungen/verbindungen';
	const request = new Request(seite, { method: 'POST', body: new URLSearchParams(felder) });
	return (await actions[name]({ request, url: new URL(seite), locals: { benutzer: { id: 'x' }, ...locals } } as never)) as any;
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
		expect(await pleje_lesen()).toMatchObject({ url, instanzId: 'pleje-1', gegenseitig: true, schluesselId: s!.id });
		expect((await einstellungen_load({ locals: {} } as never)) as any).toMatchObject({ pleje: { stand: 'verbunden', url, version: '0.2.0', gegenseitig: true } });
	});

	it('zeigt den Schlüssel nie wieder', async () => {
		await aktion('verbinden', { url, schluessel: SCHLUESSEL });
		expect(JSON.stringify(await einstellungen_load({ locals: {} } as never))).not.toContain(SCHLUESSEL);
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
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: false, schluesselId: null });
		expect(await schluessel_zahl()).toBe(0);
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

describe('Trennen', () => {
	it('sagt es Pleje und nimmt den Schlüssel mit', async () => {
		await aktion('verbinden', { url, schluessel: SCHLUESSEL });
		await aktion('trennen');
		expect(welt.styr).toBeNull();
		expect(await pleje_lesen()).toBeNull();
		expect(await schluessel_zahl()).toBe(0);
		expect(await pleje_stand()).toEqual({ stand: 'aus' });
	});

	it('trennt auch, wenn Pleje nicht mehr da ist', async () => {
		await verbinden({ url, schluessel: SCHLUESSEL, vorschlag: null });
		const { verbindung } = await import('#lib/server/db/schema');
		await db.update(verbindung).set({ url: 'http://127.0.0.1:9' });
		await trennen();
		expect(await pleje_lesen()).toBeNull();
	});
});

describe('/api/v1/verbund', () => {
	const haushalt = { apiBereich: 'haushalt' as const };

	it('nimmt Pleje an und behält dessen eigenen Schlüssel', async () => {
		const s = await system_schluessel_anlegen('Pleje', 'haushalt');
		const r = await verbund_post({
			request: anfrage({ app: 'pleje', url, schluessel: SCHLUESSEL, link: 'https://pleje.example.net' }),
			locals: { ...haushalt, apiSystem: { id: s.id, name: 'Pleje' } }
		} as never);
		expect(r.status).toBe(200);
		const d = await r.json();
		expect(d).toMatchObject({ app: 'styr', gegenseitig: true, link: 'https://styr.example.net' });
		expect(d.schluessel).toBeUndefined();
		expect(await pleje_lesen()).toMatchObject({ url, link: 'https://pleje.example.net', gegenseitig: true });
		// Von Hand angelegt: Den räumt Styr beim Trennen nicht weg.
		await trennen({ von_dort: true });
		expect(await schluessel_aufloesen(s.klartext)).not.toBeNull();
		expect(welt.anfragen).not.toContain('DELETE /api/v1/verbund/styr');
	});

	it('gibt Pleje einen eigenen Schlüssel, wenn Home Assistant vermittelt', async () => {
		const geliehen = await system_schluessel_anlegen('Home Assistant (App)', 'haushalt');
		const d = await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: true, ersetzen: false }, geliehen.id);
		expect(await schluessel_aufloesen(d.schluessel!)).toMatchObject({ name: 'Pleje', bereich: 'haushalt' });
		// Trennen nimmt nur den ausgestellten mit, nicht den von Home Assistant.
		await trennen({ von_dort: true });
		expect(await schluessel_aufloesen(d.schluessel!)).toBeNull();
		expect(await schluessel_aufloesen(geliehen.klartext)).not.toBeNull();
	});

	it('meldet sich Pleje noch einmal, bleibt sein Schlüssel gültig', async () => {
		const d = await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: true, ersetzen: false }, null);
		const s = await schluessel_aufloesen(d.schluessel!);
		await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: false, ersetzen: false }, s!.id);
		expect(await schluessel_aufloesen(d.schluessel!)).not.toBeNull();
		expect(await pleje_lesen()).toMatchObject({ schluesselId: s!.id });
	});

	it('lehnt ein zweites Pleje ab, außer es soll ersetzen', async () => {
		await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: false, ersetzen: false }, null);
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
		const get = async () => (await verbund_get({ locals: haushalt_mit_system } as never)).json();
		expect(await get()).toEqual({ pleje: { stand: 'aus', url: null, gegenseitig: false } });
		await annehmen({ url, schluessel: SCHLUESSEL, link: null, brauche_schluessel: false, ersetzen: false }, null);
		expect(await get()).toEqual({ pleje: { stand: 'verbunden', url, gegenseitig: true } });
		expect((await verbund_delete({ params: { app: 'vink' }, locals: haushalt_mit_system } as never)).status).toBe(404);
		expect((await verbund_delete({ params: { app: 'pleje' }, locals: haushalt_mit_system } as never)).status).toBe(200);
		expect(await get()).toEqual({ pleje: { stand: 'aus', url: null, gegenseitig: false } });
	});

	it('geht mit dem Schlüssel einer Person genauso', async () => {
		const anna = await person();
		await schluessel_anlegen(anna.id, 'Pleje', 'haushalt');
		const r = await verbund_post({ request: anfrage({ app: 'pleje', url, schluessel: SCHLUESSEL }), locals: { benutzer: anna, apiBereich: 'haushalt' } } as never);
		expect(r.status).toBe(200);
		expect(await pleje_lesen()).toMatchObject({ gegenseitig: true, schluesselId: null });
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
