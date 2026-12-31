/**
 * Styr als App in Home Assistant: Was in der Seitenleiste nicht geht, steht dort nicht,
 * und Adressen für andere Geräte sind die eigenen, nicht die von Home Assistant.
 * Alles läuft durch den Hook, wie es Ingress oder der offene Port schickt.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { braucht_adresse, falsche_adresse, kein_zugang } from '#lib/ha_app';
import { db } from '#lib/server/db';
import { benutzer, sitzung, verbindung, type Benutzer } from '#lib/server/db/schema';
import { konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_ausstellen } from '#lib/server/api_schluessel';
import { sitzung_anlegen, sitzungs_hash } from '#lib/server/auth';
import { direkte_origin_setzen, formular_ablehnen, ingress_konfig_setzen } from '#lib/server/ingress';
import { abo_einrichten, abo_token } from '#lib/server/kalender_abo';
import { koppelcode_erzeugen, koppeln, station_anlegen } from '#lib/server/station_geraet';
import { handle } from '../src/hooks.server';
import { load as abgemeldet } from '../src/routes/abgemeldet/+page.server';
import { load as anmelden } from '../src/routes/anmelden/+page.server';
import { GET as zum_anbieter } from '../src/routes/anmelden/oidc/+server';
import { POST as befehl_ausfuehren } from '../src/routes/api/v1/befehle/[name]/+server';
import { load as einstellungen } from '../src/routes/einstellungen/+page.server';
import { load as verbindungen } from '../src/routes/einstellungen/verbindungen/+page.server';
import { load as kalender } from '../src/routes/einstellungen/kalender/+page.server';
import { load as mitteilungen } from '../src/routes/einstellungen/mitteilungen/+page.server';
import { actions as personen_aktionen, load as personen } from '../src/routes/einstellungen/personen/+page.server';
import { actions as stationen_aktionen, load as stationen } from '../src/routes/einstellungen/stationen/+page.server';
import { leeren } from './hilfe';

/** Beide Aliase meinen dieselbe Datei (tests/umgebung.ts), also bekommen beide dasselbe. */
const umgebung = vi.hoisted(() => async (echt: <T>() => Promise<T>) => ({
	...(await echt<object>()),
	HA_APP_SLUG: 'abc_styr',
	VAPID_PUBLIC_KEY: 'oeffentlich',
	VAPID_PRIVATE_KEY: 'privat',
	VAPID_SUBJECT: 'mailto:anna@example.net'
}));
vi.mock('$app/env/private', umgebung);
vi.mock('$app/env/public', umgebung);
vi.mock('web-push', () => ({ sendNotification: vi.fn(), setVapidDetails: () => {}, WebPushError: class extends Error {} }));

const HA = 'http://homeassistant.local:8123';
const EIGENE = 'https://styr.example.org';
const BASIS = '/api/hassio_ingress/tok1';
const APP_HTML = readFileSync('src/app.html', 'utf8');

type Laden = (e: never) => unknown;
type Wie = { person?: string; herkunft?: string; kopf?: Record<string, string>; cookies?: Record<string, string>; pfad?: string; formular?: Record<string, string>; schluessel?: string; json?: unknown };
/** `person`: über die Seitenleiste, als dieses Konto von Home Assistant. Ohne: direkt am Port. */
async function aufruf(laden: Laden, { person, herkunft = person ? HA : EIGENE, kopf, cookies = {}, pfad = '/', formular, schluessel, json }: Wie = {}) {
	const kekse = new Map(Object.entries(cookies));
	const headers: Record<string, string> = {
		...(person && { 'x-ingress-path': BASIS, 'x-remote-user-id': `ha-${person}`, 'x-remote-user-name': person }),
		...(schluessel && { authorization: `Bearer ${schluessel}`, 'content-type': 'application/json' }),
		...kopf
	};
	const body = formular ? new URLSearchParams(formular) : json === undefined ? undefined : JSON.stringify(json);
	const request = new Request(herkunft + pfad, body ? { method: 'POST', headers: { ...headers, origin: herkunft }, body } : { headers });
	const event = {
		request,
		url: new URL(request.url),
		params: { name: new URL(request.url).pathname.split('/').at(-1) },
		locals: {} as App.Locals,
		cookies: { get: (k: string) => kekse.get(k), set: (k: string, w: string) => void kekse.set(k, w), delete: (k: string) => void kekse.delete(k) },
		getClientAddress: () => (person ? '172.30.32.2' : '192.168.1.99')
	};
	try {
		let html = '';
		const resolve: Parameters<typeof handle>[0]['resolve'] = async (e, optionen) => {
			html = (await optionen?.transformPageChunk?.({ html: APP_HTML, done: true })) ?? APP_HTML;
			const r = await laden(e as never);
			return r instanceof Response ? r : Response.json(r ?? null);
		};
		const r = await handle({ event: event as never, resolve });
		return { daten: await r.json(), status: r.status, html, kekse };
	} catch (f) {
		const { status, location } = f as { status?: number; location?: string };
		if (!location) throw f;
		return { ziel: location, status, kekse };
	}
}

let anna: Benutzer;
beforeEach(async () => {
	await leeren();
	konfig_setzen({ lokal: true, oidc: null });
	ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'eingeladen' });
	direkte_origin_setzen(null);
	[anna] = await db.insert(benutzer).values({ haBenutzerId: 'ha-anna', benutzername: 'anna', anzeigename: 'Anna' }).returning();
});
afterAll(() => {
	konfig_setzen(undefined);
	ingress_konfig_setzen(undefined);
	direkte_origin_setzen(undefined);
});

const sitzung_von = async (b: Benutzer) => ({ styr_sitzung: (await sitzung_anlegen(b.id)).id });
const lokal = async (name: string) => (await db.insert(benutzer).values({ benutzername: name, anzeigename: name, passwortHash: 'x' }).returning())[0];

describe('Mitteilungen', () => {
	it('gibt es in der Seitenleiste nicht: weder die Zeile noch die Seite noch den Satz nach dem Abmelden', async () => {
		expect((await aufruf(einstellungen, { person: 'anna' })).daten.push).toBe(false);
		expect((await aufruf(mitteilungen, { person: 'anna' })).ziel).toBe('/einstellungen');
		expect((await aufruf(abgemeldet, { person: 'fremd', pfad: '/abgemeldet' })).daten.mitteilungen).toBe(false);
	});

	it('gibt es unter der eigenen Adresse', async () => {
		const cookies = await sitzung_von(anna);
		expect((await aufruf(einstellungen, { cookies })).daten.push).toBe(true);
		expect((await aufruf(mitteilungen, { cookies })).daten.push_eingerichtet).toBe(true);
		expect((await aufruf(abgemeldet, { pfad: '/abgemeldet' })).daten.mitteilungen).toBe(true);
	});
});

describe('Abmelden', () => {
	it('steht in der Seitenleiste nur da, wenn es eine Sitzung in Styr gibt', async () => {
		// Sonst meldet Home Assistant dieselbe Person mit dem nächsten Aufruf wieder an.
		expect((await aufruf(einstellungen, { person: 'anna' })).daten.abmelden).toBe(false);
		const ben = await aufruf(einstellungen, { person: 'anna', cookies: await sitzung_von(await lokal('ben')) });
		expect(ben.daten.abmelden).toBe(true);
	});

	it('steht nicht da, wenn vom Abmelden nur noch das Cookie liegt', async () => {
		const cookies = await sitzung_von(await lokal('ben'));
		await db.delete(sitzung);
		expect((await aufruf(einstellungen, { person: 'anna', cookies })).daten.abmelden).toBe(false);
	});

	it('hängt an der Sitzung, nicht daran, wie das Konto sich anmelden kann', async () => {
		await db.update(benutzer).set({ passwortHash: 'x' });
		const r = await aufruf(einstellungen, { person: 'anna' });
		expect(r.daten).toMatchObject({ anmeldung: 'Passwort', abmelden: false });
	});

	it('steht unter der eigenen Adresse immer da', async () => {
		const cookies = await sitzung_von(anna);
		expect((await aufruf(einstellungen, { cookies })).daten.abmelden).toBe(true);
		expect(await db.select().from(sitzung)).toMatchObject([{ id: sitzungs_hash(cookies.styr_sitzung) }]);
	});
});

describe('Anmelden über OIDC', () => {
	const OIDC = { issuer: 'http://127.0.0.1:9', client_id: 'styr', name: 'SSO', anmeldung: 'eingeladen' as const, gruppen: [], emails: [] };

	it('ist in der Seitenleiste kein Weg hinein: Der Rückruf geht an die eigene Adresse, die Cookies liegen bei Home Assistant', async () => {
		konfig_setzen({ lokal: false, oidc: OIDC });
		const nur_oidc = await aufruf(anmelden, { person: 'ben', pfad: '/anmelden?weiter=/heute' });
		expect(nur_oidc.daten).toEqual({ weiter: '/heute', lokal: false, oidc: null, nurIngress: true, imIngress: true, entfernt: false });
		konfig_setzen({ lokal: true, oidc: OIDC });
		expect((await aufruf(anmelden, { person: 'ben', pfad: '/anmelden' })).daten).toMatchObject({ lokal: true, oidc: null, nurIngress: false, imIngress: true });
	});

	it('fängt dort auch über einen alten Link nicht an', async () => {
		konfig_setzen({ lokal: false, oidc: OIDC });
		const r = await aufruf(zum_anbieter as Laden, { person: 'ben', pfad: '/anmelden/oidc' });
		expect([r.ziel, [...r.kekse.keys()]]).toEqual(['/anmelden', []]);
	});

	it('geht unter der eigenen Adresse weiter', async () => {
		direkte_origin_setzen(EIGENE);
		konfig_setzen({ lokal: false, oidc: OIDC });
		expect((await aufruf(anmelden, { pfad: '/anmelden?weiter=/heute' })).ziel).toBe('/anmelden/oidc?weiter=%2Fheute');
		konfig_setzen({ lokal: true, oidc: OIDC });
		expect((await aufruf(anmelden, { pfad: '/anmelden' })).daten).toMatchObject({ lokal: true, oidc: { name: 'SSO', weg: '/anmelden/oidc' } });
	});

	it('wartet auf einen Tipp, solange die Adresse nicht eingetragen ist: Sonst läse niemand, dass sie fehlt', async () => {
		konfig_setzen({ lokal: false, oidc: OIDC });
		expect((await aufruf(anmelden, { pfad: '/anmelden' })).daten).toMatchObject({ lokal: false, oidc: { name: 'SSO', weg: '/anmelden/oidc' }, nurIngress: false });
		// Sagt der Proxy davor, dass es https ist, stimmt die Adresse auch so.
		expect((await aufruf(anmelden, { pfad: '/anmelden', kopf: { 'x-forwarded-proto': 'https' } })).ziel).toBe('/anmelden/oidc');
		// Sagt er nichts, verrät es der Browser: Diesen Kopf schickt er nur über https.
		expect((await aufruf(anmelden, { pfad: '/anmelden', kopf: { 'sec-fetch-mode': 'navigate' } })).ziel).toBe('/anmelden/oidc');
	});
});

describe('Falsche Adresse', () => {
	it('sagt nach einem Tipp, wo sie einzutragen ist. Die geratene führte ins Leere', async () => {
		direkte_origin_setzen(null);
		const tippen = async (pfad: string) => (await formular_ablehnen(new Request(`http://nas.local:3000${pfad}`, { method: 'POST', headers: { origin: 'http://nas.local:3000' } }), pfad, '').json()).fehler;
		expect(await tippen('/liste')).toBe('Unter dieser Adresse nimmt Styr nichts an. Trag sie in Home Assistant in den Einstellungen der App Styr unter „Öffentliche Adresse (ORIGIN, optional)“ ein und starte die App neu.');
		expect(await tippen('/anmelden')).toBe('Unter dieser Adresse nimmt Styr nichts an.');
	});

	const attribute = async (wie?: Wie) => {
		const { html } = await aufruf(() => null, { pfad: '/anmelden', ...wie });
		// Ein Platzhalter, den der Hook nicht kennt, stünde roh in der Seite.
		expect(html!.match(/%styr\.[\w-]+%/g)).toBeNull();
		return /data-adresse="([^"]*)" data-ha-app="([^"]*)"/.exec(html!)?.slice(1);
	};

	it('weiß die Seite, dass Styr als App läuft und ob dort eine Adresse eingestellt ist, auch an der Scanstation', async () => {
		const { code } = await koppelcode_erzeugen((await station_anlegen('Keller', 'sonstiges', anna.id)).id);
		const station = { pfad: '/vorrat/station', cookies: { styr_station: (await koppeln(code))!.schluessel } };
		expect([await attribute(), await attribute(station)]).toEqual([[EIGENE, 'ohne-adresse'], [EIGENE, 'ohne-adresse']]);
		direkte_origin_setzen(EIGENE);
		expect([await attribute(), await attribute(station)]).toEqual([[EIGENE, 'mit-adresse'], [EIGENE, 'mit-adresse']]);
	});

	it('fehlt der Hinweis, wo die richtige Adresse nicht hülfe', async () => {
		// In der Seitenleiste ist es die von Home Assistant.
		expect((await attribute({ person: 'ben' }))![0]).toBe('');
		// Und hier meldet sich niemand an, egal unter welcher Adresse.
		konfig_setzen({ lokal: false, oidc: null });
		expect((await attribute())![0]).toBe('');
	});

	it('bricht aus dem Attribut nichts aus, was ohne ORIGIN aus der Kopfzeile Host kommt', async () => {
		expect((await attribute({ herkunft: 'http://a"b$&c' }))![0]).toBe('http://a%22b$%26c');
	});

	it('nennt der Hinweis die Option der App statt .env und docker compose', () => {
		expect(falsche_adresse('https://neu.example.org', EIGENE)).toBe(
			'Styr ist auf https://styr.example.org eingestellt, du hast https://neu.example.org geöffnet. Unter dieser Adresse klappt das Anmelden nicht. Trag https://neu.example.org in Home Assistant in den Einstellungen der App Styr unter „Öffentliche Adresse (ORIGIN, optional)“ ein und starte die App neu.'
		);
		// Ohne Option nennt der Server eine Adresse, die niemand eingestellt hat.
		const leer = falsche_adresse('http://nas.local:3000', null);
		expect(leer).not.toMatch(/eingestellt|https:/);
		// Solange die Option leer ist, blendet Home Assistant sie aus.
		expect(leer).toMatch(/ Das Feld erscheint dort erst mit „Nicht verwendete optionale Konfigurationsoptionen einblenden“\.$/);
		expect(braucht_adresse('Das Abo braucht')).toMatch(/ Beide Felder erscheinen dort erst mit „Deaktivierte Ports einblenden“ und „Nicht verwendete optionale Konfigurationsoptionen einblenden“\.$/);
		const hinweis = readFileSync('src/lib/components/AdressHinweis.svelte', 'utf8');
		expect(hinweis).toMatch(/\{:else if falsch\.ha_app\}\s*\{falsche_adresse\(/);
		// Auf HTTPS eingestellt und ohne geöffnet: Wer dann umstellt, macht ohne HTTPS weiter.
		expect(hinweis).toMatch(/falsch\.ha_app !== 'ohne-adresse' && dort_oeffnen\(falsch\.erwartet, falsch\.hier\)[^]*Öffne stattdessen <a href=\{falsch\.erwartet\}>/);
	});
});

describe('Kein Zugang in der Seitenleiste', () => {
	it('steht da, wo es sich freischalten lässt, und nichts von einer Einladung, die dort nicht hilft', () => {
		const satz =
			'Dein Konto aus Home Assistant ist hier nicht freigeschaltet. Das geht in Home Assistant in den Einstellungen der App Styr unter „Kontoanlage über Ingress“ (ha_ingress_registration) mit „all“.';
		expect(kein_zugang({ entfernt: false, lokal: false })).toEqual({ titel: 'Noch kein Zugang', text: satz });
		expect(kein_zugang({ entfernt: false, lokal: true }).text).toBe(`${satz} Oder melde dich mit einem Konto von Styr an.`);
		const seite = readFileSync('src/routes/anmelden/+page.svelte', 'utf8');
		expect(seite).toContain('kein_zugang(data)');
		expect(seite).not.toMatch(/Einladung/);
	});

	it('nennt niemandem die Option, den jemand entfernt hat: Den lässt auch „all“ nicht herein', async () => {
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'alle' });
		await db.insert(benutzer).values({ haBenutzerId: 'ha-ben', benutzername: 'ben', anzeigename: 'Ben', entferntAm: new Date() });
		const { daten } = await aufruf(anmelden, { person: 'ben', pfad: '/anmelden' });
		expect(daten).toMatchObject({ lokal: true, imIngress: true, entfernt: true });
		expect(kein_zugang(daten)).toEqual({
			titel: 'Nicht mehr im Haushalt',
			text: 'Dieses Konto wurde aus Styr entfernt. Wer noch dabei ist, kann dich unter Einstellungen › Personen zurückholen. Oder melde dich mit einem Konto von Styr an.'
		});
		ingress_konfig_setzen({ aktiv: true, vertraut: ['172.30.32.2'], anmeldung: 'eingeladen' });
		expect((await aufruf(anmelden, { person: 'carla', pfad: '/anmelden' })).daten.entfernt).toBe(false);
	});

	it('nennt der Hinweis bei Personen die Optionen, wie sie in der App heißen', async () => {
		const { ingressHinweis } = (await aufruf(personen, { person: 'anna' })).daten;
		for (const name of ['„Kontoanlage über Ingress“ (ha_ingress_registration)', '„all“', '„Öffentliche Adresse (ORIGIN, optional)“']) expect(ingressHinweis).toContain(name);
		expect(ingressHinweis).not.toContain('Alle Home-Assistant-Konten');
		const { daten } = await aufruf(personen_aktionen.einladen as Laden, { person: 'anna', formular: {} });
		expect(daten).toEqual({ ingressHinweis });
	});
});

describe('Adressen für andere Geräte', () => {
	const koppeln_dort = async (wie: Wie) => {
		const s = await station_anlegen('Keller', 'sonstiges', anna.id);
		return (await aufruf(stationen_aktionen.koppeln as Laden, { ...wie, formular: { id: s.id } })).daten.koppeln;
	};

	it('sind ohne ORIGIN nicht die von Home Assistant: Dort kennt sie niemand', async () => {
		expect((await aufruf(kalender, { person: 'anna' })).daten).toMatchObject({ an: false, abo: null, ohne_adresse: true });
		// Das laufende Abo soll nicht aussehen, als gäbe es keins.
		await abo_einrichten();
		expect((await aufruf(kalender, { person: 'anna' })).daten).toMatchObject({ an: true, abo: null, ohne_adresse: true });
		expect((await aufruf(stationen, { person: 'anna' })).daten.ohne_adresse).toBe(true);
		expect(await koppeln_dort({ person: 'anna' })).toMatchObject({ adresse: null, code: expect.stringMatching(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/) });
	});

	it('sind mit ORIGIN in der Seitenleiste die eigenen, und am Port die geöffnete', async () => {
		const token = await abo_einrichten();
		const dort = `styr.example.org/kalender/abo/${token}.ics`;
		direkte_origin_setzen(EIGENE);
		for (const wie of [{ person: 'anna' }, { cookies: await sitzung_von(anna) }]) {
			expect((await aufruf(kalender, wie)).daten).toMatchObject({ an: true, abo: { https: `https://${dort}`, webcal: `webcal://${dort}` }, ohne_adresse: false });
			expect((await aufruf(stationen, wie)).daten.ohne_adresse).toBe(false);
			expect((await koppeln_dort(wie)).adresse).toMatch(/^https:\/\/styr\.example\.org\/station\/koppeln\?code=[A-Z2-9]{10}$/);
			direkte_origin_setzen(null);
		}
	});

	it('geben auch die Befehle nicht falsch heraus, und nichts ändert sich dafür', async () => {
		const { klartext } = await schluessel_ausstellen(anna.id, 'Terminal', 'alles');
		const befehl = async (name: string, eingabe: Record<string, unknown> = {}) => {
			const { daten, status } = await aufruf(befehl_ausfuehren as Laden, { person: 'anna', pfad: `/api/v1/befehle/${name}?anzeige=1`, schluessel: klartext, json: eingabe });
			return { status, ...daten };
		};
		expect((await befehl('kalender.zeigen')).ergebnis).toEqual({ abo: null });
		expect(await befehl('kalender.einrichten')).toMatchObject({ status: 409, fehler: expect.stringContaining('„Öffentliche Adresse (ORIGIN, optional)“') });
		expect(await abo_token()).toBeNull();
		const token = await abo_einrichten();
		for (const name of ['kalender.zeigen', 'kalender.erneuern']) expect((await befehl(name)).status).toBe(409);
		expect(await abo_token()).toBe(token);

		await station_anlegen('Keller', 'sonstiges', anna.id);
		const k = await befehl('stationen.koppeln', { station: 'Keller' });
		expect(k.ergebnis.adresse).toBeNull();
		expect(k.anzeige[0].text).toContain(`Code: ${k.ergebnis.code}`);
		expect(JSON.stringify(k.anzeige)).not.toMatch(/null|homeassistant/);

		direkte_origin_setzen(EIGENE);
		expect((await befehl('kalender.zeigen')).ergebnis.abo.https).toBe(`${EIGENE}/kalender/abo/${token}.ics`);
		expect((await befehl('stationen.koppeln', { station: 'Keller' })).anzeige[0].text).toContain(`Auf dem Gerät öffnen: ${EIGENE}/station/koppeln?code=`);
	});
});

it('bietet am offenen Port keine interne Kvit-Adresse als Browserlink an', async () => {
	await db.insert(verbindung).values({ app: 'kvit', url: 'http://local-kvit:3000', schluessel: '' });
	expect(await verbindungen({ locals: {} } as never)).toMatchObject({ kvit: { link: null } });
});
