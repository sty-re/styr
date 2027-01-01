/**
 * Befehle (lib/server/befehle/): Vollständigkeit gegen alle Aktionen und
 * schreibenden Endpunkte, Rechte je Bereich, Herkunft der Schlüssel und
 * ein Gang durch die wichtigsten Befehle über den echten Endpunkt.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer, einkaufsposten, rezept, sitzung, verbindung, vorratBuchung, type Benutzer } from '#lib/server/db/schema';
import { schluessel_anlegen, schluessel_ausstellen, schluessel_widerrufen, system_schluessel_anlegen } from '#lib/server/api_schluessel';
import { konfig_setzen } from '#lib/server/anmeldung_konfig';
import { ki_bilden, ki_setzen } from '#lib/server/ki_konfig';
import { einladung_anlegen, einladung_lesen } from '#lib/server/einladung';
import { alles_vergessen } from '#lib/server/kochen';
import { BEFEHLE, bremse_leeren } from '#lib/server/befehle';
import { bild_auspacken, pruefen } from '#lib/server/befehle/felder';
import { passwort_link_lesen, person_entfernen } from '#lib/server/personen';
import { meldung, waage_verbinden, waage_vergessen } from '#lib/server/waage';
import { waagen_setzen } from '#lib/server/waage_geraet';
import { GET as liste_alt } from '../src/routes/api/liste/+server';
import { anfrage, befehl, geht, person, PNG } from './befehle_weg';
import { formularfelder } from './formularfelder';
import { leeren, titelbild_geben } from './hilfe';

beforeEach(async () => {
	alles_vergessen();
	waage_vergessen();
	waagen_setzen(true);
	// Eingerichtet, aber nie gefragt: Unter .invalid antwortet niemand.
	ki_setzen(ki_bilden({ KI_ANBIETER: 'kompatibel', KI_ADRESSE: 'http://ki.invalid', KI_SPRACHE_ADRESSE: 'http://ki.invalid' }));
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
	'POST /push/zuletzt': 'Mitteilungen auf diesem Gerät: ändert nichts, fragt nur, was es zuletzt bekam',
	'/verbinden?/bestaetigen': 'Bestätigt „styr anmelden“: soll ein Mensch im Browser tun',
	'/verbinden?/ablehnen': 'Lehnt „styr anmelden“ ab: soll ein Mensch im Browser tun',
	'POST /anmelden/cli': 'Anfang von „styr anmelden“: hat noch keinen Schlüssel',
	'POST /anmelden/cli/abholen': 'Ende von „styr anmelden“: hat noch keinen Schlüssel',
	'POST /rezepte/[id]/fassungen': 'Editor: hebt einen Stand auf, der beim gleichzeitigen Bearbeiten verlor. Ein Befehl bekommt stattdessen 409 mit dem neuen Stand',
	'POST /waage/v1/koppeln': 'Die Waage selbst: löst ihren Koppelcode ein',
	'POST /waage/v1/melden': 'Die Waage selbst: meldet Gewicht und Knopf',
	'/einstellungen/verbindungen?/klopfen': 'Anklopfen: Ein Mensch vergleicht die Zahl auf zwei Bildschirmen. Ein Befehl verbindet mit einem Schlüssel',
	'/einstellungen/verbindungen?/klopfen_zurueck': 'Anklopfen: wie oben',
	'/einstellungen/verbindungen?/klopfen_erlauben': 'Anklopfen: soll ein Mensch im Browser tun',
	'/einstellungen/verbindungen?/klopfen_ablehnen': 'Anklopfen: soll ein Mensch im Browser tun',
	'/einstellungen/kurzbefehle?/freigaben': 'Nur die angemeldete Person darf den Zugriff von Home Assistant festlegen',
	'/home-assistant?/default': 'Die Freigabe bestätigt jemand in Styr selbst',
	'POST /api/v1/home-assistant': 'Home Assistant hat noch keinen Schlüssel',
	'POST /api/v1/anklopfen': 'Pleje klopft an: hat noch keinen Schlüssel',
	'DELETE /api/v1/anklopfen': 'Pleje nimmt es zurück: hat noch keinen Schlüssel',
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

	it('hat für jedes Feld eines Formulars ein Feld im Befehl', () => {
		const fehlt: string[] = [];
		const benutzt = new Set<string>();
		const aktionen = [...new Set(BEFEHLE.flatMap((b) => b.deckt))].filter((d) => d.includes('?/'));
		for (const aktion of aktionen) {
			// Teilen sich zwei Befehle eine Aktion (Rezept anlegen oder übernehmen), zählt, was sie zusammen können.
			const schema = new Set(BEFEHLE.filter((b) => b.deckt.includes(aktion)).flatMap((b) => Object.keys(b.eingabe.properties ?? {})));
			for (const feld of formularfelder(aktion)) {
				const anders = FELDER_ANDERS[aktion]?.[feld];
				if (anders !== undefined) benutzt.add(`${aktion} ${feld}`);
				if (!(anders?.startsWith('(') || schema.has(anders ?? feld))) fehlt.push(`${aktion}: ${feld}`);
			}
		}
		expect(aktionen.length).toBeGreaterThan(70);
		expect(fehlt).toEqual([]);
		// Und keine Übersetzung für Felder, die kein Formular mehr liest.
		expect(Object.entries(FELDER_ANDERS).flatMap(([a, f]) => Object.keys(f).map((k) => `${a} ${k}`)).filter((x) => !benutzt.has(x))).toEqual([]);
	});

	it('hat eindeutige Namen, auch als Werkzeugnamen, die jeder Client annimmt', () => {
		const namen = BEFEHLE.map((b) => b.name.replaceAll('.', '_'));
		expect(new Set(namen).size).toBe(namen.length);
		for (const n of namen) expect(n).toMatch(/^[a-z0-9_]{1,50}$/);
	});
});

/**
 * Was die beiden älteren Bereiche dürfen, von Hand geschrieben und nicht aus
 * den Befehlen abgeleitet: Ein falscher `geltungsbereich` fällt so auf. Mehr
 * als /api/liste und /api/v1/ können, darf hier nicht stehen, sonst wachsen
 * bestehende Schlüssel.
 */
const DARF_LISTE = ['liste.zeigen', 'liste.eintragen'];
const DARF_HAUSHALT = [
	'styr.info',
	'heute.zeigen',
	'liste.aendern',
	'liste.abhaken',
	'liste.entfernen',
	'liste.aufraeumen',
	'vorrat.zeigen',
	'vorrat.buchen',
	'vorrat.rueckgaengig',
	'essensplan.zeigen',
	'essensplan.planen',
	'essensplan.aendern',
	'essensplan.verschieben',
	'essensplan.entfernen',
	'essensplan.auf_die_liste',
	'rezepte.liste',
	'rezepte.zeigen',
	'rezepte.bild_zeigen',
	'kassenbon.wissen',
	'kassenbon.abgleichen',
	'kassenbon.einraeumen',
	'kassenbon.merken',
	'kassenbon.vergessen',
	'kassenbon.zuruecknehmen'
];
/** Sich selbst widerrufen darf jeder Schlüssel einer Person. */
const ABMELDEN = 'schluessel.abmelden';

/**
 * Formularfelder, die im Schema des Befehls anders heißen: Aktion → Feld →
 * Name dort. In Klammern steht, warum es keins gibt.
 */
const FELDER_ANDERS: Record<string, Record<string, string>> = {
	'/liste?/hinzufuegen': { schluessel: '(erkennt dieselbe Eingabe wieder, wenn nur die Antwort verloren ging)' },
	'/vorrat?/hinzufuegen': { schluessel: '(wie bei der Liste)' },
	'/liste?/menge': { id: 'posten' },
	'/liste?/umschalten': { id: 'posten', ziel: 'erledigt', schluessel: '(erkennt einen nachgesendeten Haken wieder)' },
	'/liste?/aufraeumen': { gesehen: '(der Befehl meint alles Abgehakte)' },
	'/liste?/einraeumen': { gesehen: '(der Befehl meint alles Abgehakte)' },
	'/liste?/entfernen': { id: 'posten' },
	'/liste?/kategorie': { id: 'lebensmittel' },
	'/liste?/laden': { id: 'lebensmittel' },
	'/vorrat?/aendern': { id: 'vorrat', schritt: 'menge' },
	'/vorrat?/charge_zurueck': { buchung: 'buchung_id' },
	'/vorrat?/bearbeiten': { id: 'vorrat', geaendert: '(ein Befehl schickt nur, was sich ändert)', haltbar_bis: '(nur noch von alten Seiten, sonst vorrat.packung_aendern)' },
	'/vorrat?/charge_sichern': { id: 'packung_id', datum: 'haltbar_bis', art: 'datum_art' },
	'/vorrat?/charge_loeschen': { id: 'packung_id' },
	'/vorrat?/entfernen': { id: 'vorrat' },
	'/vorrat?/auf_die_liste': { id: 'vorrat' },
	'/vorrat?/alle_auf_die_liste': { id: 'vorrat' },
	'/vorrat?/eingang_oeffnen': { produkt: 'produkt_id' },
	'/vorrat?/eingang_zuordnen': { produkt: 'produkt_id', name: 'neuer_name' },
	'/vorrat?/eingang_verwerfen': { produkt: 'produkt_id' },
	'/vorrat?/code_aendern': { id: 'code_id' },
	'/vorrat?/code_loeschen': { id: 'code_id' },
	'/vorrat/codes?/code_aendern': { id: 'code_id' },
	'/vorrat/codes?/code_loeschen': { id: 'code_id' },
	'/vorrat?/waage_auftrag': { id: 'vorrat' },
	'/vorrat?/waage_leergewicht': { auftrag: '(gilt dem laufenden Auftrag)' },
	'/vorrat?/waage_uebernehmen': { id: 'vorrat', leer: 'leergewicht_g', angebot: 'angebot_id', auftrag: '(der laufende Auftrag der Zeile)' },
	'/vorrat?/waage_abbrechen': { auftrag: '(gilt dem laufenden Auftrag)' },
	'/vorrat?/waage_angebot_verwerfen': { angebot: 'angebot_id' },
	'/vorrat/station?/scan': {
		geraet: '(immer wie die Kamera)',
		zeit: '(Uhrzeit aus der Warteschlange ohne Netz, ein Befehl kommt sofort an)',
		nachgesendet: '(nur für die Warteschlange ohne Netz)'
	},
	'/vorrat/station?/zuordnen': {
		produkt: 'produkt_id',
		menge: 'je_scan',
		einheit: 'je_scan',
		geraet: '(immer wie die Kamera)',
		zeit: '(Uhrzeit aus der Warteschlange ohne Netz, ein Befehl kommt sofort an)',
		nachgesendet: '(wertet das Zuordnen nicht aus)'
	},
	'/vorrat/station?/spaeter': {
		produkt: 'produkt_id',
		geraet: '(immer wie die Kamera)',
		zeit: '(Uhrzeit aus der Warteschlange ohne Netz, ein Befehl kommt sofort an)',
		nachgesendet: '(wertet der Eingang nicht aus)',
		gs1: '(der Eingang merkt sich nur den Code)'
	},
	'/vorrat/station?/anzahl': { buchung: 'buchung_id' },
	'/vorrat/station?/rueckgaengig': { buchung: 'buchung_id' },
	'/vorrat/station?/falsch': { buchung: 'buchung_id' },
	'/essen?/planen': { rezept_id: 'rezept', schluessel: '(wie bei der Liste)' },
	'/essen?/auf_die_liste': { ab: 'von' },
	'/rezepte/[id]?/planen': { liste: 'fehlendes_auf_die_liste', schluessel: '(wie bei der Liste)' },
	'/einstellungen/mitteilungen?/schalten': { welcher: 'welche' },
	'/einstellungen/kurzbefehle?/widerrufen': { id: 'schluessel_id' },
	'/einstellungen/personen?/widerrufen': { id: 'einladung_id' },
	'/einstellungen/personen?/entfernen': { id: 'person' },
	'/einstellungen/personen?/zurueckholen': { id: 'person' },
	'/einstellungen/personen?/passwort_link': { id: 'person' },
	'/einstellungen/lagerorte?/umbenennen': { schluessel: 'ort' },
	'/einstellungen/lagerorte?/vorauswahl': { schluessel: 'ort' },
	'/einstellungen/lagerorte?/entfernen': { schluessel: 'ort' },
	'/einstellungen/stationen?/koppeln': { id: 'station' },
	'/einstellungen/stationen?/entfernen': { id: 'station' },
	'/einstellungen/waagen?/koppeln': { id: 'waage' },
	'/einstellungen/waagen?/entfernen': { id: 'waage' },
	'/einstellungen/waagen?/firmware': { datei: 'abbild' }
};

describe('Rechte', () => {
	/** Beispieldaten und zu jedem Befehl im Bereich `haushalt` eine gültige Eingabe, in einer Reihenfolge, die aufgeht. */
	async function haushalt_durchspielen(token: string) {
		const erg: Record<string, any> = {};
		const ruf = async (name: string, eingabe: unknown = {}) => (erg[name] = await geht(token, name, eingabe));
		const [r] = await db.insert(rezept).values({ titel: 'Dal' }).returning();
		await titelbild_geben(r.id, PNG, 'image/png');
		await ruf('styr.info');
		await ruf('heute.zeigen');
		await ruf('liste.eintragen', { eingabe: '2 l Milch', notiz: 'Bio' });
		await ruf('liste.zeigen');
		await ruf('liste.aendern', { posten: 'Milch', menge_text: '3 l' });
		await ruf('liste.abhaken', { posten: 'Milch' });
		await ruf('liste.aufraeumen');
		await geht(token, 'liste.eintragen', { eingabe: 'Brot' });
		await ruf('liste.entfernen', { posten: 'Brot' });
		await ruf('vorrat.buchen', { name: 'Mehl', menge: 500, einheit: 'g' });
		await ruf('vorrat.zeigen');
		await ruf('vorrat.rueckgaengig');
		await ruf('rezepte.liste');
		await ruf('rezepte.zeigen', { rezept: 'Dal' });
		await ruf('rezepte.bild_zeigen', { rezept: 'Dal' });
		const { eintrag } = await ruf('essensplan.planen', { datum: '2030-01-05', rezept: 'Dal' });
		await ruf('essensplan.aendern', { id: eintrag.id, datum: '2030-01-06' });
		await ruf('essensplan.verschieben', { id: eintrag.id, um: 1 });
		await ruf('essensplan.zeigen', { von: '2030-01-01' });
		await ruf('essensplan.auf_die_liste');
		await ruf('essensplan.entfernen', { id: eintrag.id });
		const bon = { beleg: 'test:1', laden: 'EDEKA', tag: new Date().toISOString().slice(0, 10), zeilen: [{ nr: 1, text: 'WEIZENMEHL', name: 'Mehl' }] };
		await ruf('kassenbon.wissen');
		await ruf('kassenbon.merken', { ...bon, nr: 1, lebensmittel: 'Mehl', menge: '1000 g' });
		await ruf('kassenbon.abgleichen', bon);
		await ruf('kassenbon.einraeumen', bon);
		await ruf('kassenbon.zuruecknehmen', { beleg: bon.beleg });
		await ruf('kassenbon.vergessen', { ...bon, nr: 1 });
		return erg;
	}

	it('prüft jeden Schlüssel gegen jeden Befehl, nach der festen Tabelle', async () => {
		const anna = await person('anna');
		const alle = BEFEHLE.map((b) => b.name);
		const faelle: [string, string, string[]][] = [
			['liste', (await schluessel_anlegen(anna.id, 'l', 'liste')).klartext, [...DARF_LISTE, ABMELDEN]],
			['haushalt', (await schluessel_anlegen(anna.id, 'h', 'haushalt')).klartext, [...DARF_LISTE, ...DARF_HAUSHALT, ABMELDEN]],
			['alles', (await schluessel_anlegen(anna.id, 'a', 'alles')).klartext, alle],
			['System liste', (await system_schluessel_anlegen('S', 'liste')).klartext, DARF_LISTE],
			['System haushalt', (await system_schluessel_anlegen('HA')).klartext, [...DARF_LISTE, ...DARF_HAUSHALT]]
		];
		for (const [wer, token, darf] of faelle) {
			const v = await anfrage('/api/v1/befehle', token);
			expect(v.daten.befehle.map((b: { name: string }) => b.name).sort(), wer).toEqual([...darf].sort());
			for (const name of alle.filter((n) => !darf.includes(n))) {
				bremse_leeren();
				expect((await befehl(token, name)).status, `${wer} ${name}`).toBe(403);
			}
		}
	});

	it('führt mit Bereich „haushalt“ jeden erlaubten Befehl aus, auch ohne Person', async () => {
		const anna = await person('anna');
		for (const s of [await schluessel_anlegen(anna.id, 'h', 'haushalt'), await system_schluessel_anlegen('HA')]) {
			await db.delete(rezept);
			const erg = await haushalt_durchspielen(s.klartext);
			expect(Object.keys(erg).sort()).toEqual([...DARF_LISTE, ...DARF_HAUSHALT].sort());
			expect(erg['liste.zeigen'].offen[0]).toMatchObject({ name: 'Milch', notiz: 'Bio', id: expect.any(String) });
			expect(erg['liste.aufraeumen'].geloescht).toHaveLength(1);
			expect(erg['vorrat.zeigen'].bestand[0]).toMatchObject({ name: 'Mehl', menge: 500 });
			expect(erg['rezepte.bild_zeigen'].bild.typ).toBe('image/png');
			expect(erg['essensplan.zeigen'].eintraege[0].datum).toBe('2030-01-07');
		}
	});

	it('zeigt und nimmt mit Bereich „liste“ nur, was /api/liste schon konnte', async () => {
		const anna = await person('anna');
		const h = (await schluessel_anlegen(anna.id, 'h', 'haushalt')).klartext;
		const l = (await schluessel_anlegen(anna.id, 'l', 'liste')).klartext;
		await geht(h, 'liste.eintragen', { eingabe: '2 l Milch', notiz: 'geheim' });
		await geht(h, 'liste.eintragen', { eingabe: 'Brot' });
		await geht(h, 'liste.abhaken', { posten: 'Brot' });

		const gezeigt = await geht(l, 'liste.zeigen');
		expect(gezeigt).toEqual({
			laden: null,
			offen: [{ name: 'Milch', menge: '2 l', laden: null }],
			anderswo: 0,
			text: expect.stringContaining('Milch')
		});
		const alt = await liste_alt({ locals: { benutzer: anna }, url: new URL('http://styr.test/api/liste') } as never);
		expect(gezeigt).toEqual(await alt.json());

		expect(await geht(l, 'liste.eintragen', { eingabe: 'Milch und 3 Äpfel' })).toEqual({
			eingetragen: ['Äpfel'],
			schon_drauf: ['Milch'],
			text: expect.any(String)
		});
		for (const mehr of [{ notiz: 'x' }, { doppelt: true }]) expect((await befehl(l, 'liste.eintragen', { eingabe: 'Tee', ...mehr })).status).toBe(400);
		const v = await anfrage('/api/v1/befehle', l);
		expect(Object.keys(v.daten.befehle.find((b: { name: string }) => b.name === 'liste.eintragen').eingabe.properties)).toEqual(['eingabe']);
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

	it('beendet mit einem Schlüssel auch Einladungen und Passwort-Links, die über ihn oder seine Nachkommen entstanden', async () => {
		const anna = await person('anna');
		const [ben] = await db
			.insert(benutzer)
			.values({ benutzername: 'ben', anzeigename: 'Ben', passwortHash: '$argon2id$x' })
			.returning();
		konfig_setzen({ lokal: true, oidc: null });
		try {
			const a = await schluessel_anlegen(anna.id, 'CLI', 'alles');
			const kind = await geht(a.klartext, 'schluessel.anlegen', { name: 'Skript', bereich: 'alles' });
			const token = (adresse: string) => adresse.split('/').at(-1)!;
			const einladung = token((await geht(a.klartext, 'personen.einladen')).adresse);
			const vom_kind = token((await geht(kind.schluessel, 'personen.einladen')).adresse);
			const link = token((await geht(kind.schluessel, 'personen.passwort_link', { person: ben.id })).adresse);
			const von_hand = (await einladung_anlegen(anna.id)).token;
			for (const t of [einladung, vom_kind, von_hand]) expect((await einladung_lesen(t)).stand).toBe('gueltig');
			expect((await passwort_link_lesen(link)).stand).toBe('gueltig');

			await schluessel_widerrufen(a.id, anna.id);
			for (const t of [einladung, vom_kind]) expect((await einladung_lesen(t)).stand).toBe('unbekannt');
			expect((await passwort_link_lesen(link)).stand).toBe('unbekannt');
			expect((await einladung_lesen(von_hand)).stand).toBe('gueltig');
		} finally {
			konfig_setzen(undefined);
		}
	});

	it('vergibt auch gleichzeitig nie mehr als zehn Schlüssel je Person', async () => {
		const anna = await person('anna');
		for (let i = 0; i < 8; i++) await schluessel_anlegen(anna.id, `s${i}`);
		const erg = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => schluessel_ausstellen(anna.id, `neu${i}`, 'liste')));
		expect(erg.filter((e) => e.status === 'fulfilled')).toHaveLength(2);
		expect(await db.$count(apiSchluessel)).toBe(10);
	});

	it('merkt auch über mehrere Stufen, dass Pleje seinen Schlüssel verliert', async () => {
		const anna = await person('anna');
		const a = await schluessel_anlegen(anna.id, 'A', 'alles');
		const b = await schluessel_anlegen(anna.id, 'B', 'alles', a.id);
		await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje', von: anna.id, ueber: b.id });
		await db.insert(verbindung).values({ app: 'pleje', url: 'http://pleje', schluessel: 'x', gegenseitig: true });
		await schluessel_widerrufen(a.id, anna.id);
		expect((await db.select().from(verbindung))[0].gegenseitig).toBe(false);
		await db.delete(verbindung);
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
		const { rezept } = await geht(t, 'rezepte.anlegen', { titel: 'Pfannkuchen', schritte: [{ text: 'Teig rühren' }, { text: 'Portionsweise ausbacken' }] });
		expect(rezept.entwurf).toBe(false);
		await geht(t, 'rezepte.zutat_hinzufuegen', { rezept: 'Pfannkuchen', eingabe: '250 g Mehl', schritt: '1' });
		await geht(t, 'rezepte.bild_setzen', { rezept: rezept.id, bild: PNG.toString('base64') });
		expect((await geht(t, 'rezepte.bild_zeigen', { rezept: rezept.id })).bild).toEqual({
			typ: 'image/png',
			groesse: PNG.byteLength,
			base64: PNG.toString('base64')
		});

		const plan = await geht(t, 'essensplan.planen', { datum: '2030-01-05', rezept: 'pfannkuchen', portionen: 8, fehlendes_auf_die_liste: true });
		expect(plan).toMatchObject({ eingetragen: 1, eintrag: { portionen: 8 } });
		expect((await db.select().from(einkaufsposten))[0].menge).toBe(500);
		expect((await geht(t, 'essensplan.aendern', { id: plan.eintrag.id, portionen: null })).eintrag.portionen).toBeNull();

		await geht(t, 'vorrat.eintragen', { eingabe: '1000 g Mehl' });
		expect((await befehl(t, 'kochen.seite', { rezept: 'Pfannkuchen', seite: 1 })).status).toBe(409);
		expect((await geht(t, 'kochen.beginnen', { rezept: 'Pfannkuchen', portionen: 8 })).jetzt).toMatchObject({ portionen: 8, schritt: null, zutaten: [{ name: 'Mehl', menge: 500 }] });
		// Noch einmal beginnen steigt nur ein, erst eine Angabe stellt um.
		expect((await geht(t, 'kochen.beginnen', { rezept: 'Pfannkuchen' })).stand.portionen).toBe(8);
		expect((await geht(t, 'kochen.portionen', { rezept: 'Pfannkuchen', portionen: 2 })).jetzt.zutaten[0].menge).toBe(125);
		expect((await geht(t, 'kochen.seite', { rezept: 'Pfannkuchen', seite: 1 })).jetzt).toMatchObject({ schritt: 1, text: 'Teig rühren' });
		await geht(t, 'kochen.schritt_uebernehmen', { rezept: 'Pfannkuchen', schritt: '2' });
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
		// Abgebucht wird für die zwei Portionen, die gekocht wurden.
		expect((await geht(t, 'vorrat.zeigen')).bestand[0].menge).toBe(875);
	});

	it('Einräumen: zurück geht es nur über das Journal, Vorrat und Packungen bleiben gleich', async () => {
		await geht(t, 'vorrat.eintragen', { eingabe: '500 g Mehl' });
		await geht(t, 'liste.eintragen', { eingabe: '200 g Mehl' });
		await geht(t, 'liste.abhaken', { posten: 'Mehl' });
		const { geloescht, buchungen } = await geht(t, 'liste.einraeumen');
		const { buchungId: _, ...ohne_id } = buchungen[0];
		expect((await befehl(t, 'liste.einraeumen_zuruecknehmen', { geloescht, buchungen: [ohne_id] })).status).toBe(400);
		const stand = async () => {
			const { bestand } = await geht(t, 'vorrat.zeigen');
			const { packungen } = await geht(t, 'vorrat.packungen', { vorrat: 'Mehl' });
			return [bestand[0].menge, packungen.reduce((s: number, p: { menge: number }) => s + p.menge, 0)];
		};
		expect(await stand()).toEqual([700, 700]);
		await geht(t, 'liste.einraeumen_zuruecknehmen', { geloescht, buchungen });
		expect(await stand()).toEqual([500, 500]);

		// Ohne Vorratszeile gibt es nichts zu buchen, zurück geht es trotzdem.
		await geht(t, 'liste.aufraeumen');
		await geht(t, 'liste.eintragen', { eingabe: 'Blumen' });
		await geht(t, 'liste.abhaken', { posten: 'Blumen' });
		const ohne = await geht(t, 'liste.einraeumen');
		expect(ohne.buchungen).toEqual([]);
		expect(await geht(t, 'liste.einraeumen_zuruecknehmen', { geloescht: ohne.geloescht, buchungen: [] })).toEqual({ wiederhergestellt: 1 });
	});

	it('Scannen: Gewicht und Datum aus dem Code zählen schon beim ersten Zuordnen', async () => {
		const gs1 = '(01)09520123456788(3103)000195(17)270301';
		const { ergebnis } = await geht(t, 'scan.buchen', { code: '09520123456788', gs1, richtung: 'ein' });
		const z = { produkt_id: ergebnis.produkt.id, je_scan: '1 g', neuer_name: 'Hack', buchen: true, richtung: 'ein', gs1, schluessel: 'einmal-bitte' };
		expect((await geht(t, 'scan.zuordnen', z)).ergebnis.buchung).toMatchObject({ menge: 195, haltbar: { bis: expect.stringMatching(/^2027-03-01/) } });
		// Derselbe Schlüssel noch einmal bucht nicht doppelt.
		expect((await geht(t, 'scan.zuordnen', z)).ergebnis.buchung.jetzt).toBe(195);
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

		// Ein loses Angebot von vorhin gehört nicht zum Auftrag: Es zählt, was jetzt auf der Waage steht.
		const w = { id: 'w1', name: 'Küche' };
		const ab = waage_verbinden(w, () => {});
		await meldung(w, { art: 'angebot', id: '0123456789abcdef', g: 120 });
		await geht(t, 'waage.auftrag', { vorrat: 'Mehl' });
		expect((await befehl(t, 'waage.uebernehmen')).status).toBe(409);
		await meldung(w, { art: 'gewicht', g: 430, stabil: true });
		expect((await geht(t, 'waage.uebernehmen')).nachher).toBe(430);
		// Mit seiner Id geht es, ein anderes nicht.
		const { angebot } = await geht(t, 'waage.zeigen');
		expect((await befehl(t, 'waage.uebernehmen', { vorrat: 'Mehl', angebot_id: 'w1:alt' })).status).toBe(409);
		expect((await geht(t, 'waage.uebernehmen', { vorrat: 'Mehl', angebot_id: angebot.id })).nachher).toBe(120);
		expect((await geht(t, 'waage.zeigen')).angebot).toBeNull();
		ab();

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
			['vorrat.rueckgaengig', { buchung_id: '1' }, /UUID/],
			['rezepte.anlegen', { titel: 'x', schritte: [{ dauer_minuten: 5 }] }, /„text“ fehlt/],
			['liste.wiederherstellen', { zeilen: [{ id: 'kaputt', freitext: 'x' }] }, /keine Zeilen der Einkaufsliste/]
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
