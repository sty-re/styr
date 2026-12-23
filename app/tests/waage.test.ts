/**
 * Küchenwaage (2026-12-18, docs/waage.md): Koppeln, was der Schlüssel
 * öffnet, Meldungen, „Entdecken“ und Übernehmen in den Vorrat.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { isRedirect } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import { benutzer, gekocht, lebensmittel, rezept, rezeptBild, rezeptZutat, vorrat, vorratBuchung, waage } from '#lib/server/db/schema';
import { KOPPEL_MS } from '#lib/server/station_geraet';
import {
	bremse_vergessen,
	waage_anlegen,
	waage_entfernen,
	waage_koppelcode,
	waage_koppeln,
	waagen_setzen
} from '#lib/server/waage_geraet';
import { gewicht_uebernehmen, meldung, stand, waage_vergessen } from '#lib/server/waage';
import { alles_vergessen, nachricht } from '#lib/server/kochen';
import { schluessel_anlegen, system_schluessel_anlegen } from '#lib/server/api_schluessel';
import { handle } from '../src/hooks.server';
import { POST as koppeln_post } from '../src/routes/waage/v1/koppeln/+server';
import { GET as rezepte_get } from '../src/routes/waage/v1/rezepte/+server';
import { GET as rezept_get } from '../src/routes/waage/v1/rezept/[id]/+server';
import { ca_aus_pem, ca_lesen } from '#lib/server/waage_ca';
import { GET as waage_live } from '../src/routes/waage/v1/live/+server';
import { GET as live } from '../src/routes/live/+server';
import { GET as ereignisse } from '../src/routes/api/v1/ereignisse/+server';
import { alle_stroeme_schliessen, melden } from '#lib/server/live';
import { GET as waage_stand } from '../src/routes/waage/+server';
import { actions as waagen_seite, load as waagen_laden } from '../src/routes/einstellungen/waagen/+page.server';
import { load as einstellungen_laden } from '../src/routes/einstellungen/+page.server';
import { actions as vorrat_seite, load as vorrat_laden } from '../src/routes/vorrat/+page.server';
import { leeren } from './hilfe';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

beforeEach(async () => {
	await leeren();
	bremse_vergessen();
	waage_vergessen();
	alles_vergessen();
});
afterEach(() => waage_vergessen());

async function person() {
	const [b] = await db.insert(benutzer).values({ oidcSub: 'test:anna', benutzername: 'anna', anzeigename: 'Anna' }).returning();
	return b;
}

async function gekoppelt() {
	const w = await waage_anlegen('Küche', null);
	const { code } = await waage_koppelcode(w.id);
	const k = await waage_koppeln(code, { fassung: '1.0.0', geraet: 'a1b2c3d4e5f6' });
	if (!k) throw new Error('Koppeln ging nicht');
	return { w: k.waage, schluessel: k.schluessel };
}

/** Ruft den Hook auf: Umleitung, Antwort oder 'durch' samt locals. */
async function hook(pfad: string, koepfe: Record<string, string> = {}, adresse = '10.0.0.7') {
	const locals = {} as App.Locals;
	const request = new Request(`https://styr.test${pfad}`, { headers: koepfe });
	const event = {
		url: new URL(`https://styr.test${pfad}`),
		request,
		cookies: { get: (n: string) => (koepfe.cookie?.startsWith(`${n}=`) ? koepfe.cookie.slice(n.length + 1) : undefined), set() {}, delete() {} },
		locals,
		getClientAddress: () => adresse
	};
	try {
		const antwort = await handle({ event: event as any, resolve: async () => new Response('durch') });
		return { status: antwort.status, text: await antwort.text(), locals };
	} catch (f) {
		if (isRedirect(f)) return { status: f.status, text: f.location, locals };
		throw f;
	}
}

describe('Koppeln', () => {
	it('gilt einmal, und in der Datenbank steht nur der Hash', async () => {
		const w = await waage_anlegen('Küche', null);
		const { code } = await waage_koppelcode(w.id);
		const k = await waage_koppeln(code, { fassung: '1.0.0', geraet: 'A1B2C3D4E5F6', platine: 'testboard' });
		expect(k?.schluessel).toMatch(/^styrw_[A-Za-z0-9_-]{32}$/);
		expect(await waage_koppeln(code)).toBeNull();
		const [z] = await db.select().from(waage);
		expect(z.koppelHash).toBeNull();
		expect(z.schluesselHash).not.toContain(k!.schluessel.slice(6));
		expect(z).toMatchObject({ fassung: '1.0.0', geraet: 'a1b2c3d4e5f6', platine: 'testboard' });
	});

	it('verfällt nach zehn Minuten', async () => {
		const w = await waage_anlegen('Küche', null);
		const jetzt = new Date();
		const { code } = await waage_koppelcode(w.id, jetzt);
		expect(await waage_koppeln(code, {}, new Date(jetzt.getTime() + KOPPEL_MS + 1))).toBeNull();
		expect(await waage_koppeln(code, {}, new Date(jetzt.getTime() + KOPPEL_MS - 1000))).not.toBeNull();
	});

	it('ein falscher Code gibt 404', async () => {
		const w = await waage_anlegen('Küche', null);
		await waage_koppelcode(w.id);
		const antwort = await koppeln_post({
			request: new Request('https://styr.test/waage/v1/koppeln', {
				method: 'POST',
				body: JSON.stringify({ code: 'ABCDE-FGH23', fassung: '1.0.0', geraet: 'a1' })
			})
		} as any);
		expect(antwort.status).toBe(404);
		expect(await antwort.json()).toHaveProperty('fehler');
	});

	it('bremst nach fünf Versuchen je Minute und Absender', async () => {
		for (let i = 0; i < 5; i++) expect((await hook('/waage/v1/koppeln')).status).toBe(200);
		expect((await hook('/waage/v1/koppeln')).status).toBe(429);
		// Ein anderer Absender ist nicht gebremst.
		expect((await hook('/waage/v1/koppeln', {}, '10.0.0.8')).status).toBe(200);
	});
});

describe('Was der Schlüssel öffnet', () => {
	it('nur Wege unter /waage/v1/', async () => {
		const { w, schluessel } = await gekoppelt();
		const mit = { authorization: `Bearer ${schluessel}` };
		const drin = await hook('/waage/v1/melden', mit);
		expect(drin.text).toBe('durch');
		expect(drin.locals.waage?.id).toBe(w.id);

		// Außerhalb gilt er nicht: Seiten wollen eine Anmeldung, /api/ sagt 401.
		expect((await hook('/vorrat', mit)).text).toMatch(/^\/anmelden/);
		expect((await hook('/waage', mit)).text).toMatch(/^\/anmelden/);
		expect((await hook('/api/liste', mit)).status).toBe(401);
		expect((await hook('/api/v1/info', mit)).status).toBe(401);
	});

	it('ohne Waagenschlüssel kommt niemand hinein, auch nicht mit Kurzbefehl-Schlüssel', async () => {
		const b = await person();
		const api = await schluessel_anlegen(b.id, 'Siri');
		const haushalt = await schluessel_anlegen(b.id, 'Haushalt', 'haushalt');
		const system = await system_schluessel_anlegen('Home Assistant');
		const fremd = [api, haushalt, system].map((k) => ({ authorization: `Bearer ${k.klartext}` }));
		for (const koepfe of [{}, ...fremd, { authorization: 'Bearer styrw_' + 'x'.repeat(32) }]) {
			const r = await hook('/waage/v1/live', koepfe);
			expect(r.status).toBe(401);
			expect(JSON.parse(r.text)).toHaveProperty('fehler');
		}
	});

	it('entfernt gilt er beim nächsten Aufruf nicht mehr', async () => {
		const { w, schluessel } = await gekoppelt();
		await db.delete(waage).where(eq(waage.id, w.id));
		expect((await hook('/waage/v1/live', { authorization: `Bearer ${schluessel}` })).status).toBe(401);
	});

	it('die CA des Tors ist ohne Schlüssel offen, sonst nichts daneben', async () => {
		expect((await hook('/waage/v1/ca')).text).toBe('durch');
		expect((await hook('/waage/v1/ca/x')).status).toBe(401);
	});
});

/** Alles, was ein Kanal schreibt, bis er schließt. */
const mitlesen = (antwort: Response) => antwort.text();

describe('Kanäle', () => {
	it('der Kanal der Waage schließt beim Herunterfahren', async () => {
		const { w } = await gekoppelt();
		const antwort = await waage_live({
			request: new Request('https://styr.test/waage/v1/live'),
			locals: { waage: w }
		} as any);
		await stand();
		alle_stroeme_schliessen();
		expect(await mitlesen(antwort)).toContain('event: stand');
	});

	it('entfernen und neu koppeln beenden den offenen Kanal sofort', async () => {
		const { w } = await gekoppelt();
		const oeffnen = () => waage_live({ request: new Request('https://styr.test/waage/v1/live'), locals: { waage: w } } as any);
		const alt = await oeffnen();
		const { code } = await waage_koppelcode(w.id);
		await waage_koppeln(code);
		// Ohne Schließen käme text() nie zurück.
		await mitlesen(alt);
		const neu = await oeffnen();
		await waage_entfernen(w.id);
		await mitlesen(neu);
	});

	it('das Signal waage geht an offene Seiten, nicht an /api/v1/ereignisse', async () => {
		const request = new Request('https://styr.test/live');
		const seite = await live({ request, locals: {} } as any);
		const v1 = await ereignisse({ request, locals: { apiSystem: { id: 'x', name: 'HA' }, apiBereich: 'haushalt' } } as any);
		expect(v1.status).toBe(200);
		melden('waage');
		melden('liste');
		alle_stroeme_schliessen();
		expect(await mitlesen(seite)).toContain('event: waage');
		const text = await mitlesen(v1);
		expect(text).toContain('event: liste');
		expect(text).not.toContain('waage');
	});
});

describe('Schalter WAAGEN', () => {
	afterEach(() => waagen_setzen(true));
	const formular = (felder: Record<string, string>) =>
		new Request('https://styr.test/', { method: 'POST', body: new URLSearchParams(felder) });
	async function wurf(f: () => unknown) {
		try {
			await f();
			return null;
		} catch (w) {
			return w as { status: number; location?: string };
		}
	}
	const vorrat_daten = async (): Promise<any> => vorrat_laden({ cookies: { get: () => undefined }, locals: {} } as any);

	it('an: die Zeile in den Einstellungen, der Vorrat und die Wege sind da', async () => {
		const b = await person();
		const { schluessel } = await gekoppelt();
		expect(((await einstellungen_laden({ locals: { benutzer: b } } as any)) as any).waagen).toBe(1);
		expect((await vorrat_daten()).waagen).toBe(1);
		expect((await hook('/waage/v1/live', { authorization: `Bearer ${schluessel}` })).text).toBe('durch');
	});

	it('aus: nichts davon, und jeder Weg der Waage sagt 404', async () => {
		const b = await person();
		const { schluessel } = await gekoppelt();
		waagen_setzen(false);
		for (const weg of ['koppeln', 'ca', 'live', 'melden', 'rezepte', 'firmware/testboard']) {
			expect((await hook(`/waage/v1/${weg}`, { authorization: `Bearer ${schluessel}` })).status, weg).toBe(404);
		}
		expect(await wurf(() => waage_stand({ locals: { benutzer: b } } as any))).toMatchObject({ status: 404 });
		expect(await wurf(() => waagen_laden({} as any))).toMatchObject({ status: 303, location: '/einstellungen' });
		expect(((await einstellungen_laden({ locals: { benutzer: b } } as any)) as any).waagen).toBeNull();
		expect((await vorrat_daten()).waagen).toBe(0);
		const anlegen: any = await waagen_seite.anlegen({ request: formular({ name: 'Neu' }), locals: { benutzer: b } } as any);
		expect(anlegen.status).toBe(404);
		const auftrag: any = await vorrat_seite.waage_auftrag({ request: formular({ id: crypto.randomUUID() }), locals: { benutzer: b } } as any);
		expect(auftrag.status).toBe(404);
		expect(await db.select().from(waage)).toHaveLength(1);
	});
});

/* --- CA des Tors ----------------------------------------------------- */

// Selbst signiert mit openssl; der Fingerabdruck stammt aus
// `openssl x509 -noout -fingerprint -sha256`.
const CA_PEM = `-----BEGIN CERTIFICATE-----
MIIBhzCCAS2gAwIBAgIUaDZsNISV17pFaFoNlRCgReXh76owCgYIKoZIzj0EAwIw
GTEXMBUGA1UEAwwOU3R5ciBUZXN0IFJvb3QwHhcNMjYxMjE4MDMwNzUwWhcNMzYx
MjE1MDMwNzUwWjAZMRcwFQYDVQQDDA5TdHlyIFRlc3QgUm9vdDBZMBMGByqGSM49
AgEGCCqGSM49AwEHA0IABESpg0O1g3+MGshvUfSn/foKGKGwwuGhosqIukRmHb2F
AqBugpKry4fEv+Vg/YciKCwjy+jnpzjCjLayUm7+ZXWjUzBRMB0GA1UdDgQWBBRq
+U5Rrz4DXUEmkaAxIjPA0/0VUjAfBgNVHSMEGDAWgBRq+U5Rrz4DXUEmkaAxIjPA
0/0VUjAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0gAMEUCICsMpR+gZntA
4SNd2YqTFt0kBcMkop4yrYWdVu4N5TRHAiEA4k1WdoSth9gqeq2i54C6ADV6rwKH
3XpSTkRI06ziVNo=
-----END CERTIFICATE-----
`;

describe('CA des Tors', () => {
	it('zeigt den Fingerabdruck wie die Waage: vier Zeilen zu vier Gruppen', () => {
		expect(ca_aus_pem(CA_PEM)?.fingerabdruck).toEqual([
			'5B0E 3572 EC8A 2F59',
			'21E8 DCB7 5C6B 9BA0',
			'D3AB 969D FEAF 9E7F',
			'9740 E304 EE39 0575'
		]);
	});

	it('liefert genau ein Zertifikat, auch aus einer Datei mit mehr darin', async () => {
		const ordner = await mkdtemp(join(tmpdir(), 'styr-ca-'));
		const datei = join(ordner, 'root.crt');
		await writeFile(datei, `Caddy Local Authority\r\n${CA_PEM.replaceAll('\n', '\r\n')}${CA_PEM}`);
		const ca = await ca_lesen(datei);
		expect(ca?.pem).toBe(CA_PEM);
		expect(await ca_lesen(join(ordner, 'fehlt.crt'))).toBeNull();
		expect(await ca_lesen(undefined)).toBeNull();
		expect(ca_aus_pem('-----BEGIN CERTIFICATE-----\nkaputt!\n-----END CERTIFICATE-----')).toBeNull();
	});
});

/* --- Kochen ---------------------------------------------------------- */

const ANNA = { id: 'a', name: 'Anna', farbe: '#d13438', bildUrl: null };

/** Ein Rezept mit Zutaten in g, kg, ml und Stück und drei Sätzen. Gibt Rezept- und Zutat-Ids zurück. */
async function rezept_anlegen() {
	const [r] = await db
		.insert(rezept)
		.values({ titel: 'Pizzateig', anleitung: 'Mehl und Zucker in die Schüssel geben. Milch dazu.\n\nEier unterrühren.' })
		.returning();
	const namen = ['Mehl', 'Zucker', 'Milch', 'Eier'];
	const ls = await db.insert(lebensmittel).values(namen.map((name) => ({ name }))).returning();
	const z = await db
		.insert(rezeptZutat)
		.values([
			{ rezeptId: r.id, lebensmittelId: ls[0].id, menge: 500, einheit: 'g', position: 0 },
			{ rezeptId: r.id, lebensmittelId: ls[1].id, menge: 0.2, einheit: 'kg', position: 1 },
			{ rezeptId: r.id, lebensmittelId: ls[2].id, menge: 200, einheit: 'ml', position: 2 },
			{ rezeptId: r.id, lebensmittelId: ls[3].id, menge: 2, einheit: 'Stück', position: 3 }
		])
		.returning();
	return { r, mehl: z[0].id, zucker: z[1].id };
}

function kochen(rezeptId: string, seite: number) {
	return nachricht(rezeptId, ANNA, { art: 'abgleichen', geraet: 'tel', sitzung: null, version: null, seite, haken: [], timer: [] })!
		.stand!;
}

const W = { id: 'w1', name: 'Küche' };
let n = 0;
const id = () => (++n).toString(16).padStart(16, '0');

describe('Kochen an der Waage', () => {
	it('ein Ziel gibt es nur für g und kg', async () => {
		const { r, mehl, zucker } = await rezept_anlegen();
		kochen(r.id, 0);
		const s = await stand();
		expect(s.kochen?.wiegen).toEqual([
			{ id: mehl, name: 'Mehl', ziel_g: 500, erledigt: false },
			{ id: zucker, name: 'Zucker', ziel_g: 200, erledigt: false }
		]);
		// Seite 2 ist „Milch dazu.“: 200 ml bekommen kein Ziel, Styr rechnet nicht um.
		alles_vergessen();
		kochen(r.id, 2);
		expect((await stand()).kochen).toMatchObject({ seite: 2, text: 'Milch dazu.', wiegen: [] });
	});

	it('„weiter“ mit einer veralteten Seite ändert nichts', async () => {
		const { r } = await rezept_anlegen();
		const k = kochen(r.id, 2);
		const vorher = await stand();
		expect(vorher.kochen?.seite).toBe(2);

		expect((await meldung(W, { art: 'weiter', id: id(), seite: 1 })).status).toBe(200);
		let s = nachricht(r.id, ANNA, { art: 'abgleichen', geraet: 'tel', sitzung: k.sitzung, version: k.version, ...{ seite: 0, haken: [], timer: [] } })!.stand!;
		expect(s.seite).toBe(2);

		const a = await meldung(W, { art: 'weiter', id: id(), seite: 2 });
		s = nachricht(r.id, ANNA, { art: 'abgleichen', geraet: 'tel', sitzung: k.sitzung, version: null, seite: 0, haken: [], timer: [] })!.stand!;
		expect(s.seite).toBe(3);
		expect(a.body.nr).toBeGreaterThan(vorher.nr);
	});

	it('„gewogen“ mit einer Zutat, die nicht zur Seite gehört, gibt 409 und hakt nichts ab', async () => {
		const { r, mehl } = await rezept_anlegen();
		kochen(r.id, 2);
		expect((await meldung(W, { art: 'gewogen', id: id(), zutat: mehl, g: 503 })).status).toBe(409);
		alles_vergessen();
		kochen(r.id, 0);
		expect((await stand()).kochen?.wiegen[0]).toMatchObject({ erledigt: false });
	});

	it('eine Meldung mit derselben id zählt einmal', async () => {
		const { r, mehl } = await rezept_anlegen();
		const k = kochen(r.id, 0);
		const m = { art: 'gewogen', id: id(), zutat: mehl, g: 503 };
		await meldung(W, m);
		expect((await stand()).kochen?.wiegen[0]).toMatchObject({ erledigt: true, gewogen_g: 503 });

		// Am Telefon wieder abgehakt; dieselbe Meldung kommt ein zweites Mal an.
		nachricht(r.id, ANNA, { art: 'haken', geraet: 'tel', sitzung: k.sitzung, id: mehl, an: false });
		expect((await meldung(W, m)).status).toBe(200);
		expect((await stand()).kochen?.wiegen[0].erledigt).toBe(false);
	});
});

/* --- Entdecken ------------------------------------------------------- */

async function liste_holen(suche: string) {
	const a = await rezepte_get({ url: new URL(`https://styr.test/waage/v1/rezepte${suche}`), locals: { waage: W } } as any);
	return { status: a.status, body: await a.json() };
}
async function rezept_holen(rezeptId: string) {
	const a = await rezept_get({ params: { id: rezeptId }, locals: { waage: W } } as any);
	return { status: a.status, body: await a.json() };
}

describe('Entdecken an der Waage', () => {
	it('liefert die Rezepte seitenweise nach dem Titel', async () => {
		const rs = await db
			.insert(rezept)
			.values([
				{ titel: 'Waffeln', portionen: 6 },
				{ titel: 'Apfelkuchen', dauerMinuten: 75 },
				{ titel: 'Linsensuppe', portionen: 2 }
			])
			.returning();
		const [foto] = await db.insert(rezeptBild).values({ rezeptId: rs[1].id, daten: new Uint8Array([1]), typ: 'image/jpeg', groesse: 1 }).returning();

		const erste = await liste_holen('?ab=0&anzahl=2');
		expect(erste.body).toEqual({
			gesamt: 3,
			rezepte: [
				{ id: rs[1].id, titel: 'Apfelkuchen', minuten: 75, portionen: 4, bild: `/waage/v1/bild/rezept/${foto.id}?b=400&h=240` },
				{ id: rs[2].id, titel: 'Linsensuppe', portionen: 2 }
			]
		});
		const zweite = await liste_holen('?ab=2&anzahl=2');
		expect(zweite.body.rezepte.map((r: { titel: string }) => r.titel)).toEqual(['Waffeln']);
		expect((await liste_holen('?ab=-1')).status).toBe(400);
	});

	it('ein Rezept ohne Foto und ohne Menge', async () => {
		const [r] = await db.insert(rezept).values({ titel: 'Brot', anleitung: 'Teig 10 Minuten kneten.\n\nBacken.' }).returning();
		const [mehl] = await db.insert(lebensmittel).values({ name: 'Mehl' }).returning();
		await db.insert(rezeptZutat).values([
			{ rezeptId: r.id, lebensmittelId: mehl.id, menge: 500, einheit: 'g', position: 0 },
			{ rezeptId: r.id, freitext: 'Salz', position: 1 }
		]);
		const a = await rezept_holen(r.id);
		expect(a.body).toEqual({
			id: r.id,
			titel: 'Brot',
			portionen: 4,
			zutaten: [{ name: 'Mehl', menge: '500 g' }, { name: 'Salz' }],
			schritte: [{ text: 'Teig 10 Minuten kneten.', minuten: 10 }, { text: 'Backen.' }]
		});
	});

	it('ein unbekanntes Rezept gibt 404', async () => {
		expect((await rezept_holen(crypto.randomUUID())).status).toBe(404);
		expect((await rezept_holen('kein-rezept')).status).toBe(404);
	});

	it('ohne Schlüssel gibt es nichts', async () => {
		for (const pfad of ['/waage/v1/rezepte', `/waage/v1/rezept/${crypto.randomUUID()}`, `/waage/v1/bild/rezept/${crypto.randomUUID()}`]) {
			expect((await hook(pfad)).status).toBe(401);
		}
	});

	it('„kochen“ beginnt die Sitzung oder setzt die laufende fort', async () => {
		const { r } = await rezept_anlegen();
		expect((await meldung(W, { art: 'kochen', id: id(), rezept: r.id })).status).toBe(200);
		expect((await stand()).kochen).toMatchObject({ rezept: { id: r.id, titel: 'Pizzateig' }, seite: 0 });

		// Ein Telefon steigt ein und blättert; noch einmal „kochen“ fängt nicht von vorn an.
		const k = kochen(r.id, 0);
		nachricht(r.id, ANNA, { art: 'seite', geraet: 'tel', sitzung: k.sitzung, seite: 2 });
		await meldung(W, { art: 'kochen', id: id(), rezept: r.id });
		expect((await stand()).kochen?.seite).toBe(2);

		expect((await meldung(W, { art: 'kochen', id: id(), rezept: crypto.randomUUID() })).status).toBe(404);
	});

	it('„kochen“ mit derselben id zählt einmal', async () => {
		const { r } = await rezept_anlegen();
		const m = { art: 'kochen', id: id(), rezept: r.id };
		await meldung(W, m);
		const k = kochen(r.id, 0);
		nachricht(r.id, ANNA, { art: 'beenden', geraet: 'tel', sitzung: k.sitzung });
		expect((await stand()).kochen).toBeNull();

		// Dieselbe Meldung kommt ein zweites Mal an: Die beendete Sitzung bleibt beendet.
		expect((await meldung(W, m)).status).toBe(200);
		expect((await stand()).kochen).toBeNull();
	});
});

describe('Beenden an der Waage', () => {
	it('beendet für alle, merkt kein Kochen und zählt eine id einmal', async () => {
		const { r } = await rezept_anlegen();
		// Ohne Sitzung passiert nichts.
		expect((await meldung(W, { art: 'beenden', id: id(), rezept: r.id })).status).toBe(200);

		const k = kochen(r.id, 2);
		const m = { art: 'beenden', id: id(), rezept: r.id };
		expect((await meldung(W, m)).status).toBe(200);
		expect((await stand()).kochen).toBeNull();
		// Das offene Telefon erfährt beim nächsten Abgleich, wer beendet hat.
		const a = nachricht(r.id, ANNA, { art: 'abgleichen', geraet: 'tel', sitzung: k.sitzung, version: k.version, seite: 2, haken: [], timer: [] });
		expect(a).toEqual({ stand: null, beendet: 'Die Waage „Küche“' });
		expect(await db.select().from(gekocht)).toHaveLength(0);

		// Neu begonnen; dieselbe Meldung kommt ein zweites Mal an und beendet nichts.
		kochen(r.id, 0);
		expect((await meldung(W, m)).status).toBe(200);
		expect((await stand()).kochen?.rezept.id).toBe(r.id);
	});
});

/* --- Vorrat ---------------------------------------------------------- */

async function zeile(menge: number, einheit: string) {
	const [l] = await db.insert(lebensmittel).values({ name: 'Mehl Type 405' }).returning();
	const [z] = await db.insert(vorrat).values({ lebensmittelId: l.id, menge, einheit }).returning();
	return z;
}

describe('Übernehmen in den Vorrat', () => {
	it('bucht genau den Unterschied über buchen()', async () => {
		const b = await person();
		const z = await zeile(1000, 'g');
		const e = await gewicht_uebernehmen({ vorratId: z.id, brutto_g: 850, leergewicht_g: 100, benutzerId: b.id });
		expect(e).toMatchObject({ art: 'gebucht', vorher: 1000, nachher: 750 });
		const journal = await db.select().from(vorratBuchung);
		expect(journal).toHaveLength(1);
		expect(journal[0]).toMatchObject({ menge: -250, quelle: 'waage', benutzerId: b.id, vorratId: z.id });
		const [neu] = await db.select({ menge: vorrat.menge }).from(vorrat).where(eq(vorrat.id, z.id));
		expect(neu.menge).toBe(750);
	});

	it('rechnet kg in g und bucht einen Auftrag nur einmal', async () => {
		const z = await zeile(1.5, 'kg');
		const e = { vorratId: z.id, brutto_g: 2000, benutzerId: null, schluessel: 'waage:auftrag-1' };
		expect(await gewicht_uebernehmen(e)).toMatchObject({ art: 'gebucht', nachher: 2 });
		expect(await gewicht_uebernehmen({ ...e, brutto_g: 2100 })).toMatchObject({ doppelt: true });
		const journal = await db.select().from(vorratBuchung);
		expect(journal.map((j) => j.menge)).toEqual([0.5]);
	});

	it('wiegt keine Zeile in Stück', async () => {
		const z = await zeile(3, 'Stück');
		await expect(gewicht_uebernehmen({ vorratId: z.id, brutto_g: 400, benutzerId: null })).rejects.toThrow(/g und kg/);
	});
});
