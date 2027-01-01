/**
 * Home Assistant Ingress: Laufzeit-Basis-Pfad (`X-Ingress-Path`) und
 * Anmeldung über Supervisor-Köpfe (`X-Remote-User-*`).
 */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, einladung } from '#lib/server/db/schema';
import { konfig_setzen } from '#lib/server/anmeldung_konfig';
import { system_schluessel_anlegen } from '#lib/server/api_schluessel';
import {
	antwort_fuer_ingress,
	direkte_origin_setzen,
	ha_benutzer_lesen,
	ha_benutzer_zulassen,
	ingress_konfig_setzen,
	ingress_pfad_pruefen,
	peer_ip_lesen,
	set_cookie_mit_basis,
	csrf_erlaubt
} from '#lib/server/ingress';
import { einladung_anlegen } from '#lib/server/einladung';
import { erstes_konto_anlegen, oidc_zulassen } from '#lib/server/konten';
import { person_entfernen } from '#lib/server/personen';
import { handle } from '../src/hooks.server';
import { GET as manifest_get } from '../src/routes/manifest.webmanifest/+server';
import { load as kurzbefehle_load } from '../src/routes/einstellungen/kurzbefehle/+page.server';
import { load as anmelden_load } from '../src/routes/anmelden/+page.server';
import { load as einrichten_load } from '../src/routes/einrichten/+page.server';
import { load as einstellungen_load } from '../src/routes/einstellungen/+page.server';
import { load as einladung_load } from '../src/routes/einladung/[token]/+page.server';
import {
	actions as personen_actions,
	load as personen_load
} from '../src/routes/einstellungen/personen/+page.server';
import { leeren } from './hilfe';

beforeEach(async () => {
	await leeren();
	ingress_konfig_setzen(undefined);
	direkte_origin_setzen(undefined);
	konfig_setzen(undefined);
});

afterAll(() => {
	ingress_konfig_setzen(undefined);
	direkte_origin_setzen(undefined);
	konfig_setzen(undefined);
});

async function hook_aufrufen(opts: {
	pfad?: string;
	origin?: string;
	method?: string;
	body?: BodyInit;
	ip?: string;
	headers?: Record<string, string>;
	cookies?: Record<string, string>;
	/** Wie ein Seitenwechsel im Browser (`__data.json`). */
	seitenwechsel?: boolean;
	html?: string;
	resolve?: (event: { locals: App.Locals }) => Response | Promise<Response>;
}) {
	const pfad = opts.pfad ?? '/heute';
	const origin = opts.origin ?? 'http://styr.test';
	const headers = new Headers(opts.headers ?? {});
	const request = new Request(`${origin}${pfad}`, {
		method: opts.method ?? 'GET',
		headers,
		body: opts.body
	});
	const cookieMap = new Map(Object.entries(opts.cookies ?? {}));
	const event = {
		request,
		url: new URL(request.url),
		locals: {} as App.Locals,
		cookies: {
			get: (k: string) => cookieMap.get(k),
			set: (k: string, v: string) => cookieMap.set(k, v),
			delete: (k: string) => cookieMap.delete(k)
		},
		getClientAddress: () => opts.ip ?? '172.30.32.2',
		isDataRequest: opts.seitenwechsel ?? false,
		platform: { req: { socket: { remoteAddress: opts.ip ?? '172.30.32.2' } } }
	};
	try {
		const res = await handle({
			event: event as never,
			resolve: async (e, optionen) => {
				if (opts.html !== undefined) {
					const html = await optionen?.transformPageChunk?.({ html: opts.html, done: true });
					return new Response(html ?? opts.html, { headers: { 'content-type': 'text/html' } });
				}
				return opts.resolve
					? opts.resolve(e as never)
					: new Response(
							JSON.stringify({
								benutzer: e.locals.benutzer?.benutzername ?? null,
								haId: e.locals.benutzer?.haBenutzerId ?? null,
								ingressPfad: e.locals.ingressPfad ?? ''
							}),
							{ status: 200, headers: { 'content-type': 'application/json' } }
						);
			}
		});
		return { res, event };
	} catch (wurf) {
		return { wurf: wurf as { status?: number; location?: string }, event };
	}
}

describe('Ingress-Anmeldung (Sicherheit)', () => {
	it('repariert den alten Benutzernamen nur bei bestätigtem Latin-1-Schaden', async () => {
		const [kaputt] = await db
			.insert(benutzer)
			.values({ haBenutzerId: 'ha-joerg', benutzername: 'JÃ¶rg', anzeigename: 'JÃ¶rg' })
			.returning();
		const [normal] = await db
			.insert(benutzer)
			.values({ haBenutzerId: 'ha-anna', benutzername: 'anna', anzeigename: 'Anna' })
			.returning();
		const [mitKonflikt] = await db
			.insert(benutzer)
			.values({ haBenutzerId: 'ha-jorg-2', benutzername: 'JÃ¶rg', anzeigename: 'JÃ¶rg', passwortHash: 'hash' })
			.returning();
		await db.insert(benutzer).values({ benutzername: 'Jörg', anzeigename: 'Jörg', passwortHash: 'hash' });

		const berichtigt = await ha_benutzer_zulassen({ id: 'ha-joerg', benutzername: 'Jörg', anzeigename: 'Jörg' });
		const nicht_umbenannt = await ha_benutzer_zulassen({ id: 'ha-anna', benutzername: 'Anne', anzeigename: 'Anne' });
		const namensKonflikt = await ha_benutzer_zulassen({ id: 'ha-jorg-2', benutzername: 'Jörg', anzeigename: 'Jörg' });

		expect(berichtigt).toMatchObject({ id: kaputt.id, benutzername: 'Jörg', anzeigename: 'Jörg' });
		expect(nicht_umbenannt).toMatchObject({ id: normal.id, benutzername: 'anna', anzeigename: 'Anne' });
		expect(namensKonflikt).toMatchObject({ id: mitKonflikt.id, benutzername: 'JÃ¶rg' });
	});

	it('ignoriert X-Remote-User-* und X-Ingress-Path ohne HA_INGRESS=an, selbst von 172.30.32.2', async () => {
		ingress_konfig_setzen({ aktiv: false, vertraut: ['172.30.32.2'], anmeldung: 'alle' });
		const r = await hook_aufrufen({
			ip: '172.30.32.2',
			headers: {
				'x-ingress-path': '/api/hassio_ingress/tok123',
				'x-remote-user-id': 'ha-u1',
				'x-remote-user-name': 'anna',
				'x-remote-user-display-name': 'Anna'
			}
		});
		expect(r.wurf?.status).toBe(303);
		expect(r.wurf?.location).toBe('/anmelden?weiter=%2Fheute');
		expect(r.event.locals.benutzer).toBeUndefined();
		expect(r.event.locals.ingressPfad).toBe('');
		expect(await db.select().from(benutzer)).toHaveLength(0);
	});

	it('ignoriert X-Remote-User-* und X-Ingress-Path von einer nicht vertrauten IP', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'alle' });
		const r = await hook_aufrufen({
			ip: '192.168.1.99',
			headers: {
				'x-ingress-path': '/api/hassio_ingress/tok123',
				'x-remote-user-id': 'ha-u1',
				'x-remote-user-name': 'angreifer',
				'x-remote-user-display-name': 'Angreifer'
			}
		});
		expect(r.wurf?.status).toBe(303);
		expect(r.wurf?.location).toBe('/anmelden?weiter=%2Fheute');
		expect(r.event.locals.benutzer).toBeUndefined();
		expect(r.event.locals.ingressPfad).toBe('');
		expect(await db.select().from(benutzer)).toHaveLength(0);
	});

	it('legt das erste Konto an (auch bei ::ffff:172.30.32.2) und erkennt es wieder', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'eingeladen' });

		const erst = await hook_aufrufen({
			ip: '::ffff:172.30.32.2',
			headers: {
				'x-ingress-path': '/api/hassio_ingress/tok123',
				'x-remote-user-id': 'ha-anna',
				'x-remote-user-name': 'anna',
				'x-remote-user-display-name': 'Anna Muster'
			}
		});
		expect(erst.res?.status).toBe(200);
		expect(await erst.res!.json()).toEqual({
			benutzer: 'anna',
			haId: 'ha-anna',
			ingressPfad: '/api/hassio_ingress/tok123'
		});
		expect(await db.select().from(benutzer)).toHaveLength(1);

		// Zweiter Aufruf mit derselben HA-ID verknüpft zum bestehenden Konto (kein Duplikat)
		const zweit = await hook_aufrufen({
			ip: '172.30.32.2',
			headers: {
				'x-ingress-path': '/api/hassio_ingress/tok456',
				'x-remote-user-id': 'ha-anna',
				'x-remote-user-name': 'anna',
				'x-remote-user-display-name': 'Anna M.'
			}
		});
		expect(zweit.res?.status).toBe(200);
		const alle = await db.select().from(benutzer);
		expect(alle).toHaveLength(1);
		expect(alle[0].anzeigename).toBe('Anna M.');
	});

	it('beachtet HA_INGRESS_ANMELDUNG=eingeladen vs. alle für weitere Personen', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'eingeladen' });

		// Erste Person wird angelegt
		const erst = await hook_aufrufen({
			headers: {
				'x-ingress-path': '/api/hassio_ingress/tok1',
				'x-remote-user-id': 'ha-anna',
				'x-remote-user-name': 'anna',
				'x-remote-user-display-name': 'Anna'
			}
		});
		expect(erst.res?.status).toBe(200);
		const annaId = erst.event.locals.benutzer!.id;

		// Zweite Person ohne Einladung wird unter `eingeladen` abgewiesen (Weiterleitung mit Ingress-Präfix!)
		const blockiert = await hook_aufrufen({
			headers: {
				'x-ingress-path': '/api/hassio_ingress/tok1',
				'x-remote-user-id': 'ha-ben',
				'x-remote-user-name': 'ben',
				'x-remote-user-display-name': 'Ben'
			}
		});
		expect(blockiert.wurf?.status).toBe(303);
		expect(blockiert.wurf?.location).toBe('/api/hassio_ingress/tok1/anmelden?weiter=%2Fheute');
		expect(await db.select().from(benutzer)).toHaveLength(1);

		// Mit Einladung wird Ben angelegt
		const { token } = await einladung_anlegen(annaId);
		const eingeladen = await hook_aufrufen({
			headers: {
				'x-ingress-path': '/api/hassio_ingress/tok1',
				'x-remote-user-id': 'ha-ben',
				'x-remote-user-name': 'ben',
				'x-remote-user-display-name': 'Ben'
			},
			cookies: { styr_einladung: token }
		});
		expect(eingeladen.res?.status).toBe(200);
		expect(await db.select().from(benutzer)).toHaveLength(2);

		// Mit `alle` bekommt eine dritte Person automatisch ein Konto
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'alle' });
		const frei = await hook_aufrufen({
			headers: {
				'x-ingress-path': '/api/hassio_ingress/tok1',
				'x-remote-user-id': 'ha-cem',
				'x-remote-user-name': 'cem',
				'x-remote-user-display-name': 'Cem'
			}
		});
		expect(frei.res?.status).toBe(200);
		expect(await db.select().from(benutzer)).toHaveLength(3);
	});
});

describe('Ingress-Anmeldung entfernter Personen (styr-intern #94)', () => {
	it('lässt eine entfernte Person nur mit Einladung wieder herein, auch bei HA_INGRESS_ANMELDUNG=alle', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'alle' });
		const kopf = (id: string, name: string) => ({
			'x-ingress-path': '/api/hassio_ingress/tok1',
			'x-remote-user-id': id,
			'x-remote-user-name': name,
			'x-remote-user-display-name': name
		});
		const anna = (await hook_aufrufen({ headers: kopf('ha-anna', 'anna') })).event.locals.benutzer!;
		const ben = (await hook_aufrufen({ headers: kopf('ha-ben', 'ben') })).event.locals.benutzer!;
		await person_entfernen(ben.id, anna.id);

		const draussen = await hook_aufrufen({ headers: kopf('ha-ben', 'ben') });
		expect(draussen.event.locals.benutzer).toBeUndefined();

		const { token } = await einladung_anlegen(anna.id);
		const zurueck = await hook_aufrufen({ headers: kopf('ha-ben', 'ben'), cookies: { styr_einladung: token } });
		expect(zurueck.event.locals.benutzer?.id).toBe(ben.id);
		const [b] = await db.select().from(benutzer).where(eq(benutzer.id, ben.id));
		expect(b.entferntAm).toBeNull();
	});
});

describe('Einladung und Seitenwechsel in Home Assistant', () => {
	const kopf = { 'x-ingress-path': '/api/hassio_ingress/tok1', 'x-remote-user-id': 'ha-carla', 'x-remote-user-name': 'carla' };
	it('eine dort geöffnete Einladung löst der nächste Aufruf ein', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'eingeladen' });
		const [anna] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning();
		const { token } = await einladung_anlegen(anna.id);
		const gesetzt: Record<string, string> = {};
		const seite = await einladung_load({
			params: { token },
			locals: { ingressPfad: '/api/hassio_ingress/tok1' },
			url: new URL('http://styr.test/'),
			cookies: { set: (n: string, w: string) => void (gesetzt[n] = w) }
		} as never);
		expect(seite).toMatchObject({ in_ha: true, meldung: null });
		expect((await hook_aufrufen({ headers: kopf, cookies: gesetzt })).event.locals.benutzer?.benutzername).toBe('carla');
	});
	it('eine Umleitung beim Seitenwechsel behält den Pfad', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'alle' });
		const { res } = await hook_aufrufen({
			headers: kopf,
			seitenwechsel: true,
			resolve: async () => new Response(JSON.stringify({ type: 'redirect', location: '/liste' }), { headers: { 'content-type': 'application/json' } })
		});
		expect(await res!.json()).toEqual({ type: 'redirect', location: '/api/hassio_ingress/tok1/liste' });
	});
});

describe('Ingress-Laufzeitpräfix (Weiterleitungen, Cookies, Action-JSON, Manifest)', () => {
	it('prüft X-Ingress-Path streng gegen ungültige Werte', () => {
		expect(ingress_pfad_pruefen('/api/hassio_ingress/abc_123/')).toBe('/api/hassio_ingress/abc_123');
		expect(ingress_pfad_pruefen('//evil.example')).toBe('');
		expect(ingress_pfad_pruefen('/api/../etc')).toBe('');
		expect(ingress_pfad_pruefen('/api/<script>')).toBe('');
		expect(ingress_pfad_pruefen('relativ/pfad')).toBe('');
	});

	it('schreibt 3xx-Location, Set-Cookie-Path und Action-JSON-location mit Präfix um', async () => {
		const basis = '/api/hassio_ingress/tok99';

		const redir = new Response(null, {
			status: 303,
			headers: {
				location: '/heute',
				'set-cookie': 'styr_sitzung=abc; Path=/; HttpOnly; SameSite=Lax'
			}
		});
		const redirNeu = await antwort_fuer_ingress(redir, basis, false);
		expect(redirNeu.headers.get('location')).toBe('/api/hassio_ingress/tok99/heute');
		expect(redirNeu.headers.get('set-cookie')).toContain('Path=/api/hassio_ingress/tok99/');

		expect(set_cookie_mit_basis('styr_laden=aldi; Path=/liste; SameSite=Lax', basis)).toBe(
			'styr_laden=aldi; Path=/api/hassio_ingress/tok99/liste; SameSite=Lax'
		);

		const actionResp = new Response(
			JSON.stringify({ type: 'success', status: 200, location: '/liste', data: '[]' }),
			{ status: 200, headers: { 'content-type': 'application/json' } }
		);
		const actionNeu = await antwort_fuer_ingress(actionResp, basis, true);
		expect((await actionNeu.json()).location).toBe('/api/hassio_ingress/tok99/liste');
	});

	it('lässt das Cookie auch ohne HTTPS vor Home Assistant durch, wenn ORIGIN mit https beginnt', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'eingeladen' });
		const sicher = 'styr_sitzung=abc; Max-Age=60; Path=/; HttpOnly; Secure; SameSite=Lax';
		const cookie = async (kopf: Record<string, string>, ip?: string) => {
			const { res } = await hook_aufrufen({
				pfad: '/anmelden',
				origin: 'https://styr.example.net',
				ip,
				headers: { 'x-ingress-path': '/api/hassio_ingress/tok99', ...kopf },
				resolve: () => new Response(null, { status: 303, headers: { location: '/heute', 'set-cookie': sicher } })
			});
			return res!.headers.get('set-cookie');
		};
		const ohne = 'styr_sitzung=abc; Max-Age=60; Path=/api/hassio_ingress/tok99/; HttpOnly; SameSite=Lax';
		// Ein Browser wirft ein Secure-Cookie weg, das über http kommt. Dann führte jede Anmeldung zurück zur Anmeldung.
		expect(await cookie({ 'x-forwarded-proto': 'http' })).toBe(ohne);
		expect(await cookie({})).toBe(ohne);
		expect(await cookie({ 'x-forwarded-proto': 'https' })).toBe(ohne.replace('HttpOnly;', 'HttpOnly; Secure;'));
		// Ohne Home Assistant davor entscheidet allein ORIGIN, was auch immer jemand in die Kopfzeile schreibt.
		expect(await cookie({ 'x-forwarded-proto': 'http' }, '192.168.1.99')).toBe(sicher);
	});

	it('liefert manifest.webmanifest mit und ohne Ingress-Präfix', async () => {
		const normal = await (await manifest_get({ locals: { ingressPfad: '' } } as never)).json();
		expect(normal.start_url).toBe('/');
		expect(normal.scope).toBe('/');
		expect(normal.icons[0].src).toBe('/symbol-180.png');

		const ingress = await (
			await manifest_get({ locals: { ingressPfad: '/api/hassio_ingress/tok99' } } as never)
		).json();
		expect(ingress.start_url).toBe('/api/hassio_ingress/tok99/');
		expect(ingress.scope).toBe('/api/hassio_ingress/tok99/');
		expect(ingress.icons[0].src).toBe('/api/hassio_ingress/tok99/symbol-180.png');
	});
});

describe('Als App in Home Assistant', () => {
	it('Umlaute: Home Assistant schickt UTF-8, Node liest Latin-1', () => {
		const wie_node = (t: string) => Buffer.from(t, 'utf8').toString('latin1');
		const name = (t: string) => ha_benutzer_lesen(new Headers({ 'x-remote-user-id': 'ha-1', 'x-remote-user-display-name': t }))!.anzeigename;
		expect([wie_node('Jörg Müller'), wie_node('Łukasz 🐈'), 'Anna', 'J\u00f6rg'].map(name)).toEqual(['Jörg Müller', 'Łukasz 🐈', 'Anna', 'Jörg']);
	});

	it('das erste Konto entsteht nur in Home Assistant, auch bei OIDC, danach geht es überall', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'eingeladen' });
		konfig_setzen({ lokal: true, oidc: { issuer: 'https://sso.example.net', client_id: 's', name: 'SSO', anmeldung: 'alle', gruppen: [], emails: [] } });
		const ben = { sub: 's1', benutzername: 'ben', anzeigename: 'Ben', email: null, email_bestaetigt: true, gruppen: [], bild_url: null };
		await expect(erstes_konto_anlegen({ anzeigename: 'X', benutzername: 'xx', passwort: 'x'.repeat(12) })).rejects.toThrow('in Home Assistant');
		await expect(oidc_zulassen(ben)).rejects.toMatchObject({ grund: 'zuerst_in_ha' });
		// Über den offenen Port steht dort kein Formular, das am Ende doch nicht geht.
		expect(await einrichten_load({ locals: {} } as never)).toEqual({ lokal: false, oidc: null });
		const anna = await hook_aufrufen({ headers: { 'x-ingress-path': '/api/hassio_ingress/tok99', 'x-remote-user-id': 'ha-1', 'x-remote-user-name': 'anna' } });
		expect(anna.event.locals.benutzer?.benutzername).toBe('anna');
		expect(await oidc_zulassen(ben)).toMatchObject({ benutzername: 'ben' });
	});
});

describe('Formulare aus der Seitenleiste', () => {
	const erlaubt = (kopf: Record<string, string>, { vertraut = true, basis = '/api/hassio_ingress/abc123' } = {}) => {
		const url = new URL('https://styr.example.net/x');
		const headers = { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-host': 'haus.example.com', 'x-forwarded-proto': 'https', ...kopf };
		return csrf_erlaubt(new Request(url, { method: 'POST', headers, body: 'a=1' }), url, vertraut, basis);
	};
	it('gehen auch, bevor das Skript da ist: Wegen Home Assistant nennt der Browser dann keine Herkunft', () => {
		expect([erlaubt({ origin: 'null' }), erlaubt({ origin: 'null', 'sec-fetch-site': 'same-origin' })]).toEqual([true, true]);
		// Von einer fremden Seite, nicht über den Supervisor oder ohne Sitzungspfad gilt das nicht.
		expect([erlaubt({ origin: 'null', 'sec-fetch-site': 'cross-site' }), erlaubt({ origin: 'null' }, { vertraut: false }), erlaubt({ origin: 'null' }, { basis: '' })]).toEqual([false, false, false]);
	});
	it('kommen von keiner fremden Seite, auch nicht über einen Verweis mit `ping`', () => {
		const fremd = { origin: 'https://boese.example' };
		for (const art of ['application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'text/plain', 'text/ping', 'Text/Ping; charset=utf-8']) expect(erlaubt({ ...fremd, 'content-type': art }), art).toBe(false);
	});
	it('gehen auch hinter einem Proxy, der den Namen ohne Port weiterreicht', () => {
		expect(erlaubt({ origin: 'https://haus.example.com:8443' })).toBe(true);
		expect(erlaubt({ origin: 'https://[fd00::1]:8443', 'x-forwarded-host': '[fd00::1]' })).toBe(true);
		expect(erlaubt({ origin: 'https://haus.example.com', 'x-forwarded-host': 'haus.example.com:8123' })).toBe(true);
		const fremd: Record<string, string>[] = [
			{ origin: 'https://boese.example:8443' },
			{ origin: 'https://haus.example.com.boese.example' },
			{ origin: 'http://haus.example.com:8443' },
			// Dieselbe Maschine, ein anderer Dienst. Sagt der Browser das, gilt es.
			{ origin: 'https://haus.example.com:9000', 'sec-fetch-site': 'same-site' }
		];
		expect(fremd.map((kopf) => erlaubt(kopf))).toEqual(fremd.map(() => false));
	});
	it('gehen auch hinter einem Proxy, der nur den inneren Namen nennt, wenn der Browser sagt, dass es dieselbe Seite ist', () => {
		const innen = { origin: 'https://haus.example.com', 'x-forwarded-host': 'homeassistant:8123' };
		expect(erlaubt({ ...innen, 'sec-fetch-site': 'same-origin' })).toBe(true);
		expect([erlaubt(innen), erlaubt({ ...innen, 'sec-fetch-site': 'cross-site' }), erlaubt({ ...innen, 'sec-fetch-site': 'same-origin' }, { vertraut: false })]).toEqual([false, false, false]);
	});
});

describe('Ein abgelehntes Formular', () => {
	const HIER = 'http://nas.local:3000';
	const antwort = async (kopf: Record<string, string> = {}, pfad = '/liste?/umschalten') => {
		const r = (await hook_aufrufen({ pfad, origin: HIER, method: 'POST', body: 'a=1', ip: '10.0.0.9', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://alt.example.net', ...kopf } })).res!;
		expect(r.status).toBe(403);
		return r;
	};
	/** Was die Seite daraus liest (SvelteKit, `deserialize`). */
	const satz = async (r: Response) => {
		const d = await r.json();
		return d.type === 'failure' ? [d.status, JSON.parse(d.data)[JSON.parse(d.data)[0].fehler], d.fehler === JSON.parse(d.data)[1]] : d;
	};
	afterEach(() => direkte_origin_setzen(undefined));

	it('sagt, unter welcher Adresse es weitergeht: Nach einem Umzug ist man unter der alten noch angemeldet', async () => {
		direkte_origin_setzen('https://styr.example.net');
		expect(await satz(await antwort())).toEqual([403, 'Unter dieser Adresse nimmt Styr nichts an. Öffne https://styr.example.net.', true]);
		// Bevor das Skript da ist, schickt der Browser selbst.
		const roh = await antwort({ accept: 'text/html,application/xhtml+xml' });
		expect([roh.headers.get('content-type'), await roh.text()]).toEqual(['text/plain; charset=utf-8', 'Unter dieser Adresse nimmt Styr nichts an. Öffne https://styr.example.net.']);
		// Vor der Anmeldung steht auf der Seite schon, was fehlt (AdressHinweis.svelte).
		for (const pfad of ['/einrichten', '/anmelden', '/einladung/abc', '/passwort/abc']) expect(await satz(await antwort({}, pfad))).toEqual([403, 'Unter dieser Adresse nimmt Styr nichts an.', true]);
	});
	it('sagt es nicht, wenn es daran nicht liegt', async () => {
		direkte_origin_setzen('https://styr.example.net');
		const nichts = { message: 'Cross-site POST form submissions are forbidden' };
		const anders: Record<string, string>[] = [{ origin: 'null' }, { origin: 'https://boese.example', 'sec-fetch-site': 'cross-site' }, { origin: 'https://styr.example.net' }];
		for (const kopf of anders) expect(await satz(await antwort(kopf)), JSON.stringify(kopf)).toEqual(nichts);
		// In der Seitenleiste gehört die Adresse zu Home Assistant.
		ingress_konfig_setzen({ aktiv: true, vertraut: ['10.0.0.9'], anmeldung: 'eingeladen' });
		expect(await satz(await antwort({ 'x-ingress-path': '/api/hassio_ingress/tok1' }))).toEqual(nichts);
	});
	it('schickt niemanden ins Leere: ohne eigene Adresse oder mit localhost aus der Vorlage gehört diese hier eingetragen', async () => {
		for (const eigene of [null, 'http://localhost:3000']) {
			direkte_origin_setzen(eigene);
			expect(await satz(await antwort())).toEqual([403, 'Unter dieser Adresse nimmt Styr nichts an. Trag sie auf dem Server als ORIGIN ein.', true]);
		}
		// Am Server selbst führt localhost ans Ziel.
		expect((await satz(await antwort({ origin: 'http://127.0.0.1:3000' })))[1]).toBe('Unter dieser Adresse nimmt Styr nichts an. Öffne http://localhost:3000.');
	});
});

describe('Anmeldung, Personen, Einladungen und CSRF mit Ingress', () => {
	it('sagt beim Anmelden nur im Direktzugriff, welche ORIGIN in die Compose-Datei gehört', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'eingeladen' });
		const seite = { pfad: '/anmelden', origin: 'https://styr.example.org', html: '<html data-adresse="%styr.adresse%" data-ha-app="%styr.ha-app%">' };
		const direkt = await hook_aufrufen(seite);
		// Ohne HA_APP_SLUG ist es Docker, auch hinter Ingress. Die App prüft tests/seitenleiste.test.ts.
		expect(await direkt.res?.text()).toBe('<html data-adresse="https://styr.example.org" data-ha-app="">');
		const ingress = await hook_aufrufen({ ...seite, headers: { 'x-ingress-path': '/api/hassio_ingress/tok1' } });
		expect(await ingress.res?.text()).toBe('<html data-adresse="" data-ha-app="">');
	});

	it('erster HA-Nutzer wird trotz Systemschlüssel und HA_INGRESS_ANMELDUNG=eingeladen das erste Konto', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'eingeladen' });
		await system_schluessel_anlegen('Home Assistant (App)', 'haushalt');

		const r = await hook_aufrufen({
			headers: {
				'x-ingress-path': '/api/hassio_ingress/tok1',
				'x-remote-user-id': 'ha-erste',
				'x-remote-user-name': 'anna',
				'x-remote-user-display-name': 'Anna'
			}
		});
		expect(r.res?.status).toBe(200);
		expect(r.event.locals.benutzer?.haBenutzerId).toBe('ha-erste');
	});

	it('/anmelden stürzt bei HA_INGRESS=an, LOKALE_KONTEN=aus und ohne OIDC nicht ab', async () => {
		konfig_setzen({ lokal: false, oidc: null });
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'eingeladen' });
		await db.insert(benutzer).values({
			haBenutzerId: 'ha-anna',
			benutzername: 'anna',
			anzeigename: 'Anna'
		});

		const direkt = (await anmelden_load({
			url: new URL('http://styr.test/anmelden'),
			locals: { ingressPfad: '' }
		} as never)) as { nurIngress: boolean; imIngress: boolean; lokal: boolean; oidc: null };
		expect(direkt.nurIngress).toBe(true);
		expect(direkt.imIngress).toBe(false);
		expect(direkt.lokal).toBe(false);
		expect(direkt.oidc).toBeNull();

		const ueberIngress = (await anmelden_load({
			url: new URL('http://styr.test/anmelden'),
			request: new Request('http://styr.test/anmelden'),
			locals: { ingressPfad: '/api/hassio_ingress/tok1' }
		} as never)) as { nurIngress: boolean; imIngress: boolean };
		expect(ueberIngress.nurIngress).toBe(true);
		expect(ueberIngress.imIngress).toBe(true);
	});

	it('zeigt „Home Assistant“ als Kontoart unter Einstellungen › Personen und Einstellungen', async () => {
		const [haNutzer] = await db
			.insert(benutzer)
			.values({ haBenutzerId: 'ha-anna', benutzername: 'anna', anzeigename: 'Anna' })
			.returning();

		const personenDaten = (await personen_load({
			locals: { benutzer: haNutzer, ingressPfad: '' }
		} as never)) as { personen: Array<{ benutzername: string; art: string | null }> };
		expect(personenDaten.personen[0].art).toBe('Home Assistant');

		const einstDaten = (await einstellungen_load({
			locals: { benutzer: haNutzer }
		} as never)) as { anmeldung: string | null };
		expect(einstDaten.anmeldung).toBe('Home Assistant');
	});

	it('baut Einladungslinks im Ingress aus ORIGIN oder erklärt den Seitenleisten-Zugang ohne ORIGIN', async () => {
		const [anna] = await db
			.insert(benutzer)
			.values({ haBenutzerId: 'ha-anna', benutzername: 'anna', anzeigename: 'Anna' })
			.returning();

		// 1. Über Ingress ohne ORIGIN: kein kaputter Link, keine unnütze Einladung in der DB
		direkte_origin_setzen(null);
		const ohneOrigin = (await personen_actions.einladen({
			locals: { benutzer: anna, ingressPfad: '/api/hassio_ingress/tok1' },
			url: new URL('http://homeassistant.local:8123/einstellungen/personen')
		} as never)) as { ingressHinweis?: string; einladung?: unknown };
		expect(ohneOrigin.einladung).toBeUndefined();
		expect(ohneOrigin.ingressHinweis).toMatch(/Seitenleiste/i);
		expect(await db.select().from(einladung)).toHaveLength(0);

		// 2. Über Ingress mit ORIGIN: direkter Link ohne Ingress-Token
		direkte_origin_setzen('https://styr.example.org');
		const mitOrigin = (await personen_actions.einladen({
			locals: { benutzer: anna, ingressPfad: '/api/hassio_ingress/tok1' },
			url: new URL('http://homeassistant.local:8123/einstellungen/personen')
		} as never)) as { einladung: { adresse: string; direktUeberOrigin: boolean } };
		expect(mitOrigin.einladung.adresse).toMatch(/^https:\/\/styr\.example\.org\/einladung\/[A-Za-z0-9_-]+$/);
		expect(mitOrigin.einladung.adresse).not.toContain('hassio_ingress');
		expect(mitOrigin.einladung.direktUeberOrigin).toBe(true);

		// 3. Direktaufruf ohne Ingress: nutzt url.origin
		const direkt = (await personen_actions.einladen({
			locals: { benutzer: anna, ingressPfad: '' },
			url: new URL('https://direkt.example.org/einstellungen/personen')
		} as never)) as { einladung: { adresse: string; direktUeberOrigin: boolean } };
		expect(direkt.einladung.adresse).toMatch(/^https:\/\/direkt\.example\.org\/einladung\/[A-Za-z0-9_-]+$/);
		expect(direkt.einladung.direktUeberOrigin).toBe(false);
	});

	it('baut den Link zum neuen Passwort im Ingress aus ORIGIN und verweigert ihn ohne ORIGIN', async () => {
		const [anna, ben] = await db
			.insert(benutzer)
			.values([
				{ haBenutzerId: 'ha-anna', benutzername: 'anna', anzeigename: 'Anna' },
				{ benutzername: 'ben', anzeigename: 'Ben', passwortHash: 'x' }
			])
			.returning();
		const aufruf = () => {
			const body = new FormData();
			body.set('id', ben.id);
			return personen_actions.passwort_link({
				request: new Request('http://homeassistant.local:8123/einstellungen/personen', { method: 'POST', body }),
				locals: { benutzer: anna, ingressPfad: '/api/hassio_ingress/tok1' },
				url: new URL('http://homeassistant.local:8123/einstellungen/personen')
			} as never) as Promise<{ status?: number; data?: { fehler: string }; passwort_link?: { adresse: string } }>;
		};

		direkte_origin_setzen(null);
		const ohne = await aufruf();
		expect(ohne.status).toBe(400);
		expect(ohne.data?.fehler).toMatch(/ORIGIN/);

		direkte_origin_setzen('https://styr.example.org');
		const mit = await aufruf();
		expect(mit.passwort_link?.adresse).toMatch(/^https:\/\/styr\.example\.org\/passwort\/[A-Za-z0-9_-]+$/);
	});

	it('prüft CSRF bei festem ORIGIN: erlaubt vertrauten Ingress-Host, blockiert fremde Origins streng', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'alle' });
		const formBody = new URLSearchParams({ eingabe: 'Milch' });

		// 1. Vertrauter Ingress-POST trotz festem ORIGIN (https://styr.example.org != http://ha.local:8123)
		const ingressOk = await hook_aufrufen({
			pfad: '/liste',
			origin: 'https://styr.example.org',
			method: 'POST',
			body: formBody,
			ip: '172.30.32.2',
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				origin: 'http://ha.local:8123',
				'x-forwarded-host': 'ha.local:8123',
				'x-forwarded-proto': 'http',
				'x-ingress-path': '/api/hassio_ingress/tok1',
				'x-remote-user-id': 'ha-anna',
				'x-remote-user-name': 'anna',
				'x-remote-user-display-name': 'Anna'
			}
		});
		expect(ingressOk.res?.status).toBe(200);

		// 1b. Vertrauter Ingress-POST über HTTPS-Proxy/Tunnel vor HTTP-HA-Core (https-Origin bei http-Proto) -> erlaubt
		const ingressHttpsTunnel = await hook_aufrufen({
			pfad: '/liste',
			origin: 'http://ha.example.org',
			method: 'POST',
			body: formBody,
			ip: '172.30.32.2',
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				origin: 'https://ha.example.org',
				'x-forwarded-host': 'ha.example.org',
				'x-forwarded-proto': 'http',
				'x-ingress-path': '/api/hassio_ingress/tok1',
				'x-remote-user-id': 'ha-anna',
				'x-remote-user-name': 'anna',
				'x-remote-user-display-name': 'Anna'
			}
		});
		expect(ingressHttpsTunnel.res?.status).toBe(200);

		// 1c. Protokoll-Downgrade (http-Origin bei https-X-Forwarded-Proto) -> 403
		const ingressDowngrade = await hook_aufrufen({
			pfad: '/liste',
			origin: 'https://ha.example.org',
			method: 'POST',
			body: formBody,
			ip: '172.30.32.2',
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				origin: 'http://ha.example.org',
				'x-forwarded-host': 'ha.example.org',
				'x-forwarded-proto': 'https',
				'x-ingress-path': '/api/hassio_ingress/tok1',
				'x-remote-user-id': 'ha-anna',
				'x-remote-user-name': 'anna',
				'x-remote-user-display-name': 'Anna'
			}
		});
		expect(ingressDowngrade.res?.status).toBe(403);

		// 2. Vertrauter Ingress, aber fremder Origin -> 403
		const ingressFremd = await hook_aufrufen({
			pfad: '/liste',
			origin: 'https://styr.example.org',
			method: 'POST',
			body: formBody,
			ip: '172.30.32.2',
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				origin: 'https://evil.example',
				'x-forwarded-host': 'ha.local:8123',
				'x-forwarded-proto': 'http',
				'x-ingress-path': '/api/hassio_ingress/tok1',
				'x-remote-user-id': 'ha-anna',
				'x-remote-user-name': 'anna',
				'x-remote-user-display-name': 'Anna'
			}
		});
		expect(ingressFremd.res?.status).toBe(403);

		// 3. Nicht vertraute IP fälscht X-Ingress-Path + X-Forwarded-Host -> 403
		const unvertaut = await hook_aufrufen({
			pfad: '/liste',
			origin: 'https://styr.example.org',
			method: 'POST',
			body: formBody,
			ip: '192.168.1.99',
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				origin: 'http://ha.local:8123',
				'x-forwarded-host': 'ha.local:8123',
				'x-forwarded-proto': 'http',
				'x-ingress-path': '/api/hassio_ingress/tok1'
			}
		});
		expect(unvertaut.res?.status).toBe(403);

		// 4. Direkter POST mit passendem ORIGIN -> erlaubt (weitergeleitet weil offen/Auth)
		const direktOk = await hook_aufrufen({
			pfad: '/anmelden',
			origin: 'https://styr.example.org',
			method: 'POST',
			body: formBody,
			ip: '192.168.1.99',
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				origin: 'https://styr.example.org'
			}
		});
		expect(direktOk.res?.status).toBe(200);

		// 5. Direkter POST ohne Origin -> 403
		const ohneOrigin = await hook_aufrufen({
			pfad: '/anmelden',
			origin: 'https://styr.example.org',
			method: 'POST',
			body: formBody,
			ip: '192.168.1.99',
			headers: {
				'content-type': 'application/x-www-form-urlencoded'
			}
		});
		expect(ohneOrigin.res?.status).toBe(403);

		// 6. API-POST mit Bearer-Token und ohne Content-Type/Origin (z. B. /api/v1/liste/aufraeumen) -> erlaubt
		const sys = await system_schluessel_anlegen('HA Test', 'haushalt');
		const bearerPost = await hook_aufrufen({
			pfad: '/api/v1/liste/aufraeumen',
			origin: 'https://styr.example.org',
			method: 'POST',
			ip: '172.30.32.1',
			headers: {
				authorization: `Bearer ${sys.klartext}`
			}
		});
		expect(bearerPost.res?.status).toBe(200);
	});
});

it('zeigt für Kurzbefehle nur eine direkt erreichbare Styr-Adresse', async () => {
	const url = new URL('http://ha.lan:8123/einstellungen/kurzbefehle');
	const laden = (ingressPfad: string) => kurzbefehle_load({ url, locals: { ingressPfad } } as never);
	direkte_origin_setzen(null);
	expect(await laden('/api/hassio_ingress/abc')).toMatchObject({ direkt: null, adresse: null });
	direkte_origin_setzen('http://ha.lan:8123/app/abc_styr');
	expect(await laden('/api/hassio_ingress/abc')).toMatchObject({ direkt: null, adresse: null });
	direkte_origin_setzen('https://styr.example.org/');
	expect(await laden('/api/hassio_ingress/abc')).toMatchObject({ direkt: 'https://styr.example.org', adresse: 'https://styr.example.org/api/liste' });
	expect(await laden('')).toMatchObject({ direkt: 'http://ha.lan:8123', adresse: 'http://ha.lan:8123/api/liste' });
});

describe('Wer am anderen Ende sitzt', () => {
	const kopfzeile = () => '172.30.32.2';
	it('sagt der Socket. Hat er keine Adresse mehr, ist es niemand Vertrautes, auch wenn eine Kopfzeile das behauptet', () => {
		expect(peer_ip_lesen({ platform: { req: { socket: { remoteAddress: '192.0.2.7' } } }, getClientAddress: kopfzeile })).toBe('192.0.2.7');
		for (const req of [{ socket: { remoteAddress: undefined } }, { socket: undefined }, {}]) expect(peer_ip_lesen({ platform: { req }, getClientAddress: kopfzeile })).toBeNull();
	});
	it('ohne Socket, in der Entwicklung und in Tests, sagt es SvelteKit', () => expect(peer_ip_lesen({ getClientAddress: kopfzeile })).toBe('172.30.32.2'));
});
