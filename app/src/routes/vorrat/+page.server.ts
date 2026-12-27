import { fail } from '@sveltejs/kit';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, produkt, scanEingang, vorrat } from '#lib/server/db/schema';
import {
	mehrere_nachkaufen,
	packung_aendern,
	packung_loeschen,
	packungen_je_zeile,
	vorrat_eintragen,
	zeile_bearbeiten,
	zeile_loeschen,
	zeilen_wiederherstellen
} from '#lib/server/bestand';
import { als_fail } from '#lib/server/fehler';
import { menge_lesen } from '#lib/eingabe';
import { bekannte_lebensmittel } from '#lib/server/lebensmittel';
import { liste_geaendert } from '#lib/server/live';
import { buchen, nachkaufen, vorrat_geaendert, zuruecknehmen } from '#lib/server/vorrat';
import { eingang_lesen, eingang_zuordnen, je_scan_lesen } from '#lib/server/station';
import { fotos_von } from '#lib/server/produktbild';
import { gtin_anzeigen, ist_hauscode } from '#lib/scan';
import { abschnitte_bilden } from '#lib/orte';
import { lagerorte_lesen } from '#lib/server/lagerorte';
import { zeilen_lesen } from '#lib/server/rueckgaengig';
import { eingang_verwerfen, eingang_zuruecklegen, produkt_lesen, schluessel_lesen } from '#lib/server/scannen';
import { tag_gueltig } from '#lib/termine';
import { ist_uuid } from '#lib/uuid';
import { code_aktionen } from '#lib/server/codes';
import { stationen_an } from '#lib/server/station_geraet';
import { lebensmittel_umbenennen, lebensmittel_zusammenfuehren } from '#lib/server/zusammenfuehren';
import { gekoppelte_waagen, waagen_an } from '#lib/server/waage_geraet';
import {
	angebot_verwerfen,
	auftrag_anlegen,
	auftrag_beenden,
	gewogenes_uebernehmen,
	leergewicht_setzen
} from '#lib/server/waage';

/**
 * Welche Orte zugeklappt sind, merkt sich jedes Gerät selbst (Cookie,
 * gesetzt von der Seite). Hier gelesen, damit die Seite gleich richtig
 * erscheint und nicht erst offen aufblitzt (2026-12-04).
 */
const ZU_COOKIE = 'styr_vorrat_zu';

export const load: PageServerLoad = async ({ cookies }) => {
	const orte = await lagerorte_lesen();
	const bestand = await db
		.select({
			id: vorrat.id,
			lebensmittelId: vorrat.lebensmittelId,
			name: lebensmittel.name,
			kategorie: lebensmittel.kategorie,
			menge: vorrat.menge,
			einheit: vorrat.einheit,
			mindestmenge: vorrat.mindestmenge,
			haltbarBis: vorrat.haltbarBis,
			ort: vorrat.ort,
			notiz: vorrat.notiz
		})
		.from(vorrat)
		.innerJoin(lebensmittel, eq(vorrat.lebensmittelId, lebensmittel.id))
		.orderBy(asc(lebensmittel.name));

	// Was gerade auf der Einkaufsliste steht, damit die Zeile nicht
	// zum zweiten Mal "auf die Liste" anbietet.
	const aufDerListe = await db
		.select({ lebensmittelId: einkaufsposten.lebensmittelId })
		.from(einkaufsposten)
		.where(eq(einkaufsposten.erledigt, false));

	const listenIds = new Set(aufDerListe.map((p) => p.lebensmittelId).filter(Boolean));

	// Codes je Lebensmittel für das Blatt „Vorrat ändern“ (styr-intern #68).
	const codes = await db
		.select({
			id: produkt.id,
			code: produkt.code,
			lebensmittelId: produkt.lebensmittelId,
			bezeichnung: produkt.bezeichnung,
			menge: produkt.menge,
			einheit: produkt.einheit
		})
		.from(produkt)
		.where(
			bestand.length > 0
				? inArray(produkt.lebensmittelId, [...new Set(bestand.map((b) => b.lebensmittelId))])
				: sql`false`
		);

	// Die Packungen je Zeile (styr-intern #84), in Entnahme-Reihenfolge: Das Blatt
	// zeigt sie so, die Zeile nimmt die erste für ihre Angabe.
	const chargen = await packungen_je_zeile(bestand.map((b) => b.id));

	return {
		/** Scanstationen eingeschaltet (STATIONEN): nur dann die Verweise dorthin. */
		stationen: stationen_an(),
		eingang: await eingang_lesen(),
		bekannte: (await bekannte_lebensmittel()).map((l) => l.name),
		codes: await (async () => {
			const fotos = await fotos_von(codes.map((c) => c.id));
			return codes.map((c) => ({ ...c, haus: ist_hauscode(c.code), code: gtin_anzeigen(c.code), foto: fotos.get(c.id) ?? null }));
		})(),
		bestand: bestand.map((b) => ({
			...b,
			haltbarBis: b.haltbarBis ? b.haltbarBis.toISOString() : null,
			chargen: chargen.get(b.id) ?? [],
			stehtAufDerListe: listenIds.has(b.lebensmittelId)
		})),
		/** Lagerorte in ihrer Reihenfolge (Einstellungen › Lagerorte). */
		orte,
		zu: (cookies.get(ZU_COOKIE) ?? '').split(',').filter((o) => abschnitte_bilden(orte).some((x) => x.schluessel === o)),
		// Nur mit einer gekoppelten Küchenwaage gibt es „Mit der Waage wiegen“ (docs/waage.md).
		waagen: await gekoppelte_waagen()
	};
};

const WAAGEN_AUS = { fehler: 'Küchenwaagen sind ausgeschaltet (WAAGEN).' };

export const actions: Actions = {
	hinzufuegen: async ({ request, locals }) => {
		const daten = await request.formData();
		try {
			const { hauscode, abschnitt } = await vorrat_eintragen(
				{
					eingabe: String(daten.get('eingabe') ?? '').trim(),
					ort: String(daten.get('ort') ?? ''),
					mit_hauscode: daten.get('hauscode') === '1',
					schluessel: schluessel_lesen(daten.get('schluessel'))
				},
				locals.benutzer?.id
			);
			return { erfolg: true, hauscode, abschnitt };
		} catch (f) {
			return als_fail(f);
		}
	},

	/** Plus und Minus an der Zeile. Unter null geht es nicht (lib/server/vorrat.ts). */
	aendern: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const schritt = Number(daten.get('schritt') ?? 0);
		if (!ist_uuid(id) || !Number.isFinite(schritt) || schritt === 0) return fail(400);
		const [da] = await db.select({ id: vorrat.id }).from(vorrat).where(eq(vorrat.id, id)).limit(1);
		if (!da) return fail(404);
		await buchen({ vorratId: id, menge: schritt, quelle: 'hand', benutzerId: locals.benutzer?.id });
		vorrat_geaendert();
		return { erfolg: true };
	},

	bearbeiten: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);

		// Geprüft seit 2026-12-06 (styr-intern #21): "2 l" wurde als NaN
		// gespeichert, ein falsches Datum endete mit 500 oder rollte still
		// weiter (31.2. → 3.3.).
		const mindest_roh = String(daten.get('mindestmenge') ?? '').trim();
		const mindest = mindest_roh === '' ? null : menge_lesen(mindest_roh);
		if (mindest_roh !== '' && (mindest === null || !Number.isFinite(mindest))) {
			return fail(400, { fehler: 'Bitte eine Zahl eintragen.' });
		}
		// Seit styr-intern #84 hat das Blatt kein Datumsfeld mehr, die Packungen haben
		// eigene Aktionen. Nur eine Seite von vorher schickt es noch.
		const mit_datum = daten.has('haltbar_bis');
		const haltbar = String(daten.get('haltbar_bis') ?? '');
		// "2026-02-31" gibt es nicht – `new Date()` machte daraus still den 3. März.
		if (haltbar !== '' && !tag_gueltig(haltbar)) {
			return fail(400, { fehler: 'Das ist kein gültiges Datum.' });
		}
		// Die Seite nennt, was jemand geändert hat. Der Rest bleibt, auch was inzwischen jemand anderes geändert hat. Eine Seite von vorher nennt nichts, dann gilt alles, was sie schickt.
		const geaendert = daten.get('geaendert');
		const gilt = (feld: string) => daten.has(feld) && (typeof geaendert !== 'string' || geaendert.split(' ').includes(feld));

		try {
			await zeile_bearbeiten(
				id,
				{
					mindestmenge: gilt('mindestmenge') ? mindest : undefined,
					ort: gilt('ort') ? String(daten.get('ort')) : undefined,
					kategorie: gilt('kategorie') ? String(daten.get('kategorie')) : '',
					haltbarBis: !mit_datum ? undefined : haltbar === '' ? null : new Date(haltbar)
				},
				locals.benutzer?.id
			);
		} catch (f) {
			return als_fail(f);
		}
		return { erfolg: true };
	},

	/**
	 * Eine Packung im Blatt ändern (styr-intern #84): Datum, Art, „nur der Monat“ und
	 * Menge. Die Menge geht über `buchen()` auf genau diese Charge, also
	 * mit Journal; das Datum ist keine Mengenänderung und steht nur an der
	 * Charge.
	 */
	charge_sichern: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const vorratId = String(daten.get('vorrat') ?? '');
		if (!ist_uuid(id) || !ist_uuid(vorratId)) return fail(400);
		const datum_roh = String(daten.get('datum') ?? '');
		if (datum_roh !== '' && !tag_gueltig(datum_roh)) return fail(400, { fehler: 'Das ist kein gültiges Datum.' });
		const art_roh = String(daten.get('art') ?? '');
		const art = art_roh === 'mhd' || art_roh === 'verbrauch' ? art_roh : null;
		const menge_roh = String(daten.get('menge') ?? '').trim();
		const menge = menge_roh === '' ? null : menge_lesen(menge_roh);
		if (menge_roh !== '' && (menge === null || !Number.isFinite(menge) || menge < 0)) {
			return fail(400, { fehler: 'Bitte eine Zahl eintragen.' });
		}
		const vorher = Number(daten.get('menge_vorher') ?? NaN);

		try {
			await packung_aendern(
				vorratId,
				id,
				{
					menge: menge ?? undefined,
					menge_vorher: Number.isFinite(vorher) ? vorher : undefined,
					haltbarBis: datum_roh === '' ? null : new Date(datum_roh),
					datumArt: art,
					nurMonat: daten.get('nur_monat') === '1'
				},
				locals.benutzer?.id
			);
		} catch (f) {
			return als_fail(f);
		}
		return { erfolg: true };
	},

	/** Eine Packung löschen (styr-intern #84): eine Entnahme genau dieser Charge, mit Rückgängig über das Journal. */
	charge_loeschen: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const vorratId = String(daten.get('vorrat') ?? '');
		if (!ist_uuid(id) || !ist_uuid(vorratId)) return fail(400);
		try {
			return { erfolg: true, buchung: await packung_loeschen(vorratId, id, locals.benutzer?.id) };
		} catch (f) {
			return als_fail(f);
		}
	},

	/* --- Küchenwaage (2026-12-18, lib/server/waage.ts) --------------- */

	/** „Mit der Waage wiegen“: Die Waage zeigt die Zeile und schickt ihr Gewicht. */
	waage_auftrag: async ({ request, locals }) => {
		if (!waagen_an()) return fail(404, WAAGEN_AUS);
		const id = String((await request.formData()).get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);
		try {
			return { auftrag: await auftrag_anlegen(id, locals.benutzer?.id ?? null) };
		} catch (f) {
			return als_fail(f);
		}
	},

	waage_leergewicht: async ({ request }) => {
		if (!waagen_an()) return fail(404, WAAGEN_AUS);
		const d = await request.formData();
		const g = menge_lesen(String(d.get('g') ?? '').trim() || '0');
		if (g === null || !leergewicht_setzen(String(d.get('auftrag') ?? ''), g)) return fail(400);
		return { erfolg: true };
	},

	waage_abbrechen: async ({ request }) => {
		if (!waagen_an()) return fail(404, WAAGEN_AUS);
		const auftrag = String((await request.formData()).get('auftrag') ?? '');
		if (!auftrag) return fail(400);
		auftrag_beenden(auftrag);
		return { erfolg: true };
	},

	/**
	 * „Übernehmen“: Das gewogene Gewicht ohne Leergewicht wird der neue
	 * Bestand; gebucht wird der Unterschied. Mit Auftrag bucht derselbe
	 * Auftrag nur einmal, auch wenn der Knopf an der Waage schneller war.
	 */
	waage_uebernehmen: async ({ request, locals }) => {
		if (!waagen_an()) return fail(404, WAAGEN_AUS);
		const d = await request.formData();
		const vorratId = String(d.get('id') ?? '');
		const g = Number(d.get('g'));
		const leer = menge_lesen(String(d.get('leer') ?? '').trim() || '0');
		const auftrag = String(d.get('auftrag') ?? '');
		const angebot = String(d.get('angebot') ?? '');
		if (!ist_uuid(vorratId) || !Number.isFinite(g) || leer === null) return fail(400);
		try {
			return {
				erfolg: true,
				...(await gewogenes_uebernehmen({
					vorratId,
					brutto_g: g,
					leergewicht_g: leer,
					benutzerId: locals.benutzer?.id ?? null,
					auftrag,
					angebot
				}))
			};
		} catch (f) {
			return als_fail(f);
		}
	},

	waage_angebot_verwerfen: async ({ request }) => {
		if (!waagen_an()) return fail(404, WAAGEN_AUS);
		angebot_verwerfen(String((await request.formData()).get('angebot') ?? ''));
		return { erfolg: true };
	},

	/** „Rückgängig“ nach `charge_loeschen`: legt die Charge mit ihrer Id wieder an. */
	charge_zurueck: async ({ request }) => {
		const daten = await request.formData();
		const buchung = String(daten.get('buchung') ?? '');
		if (!ist_uuid(buchung)) return fail(400);
		const r = await zuruecknehmen(buchung);
		if (r.art === 'fehlt') return fail(404);
		vorrat_geaendert();
		return { erfolg: true };
	},

	entfernen: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);
		return { erfolg: true, geloescht: await zeile_loeschen(id) };
	},

	/** "Rückgängig" nach dem Entfernen (lib/server/rueckgaengig.ts). */
	wiederherstellen: async ({ request }) => {
		const daten = await request.formData();
		let roh: unknown;
		try {
			roh = JSON.parse(String(daten.get('zeilen') ?? ''));
		} catch {
			return fail(400);
		}
		return (await zeilen_wiederherstellen(roh)) === 0 ? fail(400) : { erfolg: true };
	},

	/**
	 * Der eigentliche Gewinn der gemeinsamen Tabelle `lebensmittel`:
	 * Was zur Neige geht, wandert mit einem Griff auf die Einkaufsliste.
	 */
	auf_die_liste: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);
		// Die Regel steht seit 2026-12-06 in lib/server/vorrat.ts – die
		// Station nutzt sie beim Unterschreiten der Mindestmenge ebenso.
		const r = await nachkaufen(id, locals.benutzer?.id);
		if (!r) return fail(404);
		if (r.postenId) liste_geaendert();
		return { erfolg: true };
	},

	/**
	 * Alle aus „Braucht Nachschub“ auf einmal (2026-12-13). Die Seite
	 * schickt, was sie zeigt, damit der Knopf hält, was er verspricht.
	 * Was inzwischen gelöscht ist oder auf der Liste steht, überspringt
	 * `nachkaufen()`.
	 */
	alle_auf_die_liste: async ({ request, locals }) => {
		const ids = (await request.formData()).getAll('id').map(String).filter(ist_uuid);
		if (ids.length === 0) return fail(400);
		return { erfolg: true, eingetragen: await mehrere_nachkaufen(ids, locals.benutzer?.id) };
	},

	/* --- Eingang der Scanstation (styr-intern #71) --------------------------- */

	/** Die Angaben zum Zuordnen eines Codes aus dem Eingang (Blatt). */
	eingang_oeffnen: async ({ request }) => {
		const id = String((await request.formData()).get('produkt') ?? '');
		if (!ist_uuid(id)) return fail(400);
		try {
			// Was an der Station ohne Netz oder über der Drossel nicht gefragt wurde, jetzt.
			return { produkt: await produkt_lesen(id, true) };
		} catch (f) {
			return als_fail(f);
		}
	},

	/** Zuordnen und nachbuchen, was beim Einräumen gescannt wurde. */
	eingang_zuordnen: async ({ request, locals }) => {
		const d = await request.formData();
		const produktId = String(d.get('produkt') ?? '');
		const lebensmittelId = String(d.get('lebensmittel') ?? '');
		if (!ist_uuid(produktId) || (lebensmittelId && !ist_uuid(lebensmittelId))) return fail(400);
		try {
			const gebucht = await eingang_zuordnen(
				{
					produktId,
					lebensmittelId: lebensmittelId || null,
					neuerName: String(d.get('name') ?? ''),
					...je_scan_lesen(d.get('je_scan')),
					ort: String(d.get('ort') ?? '') || null
				},
				locals.benutzer?.id ?? null
			);
			return { erfolg: true, gebucht };
		} catch (f) {
			return als_fail(f);
		}
	},

	/** „Verwerfen“: Die Scans dieses Codes gehen weg, mit Rückgängig. */
	eingang_verwerfen: async ({ request }) => {
		const id = String((await request.formData()).get('produkt') ?? '');
		if (!ist_uuid(id)) return fail(400);
		return { erfolg: true, geloescht: await eingang_verwerfen(id) };
	},

	eingang_wiederherstellen: async ({ request }) => {
		const n = await eingang_zuruecklegen(zeilen_lesen(scanEingang, await request.formData()));
		return n === 0 ? fail(400) : { erfolg: true };
	},

	/* --- Lebensmittel umbenennen und zusammenführen (2026-12-06) ------ */

	/** Neuer Name, überall. Gibt es ihn schon, kommt `gibt_es` zurück und die Seite fragt nach. */
	umbenennen: async ({ request }) => {
		const d = await request.formData();
		const id = String(d.get('lebensmittel') ?? '');
		if (!ist_uuid(id)) return fail(400);
		try {
			return { ergebnis: await lebensmittel_umbenennen(id, String(d.get('name') ?? '')) };
		} catch (f) {
			return als_fail(f);
		}
	},

	/** Nach der Rückfrage: alles von `quelle` an `ziel`, `quelle` geht weg. */
	zusammenfuehren: async ({ request, locals }) => {
		const d = await request.formData();
		const quelle = String(d.get('quelle') ?? '');
		const ziel = String(d.get('ziel') ?? '');
		if (!ist_uuid(quelle) || !ist_uuid(ziel)) return fail(400);
		try {
			return { ergebnis: await lebensmittel_zusammenfuehren(quelle, ziel, locals.benutzer?.id ?? null) };
		} catch (f) {
			return als_fail(f);
		}
	},

	/* --- Codes eines Lebensmittels (styr-intern #68) ------------------------- */

	/** Menge je Scan, Einheit, Ort oder Lebensmittel eines Codes ändern. Alte Buchungen bleiben. */
	...code_aktionen
};
