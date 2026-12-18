/**
 * Die Scanstation im HWR (2026-12-06, styr-intern #65). Die Seite schickt jeden
 * Scan als Aktion `scan`; was dann passiert, steht in lib/server/station.ts.
 *
 * Die Kamera auf der Vorratsseite (styr-intern #76) nutzt dieselben Aktionen
 * mit dem Feld `geraet=kamera` – kein zweiter Weg im Server.
 */
import { fail, redirect } from '@sveltejs/kit';
import { count, eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { produkt, scanEingang, vorratBuchung } from '#lib/server/db/schema';
import { anzahl_aendern, zuletzt_gebucht } from '#lib/server/vorrat';
import {
	buchung_anzeigen,
	in_den_eingang,
	produkt_anzeigen,
	produkt_zuordnen,
	scan_verarbeiten,
	station_rueckgaengig,
	station_vorgabe,
	ZuordnungsFehler,
	je_scan_lesen,
	type Geraet,
	type Richtung
} from '#lib/server/station';
import { lagerorte_lesen } from '#lib/server/lagerorte';
import { off_an, produkt_nachschlagen } from '#lib/server/open_food_facts';
import { fotos_von } from '#lib/server/produktbild';
import { vorrat_geaendert } from '#lib/server/vorrat';
import { charge_lesen, gs1_lesen, gtin14, menge_aus_code, type ChargeAusCode, type MengeAusCode } from '#lib/gs1';
import { ist_hauscode } from '#lib/scan';
import { ist_uuid } from '#lib/uuid';
import { stationen_an } from '#lib/server/station_geraet';

/** Name und Ort der gekoppelten Station (styr-intern #74); bei einer Person die Vorgabe. */
const station_von = (locals: App.Locals) => (locals.station ? { name: locals.station.name, ort: locals.station.ort } : undefined);

export const load: PageServerLoad = async ({ locals }) => {
	// Ohne STATIONEN=an gibt es die Seite nicht; die Aktionen unten
	// bleiben, die Kamera im Vorrat bucht über sie.
	if (!stationen_an()) redirect(303, '/vorrat');
	const [zuletzt, [eingang]] = await Promise.all([
		zuletzt_gebucht(8),
		db.select({ n: count() }).from(scanEingang)
	]);
	return {
		station: station_von(locals) ?? (await station_vorgabe()),
		/** Lagerorte für „Neues Produkt“ (Einstellungen › Lagerorte). */
		orte: await lagerorte_lesen(),
		/** Gekoppeltes Gerät ohne Person: keine Wege zurück in die App. */
		gekoppelt: !!locals.station,
		zuletzt: await (async () => {
			const fotos = await fotos_von(zuletzt.map((z) => z.produktId));
			return zuletzt.map((z) => ({
				...z,
				zeitpunkt: z.zeitpunkt.toISOString(),
				foto: z.produktId ? (fotos.get(z.produktId) ?? null) : null
			}));
		})(),
		eingang: eingang?.n ?? 0,
		/** Ob ein unbekannter Code bei Open Food Facts nachgeschlagen wurde. */
		open_food_facts: off_an()
	};
};

const richtung_lesen = (w: FormDataEntryValue | null): Richtung =>
	w === 'ein' || w === 'aus' ? w : 'auto';

const geraet_lesen = (w: FormDataEntryValue | null): Geraet => (w === 'kamera' ? 'kamera' : 'station');

const faktor_lesen = (w: FormDataEntryValue | null) => {
	const n = Number(w ?? 1);
	return Number.isInteger(n) && n >= 1 && n <= 99 ? n : 1;
};

/**
 * Datum, Los und Seriennummer (styr-intern #81), Gewicht und Stückzahl (styr-intern #83): Das
 * Gerät schickt den gelesenen GS1-Text mit (`gs1`), der Server liest ihn
 * selbst. Gehört er nicht zu dieser GTIN, zählt er nicht.
 */
function aus_dem_code(w: FormDataEntryValue | null, gtin: string): { charge: ChargeAusCode | null; mengeAusCode: MengeAusCode | null } {
	if (typeof w !== 'string' || w === '' || w.length > 500) return { charge: null, mengeAusCode: null };
	const g = gs1_lesen(w);
	if (g?.art !== 'gs1' || g.gs1.gtin !== gtin) return { charge: null, mengeAusCode: null };
	return { charge: charge_lesen(g.gs1.felder), mengeAusCode: menge_aus_code(g.gs1.felder) };
}

/** Ein Schlüssel vom Gerät: UUID, höchstens 64 Zeichen. */
const schluessel_lesen = (w: FormDataEntryValue | null) => {
	const s = String(w ?? '');
	return /^[\w-]{8,64}$/.test(s) ? s : null;
};

export const actions: Actions = {
	/** Ein Scan. Felder: code (14 Stellen oder Hauscode), schluessel, zeit (ISO), richtung, faktor, nachgesendet, geraet. */
	scan: async ({ request, locals }) => {
		const d = await request.formData();
		// Hauscodes (`STRH0001`) sind keine GTIN, aber ein Produktcode wie jeder andere.
		const roh = String(d.get('code') ?? '').trim();
		const gtin = ist_hauscode(roh.toUpperCase()) ? roh.toUpperCase() : gtin14(roh);
		const schluessel = schluessel_lesen(d.get('schluessel'));
		if (!gtin || !schluessel) return fail(400, { fehler: 'Das ist kein Produktcode.' });
		const zeit = d.get('zeit') ? new Date(String(d.get('zeit'))) : undefined;

		let ergebnis = await scan_verarbeiten({
			gtin,
			schluessel,
			zeit,
			richtung: richtung_lesen(d.get('richtung')),
			faktor: faktor_lesen(d.get('faktor')),
			nachgesendet: d.get('nachgesendet') === 'ja',
			benutzerId: locals.benutzer?.id ?? null,
			geraet: geraet_lesen(d.get('geraet')),
			station: station_von(locals),
			...aus_dem_code(d.get('gs1'), gtin)
		});

		// Unbekannt: einmal bei Open Food Facts fragen, mit kurzer Zeitgrenze.
		if (ergebnis.art === 'unbekannt') {
			const [p] = await db.select().from(produkt).where(eq(produkt.id, ergebnis.produkt.id));
			if (p) ergebnis = { art: 'unbekannt', produkt: await produkt_anzeigen(await produkt_nachschlagen(p), db, aus_dem_code(d.get('gs1'), gtin).mengeAusCode) };
		}
		return { ergebnis };
	},

	/**
	 * Zuordnen an der Station (Bild 4 im Konzept) und den wartenden Scan
	 * buchen, in der Richtung, die beim Scan galt. Das Blatt der Kamera
	 * schickt Menge und Einheit zusammen als `je_scan` („1 Dose“).
	 */
	zuordnen: async ({ request, locals }) => {
		const d = await request.formData();
		const produktId = String(d.get('produkt') ?? '');
		const lebensmittelId = String(d.get('lebensmittel') ?? '');
		if (!ist_uuid(produktId) || (lebensmittelId && !ist_uuid(lebensmittelId))) return fail(400);
		let p;
		try {
			p = await produkt_zuordnen({
				produktId,
				lebensmittelId: lebensmittelId || null,
				neuerName: String(d.get('neuer_name') ?? ''),
				...(d.has('je_scan')
					? je_scan_lesen(d.get('je_scan'))
					: { menge: Number(String(d.get('menge') ?? '').replace(',', '.')), einheit: String(d.get('einheit') ?? '') }),
				ort: String(d.get('ort') ?? '') || null
			});
		} catch (f) {
			if (f instanceof ZuordnungsFehler) return fail(400, { fehler: f.message });
			throw f;
		}
		const schluessel = schluessel_lesen(d.get('schluessel'));
		if (!schluessel) return { ergebnis: null };
		const ergebnis = await scan_verarbeiten({
			gtin: p.code,
			schluessel,
			zeit: d.get('zeit') ? new Date(String(d.get('zeit'))) : undefined,
			richtung: richtung_lesen(d.get('richtung')),
			faktor: faktor_lesen(d.get('faktor')),
			benutzerId: locals.benutzer?.id ?? null,
			geraet: geraet_lesen(d.get('geraet')),
			station: station_von(locals),
			...aus_dem_code(d.get('gs1'), p.code)
		});
		return { ergebnis };
	},

	/** „Später zuordnen“: Der Scan wartet im Eingang des Vorrats. */
	spaeter: async ({ request, locals }) => {
		const d = await request.formData();
		const produktId = String(d.get('produkt') ?? '');
		if (!ist_uuid(produktId)) return fail(400);
		const zeit = d.get('zeit') ? new Date(String(d.get('zeit'))) : new Date();
		await in_den_eingang(
			produktId,
			richtung_lesen(d.get('richtung')),
			faktor_lesen(d.get('faktor')),
			schluessel_lesen(d.get('schluessel')),
			Number.isFinite(zeit.getTime()) ? zeit : new Date(),
			geraet_lesen(d.get('geraet')),
			station_von(locals)?.name
		);
		return { erfolg: true };
	},

	/** Stepper: Die letzte Buchung zählt `anzahl` Scans. */
	anzahl: async ({ request }) => {
		const d = await request.formData();
		const id = String(d.get('buchung') ?? '');
		const anzahl = Number(d.get('anzahl'));
		if (!ist_uuid(id) || !Number.isInteger(anzahl)) return fail(400);
		const r = await anzahl_aendern(id, anzahl);
		if (!r) return fail(409, { fehler: 'Diese Buchung lässt sich nicht mehr ändern.' });
		vorrat_geaendert();
		return { buchung: await buchung_anzeigen(r.buchung) };
	},

	/** Rückgängig: diese Buchung, ohne `buchung` die letzte der Station (Befehlskarte). */
	rueckgaengig: async ({ request, locals }) => {
		const d = await request.formData();
		const id = String(d.get('buchung') ?? '');
		if (id && !ist_uuid(id)) return fail(400);
		const b = await station_rueckgaengig(id || null, station_von(locals)?.name);
		if (!b) return fail(409, { fehler: 'Da ist nichts mehr zurückzunehmen.' });
		return { buchung: b };
	},

	/**
	 * „Falsches Produkt?“ (styr-intern #68): nimmt die Buchung zurück und öffnet
	 * das Zuordnen für diesen Code neu.
	 */
	falsch: async ({ request }) => {
		const d = await request.formData();
		const id = String(d.get('buchung') ?? '');
		if (!ist_uuid(id)) return fail(400);
		const [b] = await db.select().from(vorratBuchung).where(eq(vorratBuchung.id, id));
		if (!b?.produktId) return fail(404);
		await station_rueckgaengig(id);
		const [p] = await db.select().from(produkt).where(eq(produkt.id, b.produktId));
		if (!p) return fail(404);
		return {
			produkt: await produkt_anzeigen(p),
			richtung: b.menge >= 0 ? 'ein' : 'aus',
			faktor: b.anzahl ?? 1
		};
	}
};
