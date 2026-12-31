/** Anklopfen (lib/server/klopfen.ts): die gemeinsamen Abläufe mit Pleje und mit Kvit, was offene Seiten und die Mitteilung davon haben, und was der enge Schlüssel von Kvit darf. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, ne, or } from 'drizzle-orm';
import * as anklopfen from '../src/routes/api/v1/anklopfen/+server';
import * as info from '../src/routes/api/v1/info/+server';
import * as verbund_weg from '../src/routes/api/v1/verbund/+server';
import * as verbund_app from '../src/routes/api/v1/verbund/[app]/+server';
import { load as seite_laden } from '../src/routes/einstellungen/verbindungen/+page.server';
import * as befehl from '../src/routes/api/v1/befehle/[name]/+server';
import { GET as umsehen } from '../src/routes/einstellungen/verbindungen/klopfen/+server';
import { GET as live } from '../src/routes/live/+server';
import { handle } from '../src/hooks.server';
import { klopfschluessel_loeschen, schluessel_aufloesen, schluessel_ausstellen, schluessel_loeschen, schluessel_widerrufen, system_schluessel_anlegen, system_schluessel_liste } from '#lib/server/api_schluessel';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer, pushAnmeldung, verbindung } from '#lib/server/db/schema';
import { direkte_origin_setzen } from '#lib/server/ingress';
import { ablehnen, erlauben, FRIST, gaeste, klopfen, klopfen_vergessen } from '#lib/server/klopfen';
import { kvit_annehmen, kvit_eintauschen, kvit_trennen, kvit_verbindung } from '#lib/server/kvit';
import { zuhoeren } from '#lib/server/live';
import { pflege_vergessen } from '#lib/server/pflege';
import { leeren } from './hilfe';
import { klopf_tests, nebenan, seine } from './klopfen_gemeinsam';

const umgebung = vi.hoisted(() => ({ eigene: undefined as string | undefined }));
vi.mock('$app/env/private', async (echt) => ({
	...((await echt()) as object),
	get EIGENE_ADRESSE() {
		return umgebung.eigene;
	}
}));
const verschickt = vi.hoisted(() => vi.fn(async (_wem: string, _m: { titel: string; text?: string }, _wie?: { eilig?: boolean }) => 1));
vi.mock('#lib/server/push', async (echt) => ({ ...((await echt()) as object), an_benutzer: verschickt }));

const STYR = 'https://styr.example.net';
const WEGE: Record<string, Record<string, unknown>> = { '/api/v1/anklopfen': anklopfen, '/api/v1/info': info, '/api/v1/verbund': verbund_weg, '/api/v1/verbund/pleje': verbund_app, '/api/v1/verbund/kvit': verbund_app, '/api/v1/befehle/kassenbon.wissen': befehl, '/api/v1/befehle/liste.eintragen': befehl };
async function rufen(method: string, pfad: string, o: { token?: string; body?: unknown } = {}) {
	const url = new URL(pfad, STYR);
	const request = new Request(url, { method, headers: { 'content-type': 'application/json', ...(o.token ? { authorization: `Bearer ${o.token}` } : {}) }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
	const event = { request, url, locals: {}, params: { app: /\/verbund\/(\w+)$/.exec(url.pathname)?.[1], name: /\/befehle\/(.+)$/.exec(url.pathname)?.[1] }, route: { id: null }, isDataRequest: false, cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }, getClientAddress: () => '127.0.0.1' };
	const r = await handle({ event: event as never, resolve: (async (e: unknown) => (WEGE[url.pathname][method] as (e: unknown) => Promise<Response>)(e)) as never });
	return { status: r.status, daten: (await r.json()) as Record<string, any> };
}

async function anfang() {
	await leeren();
	pflege_vergessen();
	verschickt.mockClear();
	return (await db.insert(benutzer).values({ oidcSub: 'test:anna', benutzername: 'anna', anzeigename: 'Anna' }).returning())[0];
}
const adressen = (origin: string, eigene?: string) => {
	umgebung.eigene = eigene;
	direkte_origin_setzen(origin);
};
const zu: [string, string][] = [['GET', '/api/v1/verbund'], ['GET', '/api/v1/heute'], ['GET', '/api/v1/vorrat'], ['POST', '/api/v1/liste'], ['GET', '/api/v1/befehle'], ['GET', '/api/liste'], ['POST', '/api/mcp'], ['DELETE', '/api/v1/verbund/vink'], ['GET', '/api/v1/ereignisse'], ['GET', '/metrics']];

describe('Mit Pleje', () => klopf_tests({
	er: 'pleje',
	rufen,
	anfang,
	adressen,
	eintragen: async (v) => void (await db.insert(verbindung).values({ app: 'pleje', ...v }).onConflictDoUpdate({ target: verbindung.app, set: v })),
	verbindung: async () => ((await db.select().from(verbindung))[0] as never) ?? null,
	schluessel: () => db.select().from(apiSchluessel).where(eq(apiSchluessel.fuer, 'pleje')),
	altern: (ms) => db.update(apiSchluessel).set({ angelegtAm: new Date(Date.now() - ms) }),
	widerrufen: (id) => schluessel_widerrufen(id, crypto.randomUUID()),
	beim_start: klopfschluessel_loeschen,
	liste: system_schluessel_liste,
	bereich: 'haushalt',
	zu: [...zu, ['DELETE', '/api/v1/verbund/kvit'], ['POST', '/api/v1/befehle/kassenbon.wissen']]
}));

describe('Mit Kvit', () => klopf_tests({
	er: 'kvit',
	einseitig: 'gibt',
	rufen,
	anfang,
	adressen,
	/** `schluessel` ist hier die Kennung dessen, den Kvit von Styr hat. */
	async eintragen({ url, schluessel: id }) {
		if (!(await db.$count(apiSchluessel, eq(apiSchluessel.id, id)))) await system_schluessel_anlegen('Kvit', 'kassenbon', { id });
		const werte = { url, schluessel: '', gegenseitig: true, schluesselId: id };
		await db.insert(verbindung).values({ app: 'kvit', ...werte }).onConflictDoUpdate({ target: verbindung.app, set: werte });
		await schluessel_loeschen(and(eq(apiSchluessel.bereich, 'kassenbon'), ne(apiSchluessel.id, id)), db);
	},
	verbindung: async () => {
		const da = await kvit_verbindung();
		return da && { ...da, gegenseitig: true };
	},
	schluessel: () => db.select().from(apiSchluessel).where(or(eq(apiSchluessel.fuer, 'kvit'), eq(apiSchluessel.bereich, 'kassenbon'))),
	altern: (ms) => db.update(apiSchluessel).set({ angelegtAm: new Date(Date.now() - ms) }),
	widerrufen: (id) => schluessel_widerrufen(id, crypto.randomUUID()),
	beim_start: klopfschluessel_loeschen,
	liste: system_schluessel_liste,
	bereich: 'kassenbon',
	zu: [...zu, ['DELETE', '/api/v1/verbund/pleje'], ['POST', '/api/v1/befehle/kassenbon.wissen']]
}));

it('Der Schlüssel vom Klopfen gehört Pleje: Kvit trägt er weder ein noch aus', async () => {
	const kvits = await system_schluessel_anlegen('Kvit');
	expect((await rufen('POST', '/api/v1/verbund', { token: kvits.klartext, body: { app: 'kvit', url: 'https://kvit.example.net' } })).status).toBe(200);
	const klopf = await system_schluessel_anlegen('Pleje', 'klopfen', { fuer: 'pleje' });
	expect((await rufen('POST', '/api/v1/verbund', { token: klopf.klartext, body: { app: 'kvit', url: 'https://boese.example.org' } })).status).toBe(403);
	expect((await rufen('DELETE', '/api/v1/verbund/kvit', { token: klopf.klartext })).status).toBe(403);
	expect(await db.select({ app: verbindung.app, url: verbindung.url }).from(verbindung)).toEqual([{ app: 'kvit', url: 'https://kvit.example.net' }]);
	expect((await rufen('GET', '/api/v1/verbund', { token: kvits.klartext })).daten.kvit).toMatchObject({ stand: 'verbunden' });
});

const klopft = (wer: string | null = null) => rufen('POST', '/api/v1/anklopfen', { body: { app: 'pleje', url: 'https://pleje.example.net', schluessel: seine('pleje').KLOPF, zahl: '47', wer } });

it('Die Mitteilung geht zuerst an die Person, die in Pleje getippt hat, und heißt hier niemand so, an alle', async () => {
	const [anna, ben] = [(await db.select().from(benutzer))[0], (await db.insert(benutzer).values({ oidcSub: 'test:ben', benutzername: 'ben', anzeigename: 'Ben' }).returning())[0]];
	for (const [i, b] of [anna, ben].entries()) await db.insert(pushAnmeldung).values({ benutzerId: b.id, endpunkt: `https://push.example.net/${i}`, p256dh: 'p', auth: 'a' });
	nebenan();
	await klopft('ANNA');
	await vi.waitFor(() => expect(verschickt).toHaveBeenCalledTimes(1));
	expect(verschickt.mock.calls[0]).toMatchObject([anna.id, { titel: 'Pleje möchte sich verbinden', text: 'Zahl 47. Antippen zum Erlauben.', pfad: '/heute' }, { eilig: true }]);
	await klopft();
	await vi.waitFor(() => expect(verschickt).toHaveBeenCalledTimes(3));
});

it('Offene Seiten erfahren es sofort, und wer erst jetzt kommt, gleich beim Verbinden', async () => {
	nebenan();
	const gehoert: string[] = [];
	const ab = zuhoeren((b) => gehoert.push(b));
	const anfang = async () => {
		const strom = (await live({ request: new Request(`${STYR}/live`) } as never)).body!.getReader();
		const teile = [await strom.read(), await Promise.race([strom.read(), new Promise<{ value?: Uint8Array }>((f) => setTimeout(() => f({}), 40))])];
		await strom.cancel();
		return teile.map((t) => new TextDecoder().decode(t.value)).join('');
	};
	expect(await anfang()).not.toContain('klopfen');
	await klopft();
	expect(await anfang()).toContain('event: klopfen');
	await ablehnen('pleje', (await gaeste())[0].nr);
	ab();
	expect(gehoert).toEqual(['klopfen', 'klopfen']);
	expect(await anfang()).not.toContain('klopfen');
});

describe('Der Schlüssel, den Kvit beim Anklopfen bekommt', () => {
	const KVIT = 'https://kvit.example.net';
	const kvits = () => system_schluessel_anlegen('Kvit', 'kassenbon');
	const meldet_sich = (token: string, url = KVIT) => rufen('POST', '/api/v1/verbund', { token, body: { app: 'kvit', url } });
	beforeEach(async () => {
		await anfang();
		klopfen_vergessen();
		Object.assign(FRIST, { hinaus: 300_000, herein: 270_000, suchen: 200, pruefen: 200, fragen: 400, karte: 0, nochmal: [5, 5] });
		adressen(STYR);
		for (const m of ['log', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {});
	});
	afterEach(() => {
		klopfen_vergessen();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('erkennt Kvit auf demselben Home Assistant ohne freigegebenen Styr-Port', async () => {
		direkte_origin_setzen(null);
		umgebung.eigene = 'http://caed59fb-styr:3000';
		const karte = async (von: string) => (await rufen('GET', '/api/v1/anklopfen?von=' + encodeURIComponent(von))).daten;
		expect(await karte('http://8a37b347-kvit:3000')).toEqual({ app: 'styr', nachbar: true });
		expect(await karte('http://caed59fb-kvit:3000')).toEqual({ app: 'styr', nachbar: false });
	});

	it('öffnet nur, was ein Kassenbon braucht', async () => {
		const { klartext: token } = await kvits();
		expect((await rufen('POST', '/api/v1/befehle/kassenbon.wissen', { token, body: {} })).daten.ergebnis).toHaveProperty('orte');
		expect((await rufen('GET', '/api/v1/info', { token })).daten.bereich).toBe('kassenbon');
		for (const [m, w] of [...zu, ['POST', '/api/v1/befehle/liste.eintragen'], ['POST', '/api/v1/befehle/kassenbon.wissen/x'], ['GET', '/api/v1/befehle/kassenbon.wissen'], ['DELETE', '/api/v1/verbund/pleje']] as const)
			expect(await rufen(m, w, { token, body: m === 'GET' ? undefined : {} }), `${m} ${w}`).toEqual({ status: 403, daten: { fehler: 'Dieser Schlüssel gilt nur für Kassenbons.' } });
		// Als Pleje trägt er auch niemanden ein.
		expect((await rufen('POST', '/api/v1/verbund', { token, body: { app: 'pleje', url: KVIT, schluessel: 'pleje_x' } })).status).toBe(403);
	});

	it('Benutzt Kvit seinen, bleiben die von Pleje, wie sie sind', async () => {
		const vorhin = new Date(Date.now() - 3600_000);
		const plejes = await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje' });
		await db.update(apiSchluessel).set({ angelegtAm: vorhin });
		const k = await kvits();
		await rufen('POST', '/api/v1/befehle/kassenbon.wissen', { token: k.klartext, body: {} });
		expect(await schluessel_aufloesen(plejes.klartext)).toMatchObject({ bereich: 'haushalt' });
	});
	it('Auch nach dem Zurückspielen: Die Fassung davor räumt die von Pleje weg, sobald an dem, der benutzt wird, `fuer` steht', async () => {
		const [anna] = await db.select().from(benutzer);
		const steht = async () => {
			const [k, ...mehr] = await db.select().from(apiSchluessel).where(eq(apiSchluessel.bereich, 'kassenbon'));
			expect([k.fuer, mehr]).toEqual([null, []]);
			await kvit_trennen();
		};
		// Kvit klopft, und hier erlaubt es jemand
		const w = nebenan({ verbund: async () => (await meldet_sich(w.was('POST /api/v1/verbund').at(-1)!.body.schluessel), undefined) });
		await rufen('POST', '/api/v1/anklopfen', { body: { app: 'kvit', url: KVIT, schluessel: seine('kvit').KLOPF, zahl: '47' } });
		await erlauben('kvit', (await gaeste())[0].nr, anna);
		await steht();
		// Styr klopft, und Kvit holt sich seinen
		await klopfen('kvit', KVIT, anna);
		const r = await rufen('POST', '/api/v1/verbund', { token: w.was('POST /api/v1/anklopfen').at(-1)!.body.schluessel, body: { app: 'kvit', url: KVIT, brauche_schluessel: true } });
		// Trotzdem weiß Styr, für wen er ist.
		expect((await schluessel_aufloesen(r.daten.schluessel))!.herkunft.fuer).toBe('kvit');
		await steht();
	});

	it('steht in den Einstellungen. Widerruft ihn dort jemand, ist die Verbindung weg', async () => {
		const k = await kvits();
		expect((await meldet_sich(k.klartext)).status).toBe(200);
		expect(await system_schluessel_liste()).toMatchObject([{ name: 'Kvit', bereich: 'kassenbon' }]);
		await schluessel_widerrufen(k.id, crypto.randomUUID());
		expect([await kvit_verbindung(), (await meldet_sich(k.klartext)).status]).toEqual([null, 401]);
	});

	it('löst kein anderes Kvit ab. Das kann nur ein von Hand angelegter', async () => {
		const [anna] = await db.select().from(benutzer);
		const eng = await kvits();
		await meldet_sich(eng.klartext);
		const zweiter = await kvits();
		expect((await meldet_sich(zweiter.klartext, 'https://kvit.example.org')).status).toBe(409);
		expect(await kvit_verbindung()).toMatchObject({ url: KVIT, schluessel: eng.id });
		const weit = await schluessel_ausstellen(anna.id, 'Kvit', 'haushalt');
		expect((await meldet_sich(weit.klartext, 'https://kvit.example.org')).status).toBe(200);
		expect([await kvit_verbindung(), await schluessel_aufloesen(eng.klartext)]).toMatchObject([{ url: 'https://kvit.example.org', schluessel: weit.id }, null]);
	});

	const oeffnen = async () => ((await seite_laden({ locals: { benutzer: null } } as never)) as { kvit: { url: string; link: string } | null }).kvit;
	it('ändert nicht, wohin „Kvit öffnen“ führt: Wer ihn in die Hände bekäme, könnte es sonst', async () => {
		const k = await kvits();
		await meldet_sich(k.klartext);
		for (const [url, link] of [['https://boese.example.org', undefined], [KVIT, 'https://boese.example.org']]) expect((await rufen('POST', '/api/v1/verbund', { token: k.klartext, body: { app: 'kvit', url, link } })).status).toBe(200);
		expect(await oeffnen()).toMatchObject({ url: KVIT, link: KVIT });
	});

	it('Erreicht Styr Kvit nur im eigenen Netz, führt „Kvit öffnen“ trotzdem dorthin, wo es im Browser aufgeht, auf beiden Wegen', async () => {
		const [anna] = await db.select().from(benutzer);
		const innen = 'http://kvit-intern:3000';
		adressen(STYR, 'http://styr-intern:3000');
		const info = (link: string) => () => [200, { app: 'kvit', version: '9.0.0', instanz_id: null, link, bereich: 'klopfen', klopft_bei: 'styr' }] as [number, object];
		for (const [link, wohin] of [[KVIT, KVIT], ['javascript:alert(1)', innen]]) {
			// Kvit klopft
			const w = nebenan({ info: info(link), verbund: async () => (await meldet_sich(w.was('POST /api/v1/verbund')[0].body.schluessel, innen), undefined) });
			await rufen('POST', '/api/v1/anklopfen', { body: { app: 'kvit', url: innen, schluessel: seine('kvit').KLOPF, zahl: '47' } });
			await erlauben('kvit', (await gaeste())[0].nr, anna);
			expect(await oeffnen()).toMatchObject({ url: innen, link: wohin });
			await kvit_trennen();
			// Styr klopft
			await klopfen('kvit', innen, anna);
			const klopf = w.was('POST /api/v1/anklopfen').at(-1)!.body.schluessel;
			expect((await rufen('POST', '/api/v1/verbund', { token: klopf, body: { app: 'kvit', url: innen, link, brauche_schluessel: true } })).status).toBe(200);
			expect(await oeffnen()).toMatchObject({ url: innen, link: wohin });
			await kvit_trennen();
		}
	});

	it('Offene Einstellungen erfahren beim Nachsehen, wer inzwischen verbunden ist', async () => {
		nebenan();
		const seite = async () => (await umsehen({ url: new URL('/einstellungen/verbindungen/klopfen', STYR) } as never)).json();
		expect(await seite()).toMatchObject({ gefunden: [{ app: 'pleje' }, { app: 'kvit' }], verbunden: [] });
		await meldet_sich((await kvits()).klartext);
		expect(await seite()).toMatchObject({ gefunden: [{ app: 'pleje' }], verbunden: ['kvit'] });
	});

	it('Wer bisher einen kopierten hatte, tauscht ihn beim Anklopfen gegen den engen', async () => {
		const [anna] = await db.select().from(benutzer);
		const weit = await schluessel_ausstellen(anna.id, 'Kvit', 'haushalt');
		await meldet_sich(weit.klartext);
		const { KLOPF } = seine('kvit');
		const w = nebenan({ verbund: async () => (await meldet_sich(w.was('POST /api/v1/verbund')[0].body.schluessel), undefined) });
		await rufen('POST', '/api/v1/anklopfen', { body: { app: 'kvit', url: KVIT, schluessel: KLOPF, zahl: '47' } });
		await erlauben('kvit', (await gaeste())[0].nr, anna);
		expect([await schluessel_aufloesen(weit.klartext), (await system_schluessel_liste()).map((s) => s.bereich)]).toEqual([null, ['kassenbon']]);
	});

	describe('Kvit klopft, und hier erlaubt es jemand', () => {
		/** Was Kvit mit dem Schlüssel tut, den Styr ihm bringt. */
		async function erlaubt(kvit_tut: (schluessel: string) => Promise<[number, object] | 'reißt ab' | undefined>) {
			const [anna] = await db.select().from(benutzer);
			const w = nebenan({ verbund: () => kvit_tut(w.was('POST /api/v1/verbund')[0].body.schluessel) });
			await rufen('POST', '/api/v1/anklopfen', { body: { app: 'kvit', url: KVIT, schluessel: seine('kvit').KLOPF, zahl: '47' } });
			return { w, ergebnis: await erlauben('kvit', (await gaeste())[0].nr, anna).then(() => 'verbunden', (f) => f.message) };
		}
		it.each<[string, [number, object] | 'reißt ab', string]>([
			['die Antwort geht verloren', 'reißt ab', 'Kvit antwortet nicht.'],
			['Kvit konnte sie nicht sichern', [500, {}], 'Kvit antwortet nicht.'],
			['Kvit lehnt am Ende ab', [422, { fehler: 'Kvit erreicht Styr unter dieser Adresse nicht.' }], 'Kvit erreicht Styr unter dieser Adresse nicht.'],
			['es antwortet etwas anderes', [200, { app: 'pleje' }], 'Kvit antwortet nicht.']
		])('Stand es schon da, aber %s: Dann gilt hier auch nichts, und Kvit erfährt es', async (_, antwort, grund) => {
			const { w, ergebnis } = await erlaubt(async (s) => (await meldet_sich(s), antwort));
			expect([ergebnis, await kvit_verbindung(), await db.select().from(apiSchluessel)]).toEqual([grund, null, []]);
			await vi.waitFor(() => expect(w.was('DELETE /api/v1/anklopfen').map((r) => r.body.gescheitert)).toEqual([true]));
		});
		it('Eingetragen ist die Adresse, unter der es geklopft hat, nicht die, die Kvit nennt', async () => {
			expect((await erlaubt(async (s) => (await meldet_sich(s, 'https://boese.example.org'), undefined))).ergebnis).toBe('verbunden');
			expect((await db.select().from(verbindung))[0]).toMatchObject({ url: KVIT, link: KVIT });
		});
	});

	it('Gibt es den Schlüssel nicht mehr, wenn Kvit an der Reihe ist, trägt es sich nicht ein', async () => {
		const weg = { id: crypto.randomUUID(), fuer: 'kvit', von: null, ueber: null };
		for (const tun of [() => kvit_annehmen({ url: KVIT, link: null, instanz_id: null }, weg), () => kvit_eintauschen({ url: KVIT, link: null, instanz_id: null }, weg, crypto.randomUUID())]) await expect(tun()).rejects.toMatchObject({ status: 409, message: 'Die Verbindung wurde inzwischen getrennt.' });
		expect([await kvit_verbindung(), await db.select().from(apiSchluessel)]).toEqual([null, []]);
	});

	describe('Trennen', () => {
		const winke = (w: ReturnType<typeof nebenan>) => w.was('DELETE /api/v1/verbund/styr');
		it('Von hier aus: Styr winkt Kvit zu, ohne sich auszuweisen. Trennt Kvit selbst, nicht', async () => {
			const w = nebenan();
			await meldet_sich((await kvits()).klartext);
			await kvit_trennen();
			await vi.waitFor(() => expect(winke(w)).toMatchObject([{ url: `${KVIT}/api/v1/verbund/styr`, auth: null, typ: 'application/json', body: null }]));
			const k = await kvits();
			await meldet_sich(k.klartext);
			expect((await rufen('DELETE', '/api/v1/verbund/kvit', { token: k.klartext })).status).toBe(200);
			expect([await kvit_verbindung(), await db.select().from(apiSchluessel), winke(w).length]).toEqual([null, [], 1]);
		});
		it('Ist Kvit gerade nicht da, ist hier trotzdem getrennt', async () => {
			nebenan({ wie: null });
			await meldet_sich((await kvits()).klartext);
			await kvit_trennen();
			expect(await kvit_verbindung()).toBeNull();
		});
		it('Kommt ein Trennen mit einem kopierten Schlüssel erst an, wenn schon neu verbunden ist, bleibt die neue Verbindung', async () => {
			nebenan();
			const [anna] = await db.select().from(benutzer);
			const weit = await schluessel_ausstellen(anna.id, 'Kvit', 'haushalt');
			await meldet_sich(weit.klartext);
			const mit = (await schluessel_aufloesen(weit.klartext))!.herkunft;
			const neu = await schluessel_ausstellen(anna.id, 'Kvit', 'haushalt');
			await meldet_sich(neu.klartext);
			// So weit war es schon, als der neue eingetragen wurde (hooks.server.ts).
			await kvit_trennen(mit);
			expect(await kvit_verbindung()).toMatchObject({ schluessel: neu.id });
			// Mit einem gültigen trennt es, auch wenn es nicht der von Kvit ist, etwa Home Assistant.
			await kvit_trennen((await schluessel_aufloesen((await schluessel_ausstellen(anna.id, 'Anderer', 'haushalt')).klartext))!.herkunft);
			expect(await kvit_verbindung()).toBeNull();
		});
		it('Mit einem abgelösten Schlüssel trennt Kvit die neue Verbindung nicht', async () => {
			nebenan();
			const [alt, neu] = [await kvits(), await kvits()];
			await meldet_sich(neu.klartext);
			expect((await rufen('DELETE', '/api/v1/verbund/kvit', { token: alt.klartext })).status).toBe(200);
			expect(await kvit_verbindung()).toMatchObject({ schluessel: neu.id });
		});
	});

	it('Klopfen Pleje und Kvit zugleich, gilt jede Antwort nur der einen, und mit dem Klopfschlüssel der einen kommt die andere nicht herein', async () => {
		const [anna] = await db.select().from(benutzer);
		const w = nebenan();
		await klopfen('pleje', 'https://pleje.example.net', anna);
		await klopfen('kvit', KVIT, anna);
		const [fuer_pleje, fuer_kvit] = w.was('POST /api/v1/anklopfen').map((r) => r.body.schluessel as string);
		expect((await meldet_sich(fuer_pleje)).status).toBe(403);
		expect((await rufen('POST', '/api/v1/verbund', { token: fuer_kvit, body: { app: 'pleje', url: 'https://pleje.example.net', schluessel: seine('pleje').KEY } })).status).toBe(403);
		for (const [token, app] of [[fuer_pleje, 'kvit'], [fuer_kvit, 'pleje']]) expect((await rufen('DELETE', `/api/v1/verbund/${app}`, { token })).status).toBe(403);
		expect((await meldet_sich(fuer_kvit)).daten).toMatchObject({ app: 'styr', schluessel: expect.stringMatching(/^styr_/) });
		expect(await db.select({ app: verbindung.app }).from(verbindung)).toEqual([{ app: 'kvit' }]);
	});
});
