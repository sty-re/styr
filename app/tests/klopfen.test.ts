/** Anklopfen (lib/server/klopfen.ts): die gemeinsamen Abläufe, und was offene Seiten und die Mitteilung in Styr davon haben. */
import { expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import * as anklopfen from '../src/routes/api/v1/anklopfen/+server';
import * as info from '../src/routes/api/v1/info/+server';
import * as verbund_weg from '../src/routes/api/v1/verbund/+server';
import * as verbund_app from '../src/routes/api/v1/verbund/[app]/+server';
import { GET as live } from '../src/routes/live/+server';
import { handle } from '../src/hooks.server';
import { klopfschluessel_loeschen, schluessel_widerrufen, system_schluessel_anlegen, system_schluessel_liste } from '#lib/server/api_schluessel';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer, pushAnmeldung, verbindung } from '#lib/server/db/schema';
import { direkte_origin_setzen } from '#lib/server/ingress';
import { ablehnen, gaeste } from '#lib/server/klopfen';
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
const WEGE: Record<string, Record<string, unknown>> = { '/api/v1/anklopfen': anklopfen, '/api/v1/info': info, '/api/v1/verbund': verbund_weg, '/api/v1/verbund/pleje': verbund_app, '/api/v1/verbund/kvit': verbund_app };
async function rufen(method: string, pfad: string, o: { token?: string; body?: unknown } = {}) {
	const url = new URL(pfad, STYR);
	const request = new Request(url, { method, headers: { 'content-type': 'application/json', ...(o.token ? { authorization: `Bearer ${o.token}` } : {}) }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
	const event = { request, url, locals: {}, params: { app: /\/verbund\/(\w+)$/.exec(url.pathname)?.[1] }, route: { id: null }, isDataRequest: false, cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }, getClientAddress: () => '127.0.0.1' };
	const r = await handle({ event: event as never, resolve: (async (e: unknown) => (WEGE[url.pathname][method] as (e: unknown) => Promise<Response>)(e)) as never });
	return { status: r.status, daten: (await r.json()) as Record<string, any> };
}

klopf_tests({
	er: 'pleje',
	rufen,
	async anfang() {
		await leeren();
		pflege_vergessen();
		verschickt.mockClear();
		return (await db.insert(benutzer).values({ oidcSub: 'test:anna', benutzername: 'anna', anzeigename: 'Anna' }).returning())[0];
	},
	adressen(origin, eigene) {
		umgebung.eigene = eigene;
		direkte_origin_setzen(origin);
	},
	eintragen: async (v) => void (await db.insert(verbindung).values({ app: 'pleje', ...v }).onConflictDoUpdate({ target: verbindung.app, set: v })),
	verbindung: async () => ((await db.select().from(verbindung))[0] as never) ?? null,
	schluessel: () => db.select().from(apiSchluessel).where(eq(apiSchluessel.fuer, 'pleje')),
	altern: (ms) => db.update(apiSchluessel).set({ angelegtAm: new Date(Date.now() - ms) }),
	widerrufen: (id) => schluessel_widerrufen(id, crypto.randomUUID()),
	beim_start: klopfschluessel_loeschen,
	liste: system_schluessel_liste,
	bereich: 'haushalt',
	zu: [['GET', '/api/v1/verbund'], ['GET', '/api/v1/heute'], ['GET', '/api/v1/vorrat'], ['POST', '/api/v1/liste'], ['GET', '/api/v1/befehle'], ['GET', '/api/liste'], ['POST', '/api/mcp'], ['DELETE', '/api/v1/verbund/vink'], ['DELETE', '/api/v1/verbund/kvit'], ['GET', '/api/v1/ereignisse'], ['GET', '/metrics']]
});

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
