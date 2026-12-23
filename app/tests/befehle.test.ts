/**
 * Befehle (lib/server/befehle/): Vollständigkeit gegen alle Aktionen und
 * schreibenden Endpunkte, Rechte je Bereich, Herkunft der Schlüssel und
 * ein Gang durch die wichtigsten Befehle über den echten Endpunkt.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer, einkaufsposten, sitzung, vorratBuchung, type Benutzer } from '#lib/server/db/schema';
import { API_BEREICHE, schluessel_anlegen, schluessel_widerrufen, system_schluessel_anlegen, type ApiBereich } from '#lib/server/api_schluessel';
import { alles_vergessen } from '#lib/server/kochen';
import { BEFEHLE, befehle_fuer, bremse_leeren } from '#lib/server/befehle';
import { bild_auspacken, pruefen } from '#lib/server/befehle/felder';
import { person_entfernen } from '#lib/server/personen';
import { waage_vergessen } from '#lib/server/waage';
import { waagen_setzen } from '#lib/server/waage_geraet';
import { handle } from '../src/hooks.server';
import { GET as verzeichnis } from '../src/routes/api/v1/befehle/+server';
import { POST as ausfuehren } from '../src/routes/api/v1/befehle/[name]/+server';
import { leeren } from './hilfe';

beforeEach(async () => {
	alles_vergessen();
	waage_vergessen();
	waagen_setzen(true);
	bremse_leeren();
	await leeren();
});

/* ------------------------------------------------------------------ */
/* Vollständigkeit                                                     */
/* ------------------------------------------------------------------ */

/**
 * Was die Oberfläche kann, ein Befehl aber bewusst nicht. Alles andere
 * braucht einen Befehl mit `deckt`.
 */
const AUSNAHMEN: Record<string, string> = {
	'/anmelden?/default': 'Anmelden: legt eine Browser-Sitzung an',
	'POST /abmelden': 'Abmelden: beendet eine Browser-Sitzung (für Schlüssel: schluessel.abmelden)',
	'/einrichten?/default': 'Erstes Konto: da gibt es noch keinen Schlüssel',
	'/einladung/[token]?/default': 'Neues Konto über eine Einladung: hat noch keinen Schlüssel',
	'/passwort/[token]?/default': 'Neues Passwort über einen Link: meldet im Browser an',
	'/station/koppeln?/default': 'Koppeln: das Gerät an der Wand bekommt sein Cookie',
	'POST /push/anmelden': 'Mitteilungen auf diesem Gerät: braucht dessen Push-Schlüssel',
	'POST /push/abmelden': 'Mitteilungen auf diesem Gerät: braucht dessen Push-Schlüssel',
	'/verbinden?/bestaetigen': 'Bestätigt „styr anmelden“: soll ein Mensch im Browser tun',
	'/verbinden?/ablehnen': 'Lehnt „styr anmelden“ ab: soll ein Mensch im Browser tun',
	'POST /anmelden/cli': 'Anfang von „styr anmelden“: hat noch keinen Schlüssel',
	'POST /anmelden/cli/abholen': 'Ende von „styr anmelden“: hat noch keinen Schlüssel',
	'POST /waage/v1/koppeln': 'Die Waage selbst: löst ihren Koppelcode ein',
	'POST /waage/v1/melden': 'Die Waage selbst: meldet Gewicht und Knopf',
	'POST /api/v1/befehle/[name]': 'Führt die Befehle selbst aus',
	'POST /api/mcp': 'Führt die Befehle selbst aus'
};

const ROUTEN = import.meta.glob<Record<string, unknown>>(['../src/routes/**/+page.server.ts', '../src/routes/**/+server.ts']);

async function aus_den_routen(): Promise<string[]> {
	const gefunden: string[] = [];
	for (const [datei, laden] of Object.entries(ROUTEN)) {
		const weg = datei.replace('../src/routes', '').replace(/\/\+[^/]+$/, '');
		const m = await laden();
		for (const a of Object.keys((m.actions as object | undefined) ?? {})) gefunden.push(`${weg}?/${a}`);
		for (const art of ['POST', 'PUT', 'PATCH', 'DELETE', 'fallback']) if (m[art]) gefunden.push(`${art} ${weg}`);
	}
	return gefunden;
}

describe('Vollständigkeit', () => {
	it('deckt jede Aktion und jeden schreibenden Endpunkt ab', async () => {
		const routen = await aus_den_routen();
		expect(routen.length).toBeGreaterThan(80);
		const gedeckt = new Set(BEFEHLE.flatMap((b) => b.deckt));
		expect(
			routen.filter((r) => !gedeckt.has(r) && !(r in AUSNAHMEN)),
			'Dafür fehlt ein Befehl (Feld `deckt`) oder eine begründete Ausnahme'
		).toEqual([]);
		// Umgekehrt: Verweise auf Wege, die es nicht (mehr) gibt, und überflüssige Ausnahmen.
		const da = new Set(routen);
		expect([...gedeckt, ...Object.keys(AUSNAHMEN)].filter((r) => !da.has(r))).toEqual([]);
		expect(Object.keys(AUSNAHMEN).filter((r) => gedeckt.has(r))).toEqual([]);
	});

	it('hat eindeutige Namen, auch als Werkzeugnamen, die jeder Client annimmt', () => {
		const namen = BEFEHLE.map((b) => b.name.replaceAll('.', '_'));
		expect(new Set(namen).size).toBe(namen.length);
		for (const n of namen) expect(n).toMatch(/^[a-z0-9_]{1,50}$/);
	});
});

/* ------------------------------------------------------------------ */
/* Über den echten Weg: Hook, Schlüssel, Endpunkt                      */
/* ------------------------------------------------------------------ */

async function person(name: string): Promise<Benutzer> {
	const [b] = await db.insert(benutzer).values({ oidcSub: `test:${name}`, benutzername: name, anzeigename: name }).returning();
	return b;
}

async function anfrage(pfad: string, token: string | null, koerper?: unknown) {
	const request = new Request(`http://styr.test${pfad}`, {
		method: koerper === undefined ? 'GET' : 'POST',
		headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
		body: koerper === undefined ? undefined : JSON.stringify(koerper)
	});
	const event = {
		request,
		url: new URL(request.url),
		locals: {} as App.Locals,
		params: { name: decodeURIComponent(pfad.split('/').at(-1)!) },
		cookies: { get: () => undefined, set: () => {}, delete: () => {} },
		getClientAddress: () => '127.0.0.1'
	};
	const antwort = await handle({
		event: event as never,
		resolve: async (e) => (koerper === undefined ? verzeichnis(e as never) : ausfuehren(e as never))
	});
	return { status: antwort.status, daten: await antwort.json() };
}
const befehl = (token: string | null, name: string, eingabe: unknown = {}) => anfrage(`/api/v1/befehle/${name}`, token, eingabe);

/** Führt aus und erwartet Erfolg. */
async function geht(token: string, name: string, eingabe: unknown = {}) {
	const r = await befehl(token, name, eingabe);
	expect(r.status, `${name}: ${JSON.stringify(r.daten)}`).toBe(200);
	return r.daten.ergebnis;
}

describe('Rechte', () => {
	it('prüft jeden Bereich gegen jeden Befehl', async () => {
		const anna = await person('anna');
		const schluessel: Record<string, { token: string; bereich: ApiBereich }> = {};
		for (const b of API_BEREICHE) schluessel[b] = { token: (await schluessel_anlegen(anna.id, b, b)).klartext, bereich: b };
		schluessel.system = { token: (await system_schluessel_anlegen('HA')).klartext, bereich: 'haushalt' };

		for (const [wer, { token, bereich }] of Object.entries(schluessel)) {
			const v = await anfrage('/api/v1/befehle', token);
			const sichtbar = new Set(v.daten.befehle.map((b: { name: string }) => b.name));
			for (const b of BEFEHLE) {
				bremse_leeren();
				const darf = API_BEREICHE.indexOf(bereich) >= API_BEREICHE.indexOf(b.geltungsbereich);
				expect(sichtbar.has(b.name), `${wer} sieht ${b.name}`).toBe(darf);
				// Ein unbekanntes Feld: Wer darf, scheitert erst an der Eingabe (400), wer nicht darf, vorher (403).
				const r = await befehl(token, b.name, { gibt_es_nicht: 1 });
				expect(r.status, `${wer} ${b.name}`).toBe(darf ? 400 : 403);
			}
		}
	});

	it('lässt alte Schlüssel nicht mehr tun als ihre Endpunkte', () => {
		// Mehr als /api/liste und /api/v1/ können, darf hier nicht stehen, sonst wachsen bestehende Schlüssel.
		expect(befehle_fuer('liste').map((b) => b.name)).toEqual(['liste.zeigen', 'liste.eintragen', 'schluessel.abmelden']);
		for (const b of befehle_fuer('haushalt')) {
			if (b.art === 'lesend' || b.name === 'schluessel.abmelden' || b.name === 'essensplan.verschieben') continue;
			expect(b.deckt.some((d) => / \/api\//.test(d)), b.name).toBe(true);
		}
	});

	it('verlangt einen Schlüssel, eine Sitzung genügt nicht, und ein Systemschlüssel wird nie „alles“', async () => {
		expect((await befehl(null, 'liste.zeigen')).status).toBe(401);
		const s = await system_schluessel_anlegen('HA');
		await db.update(apiSchluessel).set({ bereich: 'alles' }).where(eq(apiSchluessel.id, s.id));
		expect((await anfrage('/api/v1/befehle', s.klartext)).daten.bereich).toBe('haushalt');
		expect((await befehl(s.klartext, 'profil.zeigen')).status).toBe(403);
	});

	it('stellt über einen Schlüssel nur welche aus, die mit ihm und mit der Person enden', async () => {
		const anna = await person('anna');
		const ben = await person('ben');
		const a = await schluessel_anlegen(anna.id, 'CLI', 'alles');
		const kind = await geht(a.klartext, 'schluessel.anlegen', { name: 'Skript', bereich: 'alles' });
		const enkel = await geht(kind.schluessel, 'schluessel.anlegen', { name: 'Enkel', bereich: 'liste' });
		expect((await befehl(enkel.schluessel, 'liste.zeigen')).status).toBe(200);

		// Die Liste verrät keinen Klartext und keinen Hash.
		const liste = JSON.stringify(await geht(a.klartext, 'schluessel.liste'));
		expect(liste).not.toContain(kind.schluessel);
		expect(liste).not.toMatch(/"hash"/);

		expect(await schluessel_widerrufen(a.id, anna.id)).toBe(true);
		for (const t of [a.klartext, kind.schluessel, enkel.schluessel]) expect((await befehl(t, 'liste.zeigen')).status).toBe(401);

		const b = await schluessel_anlegen(ben.id, 'CLI', 'alles');
		await person_entfernen(ben.id, anna.id);
		expect((await befehl(b.klartext, 'liste.zeigen')).status).toBe(401);
	});

	it('gibt nirgends Passwort-Hash oder Sitzung aus', async () => {
		const anna = await person('anna');
		await db.update(benutzer).set({ passwortHash: '$argon2id$geheim' }).where(eq(benutzer.id, anna.id));
		await db.insert(sitzung).values({ id: 'sitzungshash', benutzerId: anna.id, laeuftAbAm: new Date(Date.now() + 1e6) });
		const t = (await schluessel_anlegen(anna.id, 'CLI', 'alles')).klartext;
		for (const b of BEFEHLE.filter((x) => x.art === 'lesend' && !x.eingabe.required && !x.name.startsWith('verbindungen'))) {
			expect(JSON.stringify(await geht(t, b.name)), b.name).not.toMatch(/argon2id|sitzungshash/);
		}
	});
});

/* ------------------------------------------------------------------ */
/* Was die Befehle tun                                                 */
/* ------------------------------------------------------------------ */

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('Ausführen', () => {
	let t: string;
	let anna: Benutzer;
	beforeEach(async () => {
		anna = await person('anna');
		t = (await schluessel_anlegen(anna.id, 'CLI', 'alles')).klartext;
	});

	it('Liste: eintragen, nach Name abhaken, löschen und zurückholen', async () => {
		const { posten } = await geht(t, 'liste.eintragen', { eingabe: '2 l Milch' });
		expect(posten).toMatchObject({ name: 'Milch', menge: 2, einheit: 'l' });
		const [zeile] = await db.select().from(einkaufsposten);
		expect(zeile.hinzugefuegtVon).toBe(anna.id);
		expect((await geht(t, 'liste.eintragen', { eingabe: 'Milch' })).schon_drauf).toBe(true);
		expect((await geht(t, 'liste.abhaken', { posten: 'milch' })).posten.erledigt).toBe(true);

		const { geloescht } = await geht(t, 'liste.entfernen', { posten: 'Milch' });
		expect((await befehl(t, 'liste.entfernen', { posten: 'Milch' })).status).toBe(404);
		await geht(t, 'liste.wiederherstellen', { zeilen: geloescht });
		expect((await geht(t, 'liste.zeigen')).erledigt[0].id).toBe(posten.id);
	});

	it('nennt bei mehrdeutigen Namen die IDs', async () => {
		await geht(t, 'liste.eintragen', { eingabe: 'Milch' });
		await geht(t, 'liste.eintragen', { eingabe: '3 l Milch', doppelt: true });
		const r = await befehl(t, 'liste.abhaken', { posten: 'Milch' });
		expect(r.status).toBe(409);
		expect(r.daten.auswahl).toHaveLength(2);
	});

	it('Vorrat: bucht über das Journal, zählt Packungen und nimmt zurück', async () => {
		const { vorrat_id } = await geht(t, 'vorrat.eintragen', { eingabe: '500 g Mehl' });
		const b = await geht(t, 'vorrat.buchen', { vorrat: 'Mehl', menge: -200 });
		expect(b.nachher).toBe(300);
		expect((await db.select().from(vorratBuchung)).every((x) => x.benutzerId === anna.id)).toBe(true);
		await geht(t, 'vorrat.rueckgaengig', { buchung_id: b.buchung_id });

		const { packungen } = await geht(t, 'vorrat.packungen', { vorrat: 'Mehl' });
		expect(packungen[0].menge).toBe(500);
		const p = { vorrat: vorrat_id, packung_id: packungen[0].id };
		await geht(t, 'vorrat.packung_aendern', { ...p, haltbar_bis: '2027-03-01', datum_art: 'mhd' });
		// Nur die Menge ändern lässt das Datum stehen.
		const nachher = await geht(t, 'vorrat.packung_aendern', { ...p, menge: 400 });
		expect(nachher.packungen[0]).toMatchObject({ menge: 400, datumArt: 'mhd' });
		expect(nachher.packungen[0].haltbarBis).toMatch(/^2027-03-01/);

		const { zeile } = await geht(t, 'vorrat.bearbeiten', { vorrat: 'Mehl', mindestmenge: 500 });
		expect(zeile).toMatchObject({ mindestmenge: 500, ort: expect.any(String) });
		expect((await geht(t, 'vorrat.nachkaufen', { vorrat: ['Mehl'] })).eingetragen).toBe(1);
	});

	it('Rezept: anlegen, Zutat, Foto, planen, kochen, abbuchen', async () => {
		const { rezept } = await geht(t, 'rezepte.anlegen', { titel: 'Pfannkuchen' });
		await geht(t, 'rezepte.zutat_hinzufuegen', { rezept: 'Pfannkuchen', eingabe: '250 g Mehl' });
		await geht(t, 'rezepte.bearbeiten', { rezept: rezept.id, anleitung: 'Teig rühren.\n\nAusbacken.' });
		await geht(t, 'rezepte.bild_setzen', { rezept: rezept.id, bild: PNG.toString('base64') });
		expect((await geht(t, 'rezepte.bild_zeigen', { rezept: rezept.id })).bild).toEqual({
			typ: 'image/png',
			groesse: PNG.byteLength,
			base64: PNG.toString('base64')
		});

		const plan = await geht(t, 'essensplan.planen', { datum: '2030-01-05', rezept: 'pfannkuchen', fehlendes_auf_die_liste: true });
		expect(plan.eingetragen).toBe(1);

		await geht(t, 'vorrat.eintragen', { eingabe: '1000 g Mehl' });
		expect((await befehl(t, 'kochen.seite', { rezept: 'Pfannkuchen', seite: 1 })).status).toBe(409);
		await geht(t, 'kochen.beginnen', { rezept: 'Pfannkuchen' });
		expect((await geht(t, 'kochen.seite', { rezept: 'Pfannkuchen', seite: 1 })).stand.seite).toBe(1);
		const { timer_id } = await geht(t, 'kochen.timer_stellen', { rezept: 'Pfannkuchen', sekunden: 600 });
		const { stand } = await geht(t, 'kochen.timer_anhalten', { rezept: 'Pfannkuchen', timer_id });
		expect(stand.timer).toMatchObject([{ id: timer_id, laeuft: false }]);
		await geht(t, 'kochen.fertig', { rezept: 'Pfannkuchen' });
		const { verbrauch } = await geht(t, 'kochen.verbrauch_zeigen', { rezept: 'Pfannkuchen' });
		const posten = verbrauch.posten.map((p: { lebensmittelId: string; einheit: string; rezept: number }) => ({
			lebensmittelId: p.lebensmittelId,
			einheit: p.einheit,
			menge: p.rezept
		}));
		expect(await geht(t, 'kochen.verbrauch_abbuchen', { rezept: 'Pfannkuchen', id: verbrauch.id, posten })).toEqual({ art: 'gebucht', sachen: 1 });
		expect((await geht(t, 'vorrat.zeigen')).bestand[0].menge).toBe(750);
	});

	it('Scannen: unbekannten Code zuordnen, dann bucht er', async () => {
		const erster = await geht(t, 'scan.buchen', { code: '4006381333931', richtung: 'ein' });
		expect(erster.ergebnis.art).toBe('unbekannt');
		await geht(t, 'scan.zuordnen', { produkt_id: erster.ergebnis.produkt.id, je_scan: '1 Dose', neuer_name: 'Mais', buchen: true, richtung: 'ein' });
		const zweiter = await geht(t, 'scan.buchen', { code: '4006381333931', richtung: 'ein' });
		expect(zweiter.ergebnis.buchung).toMatchObject({ name: 'Mais', jetzt: 2 });
	});

	it('Waage: Auftrag, Leergewicht und Übernehmen buchen den Unterschied; ausgeschaltet gibt es sie nicht', async () => {
		await geht(t, 'vorrat.eintragen', { eingabe: '500 g Mehl' });
		expect((await befehl(t, 'waage.leergewicht', { g: 50 })).status).toBe(409);
		await geht(t, 'waage.auftrag', { vorrat: 'Mehl' });
		await geht(t, 'waage.leergewicht', { g: 50 });
		expect((await befehl(t, 'waage.uebernehmen')).daten.fehler).toMatch(/wiegt keine Waage/);
		const r = await geht(t, 'waage.uebernehmen', { g: 350 });
		expect(r).toEqual({ buchung_id: expect.any(String), nachher: 300 });
		expect((await geht(t, 'waage.zeigen')).auftrag).toBeNull();

		waagen_setzen(false);
		const v = await anfrage('/api/v1/befehle', t);
		expect(v.daten.befehle.some((b: { gruppe: string }) => b.gruppe === 'waage')).toBe(false);
		expect((await befehl(t, 'waage.zeigen')).status).toBe(404);
	});

	it('meldet Unpassendes als 400 mit einem Satz, nicht als 500', async () => {
		const faelle: [string, unknown, RegExp][] = [
			['liste.eintragen', {}, /„eingabe“ fehlt/],
			['liste.eintragen', { eingabe: 5 }, /muss Text sein/],
			['liste.zeigen', { laden: 'rewe' }, /kennt nur/],
			['essensplan.planen', { datum: '2026-02-31', freitext: 'x' }, /gültiger Tag/],
			['rezepte.zutat_entfernen', { zutat_id: '1' }, /UUID/],
			['liste.wiederherstellen', { zeilen: [{ id: 'kaputt', freitext: 'x' }] }, /passen nicht/]
		];
		for (const [name, eingabe, satz] of faelle) {
			const r = await befehl(t, name, eingabe);
			expect(r.status, name).toBe(400);
			expect(r.daten.fehler).toMatch(satz);
		}
		expect((await befehl(t, 'gibt.es_nicht')).status).toBe(404);
	});

	it('bremst eine Endlosschleife', async () => {
		let letzter = 0;
		for (let i = 0; i < 301; i++) letzter = (await befehl(t, 'liste.zeigen')).status;
		expect(letzter).toBe(429);
	});
});

describe('Eingabe', () => {
	it('nimmt nur echte Bilder, egal was behauptet wird', () => {
		expect(bild_auspacken(`data:image/jpeg;base64,${PNG.toString('base64')}`, 1e6).typ).toBe('image/png');
		expect(() => bild_auspacken(Buffer.from('<svg onload=alert(1)>').toString('base64'), 1e6)).toThrow(/kein Bild/);
		expect(() => bild_auspacken(PNG.toString('base64'), 10)).toThrow(/zu groß/);
	});

	it('lässt keine Felder aus dem Prototyp durch', () => {
		const schema = { type: 'object', properties: {}, additionalProperties: false };
		expect(pruefen(schema, JSON.parse('{"constructor": 1}'))).toMatch(/gibt es hier nicht/);
	});
});
