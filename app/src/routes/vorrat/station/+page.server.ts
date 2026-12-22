/**
 * Die Scanstation im HWR (2026-12-06, styr-intern #65). Die Seite schickt jeden
 * Scan als Aktion `scan`; was dann passiert, steht in lib/server/station.ts.
 *
 * Die Kamera auf der Vorratsseite (styr-intern #76) nutzt dieselben Aktionen
 * mit dem Feld `geraet=kamera` – kein zweiter Weg im Server.
 */
import { fail, redirect } from '@sveltejs/kit';
import { count } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { scanEingang } from '#lib/server/db/schema';
import { als_fail } from '#lib/server/fehler';
import { zuletzt_gebucht } from '#lib/server/vorrat';
import { je_scan_lesen, station_vorgabe } from '#lib/server/station';
import {
	falsches_produkt,
	geraet_lesen,
	scan_anzahl_setzen,
	scan_zuruecknehmen,
	scannen,
	schluessel_lesen,
	spaeter_zuordnen,
	zuordnen_und_buchen,
	type Scanner
} from '#lib/server/scannen';
import { lagerorte_lesen } from '#lib/server/lagerorte';
import { off_an } from '#lib/server/open_food_facts';
import { fotos_von } from '#lib/server/produktbild';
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

const scanner_von = (locals: App.Locals, geraet: FormDataEntryValue | null): Scanner => ({
	benutzerId: locals.benutzer?.id ?? null,
	geraet: geraet_lesen(geraet),
	station: station_von(locals)
});

const angaben_lesen = (d: FormData, schluessel: string) => ({
	schluessel,
	zeit: String(d.get('zeit') ?? ''),
	richtung: d.get('richtung'),
	faktor: d.get('faktor'),
	nachgesendet: d.get('nachgesendet') === 'ja',
	gs1: String(d.get('gs1') ?? '')
});

/** Führt etwas aus; ein Fachfehler wird zur Meldung an der Station. */
async function tun<T>(f: () => Promise<T>) {
	try {
		return await f();
	} catch (e) {
		return als_fail(e);
	}
}

export const actions: Actions = {
	/** Ein Scan. Felder: code (14 Stellen oder Hauscode), schluessel, zeit (ISO), richtung, faktor, nachgesendet, geraet. */
	scan: async ({ request, locals }) => {
		const d = await request.formData();
		const schluessel = schluessel_lesen(d.get('schluessel'));
		if (!schluessel) return fail(400, { fehler: 'Das ist kein Produktcode.' });
		return tun(async () => ({
			ergebnis: await scannen(String(d.get('code') ?? ''), angaben_lesen(d, schluessel), scanner_von(locals, d.get('geraet')))
		}));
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
		const schluessel = schluessel_lesen(d.get('schluessel'));
		return tun(async () => ({
			ergebnis: await zuordnen_und_buchen(
				{
					produktId,
					lebensmittelId: lebensmittelId || null,
					neuerName: String(d.get('neuer_name') ?? ''),
					...(d.has('je_scan')
						? je_scan_lesen(d.get('je_scan'))
						: { menge: Number(String(d.get('menge') ?? '').replace(',', '.')), einheit: String(d.get('einheit') ?? '') }),
					ort: String(d.get('ort') ?? '') || null
				},
				schluessel ? angaben_lesen(d, schluessel) : null,
				scanner_von(locals, d.get('geraet'))
			)
		}));
	},

	/** „Später zuordnen“: Der Scan wartet im Eingang des Vorrats. */
	spaeter: async ({ request, locals }) => {
		const d = await request.formData();
		const produktId = String(d.get('produkt') ?? '');
		if (!ist_uuid(produktId)) return fail(400);
		await spaeter_zuordnen(
			produktId,
			{ ...angaben_lesen(d, ''), schluessel: schluessel_lesen(d.get('schluessel')) },
			scanner_von(locals, d.get('geraet'))
		);
		return { erfolg: true };
	},

	/** Stepper: Die letzte Buchung zählt `anzahl` Scans. */
	anzahl: async ({ request }) => {
		const d = await request.formData();
		const id = String(d.get('buchung') ?? '');
		const anzahl = Number(d.get('anzahl'));
		if (!ist_uuid(id) || !Number.isInteger(anzahl)) return fail(400);
		return tun(async () => ({ buchung: await scan_anzahl_setzen(id, anzahl) }));
	},

	/** Rückgängig: diese Buchung, ohne `buchung` die letzte der Station (Befehlskarte). */
	rueckgaengig: async ({ request, locals }) => {
		const id = String((await request.formData()).get('buchung') ?? '');
		if (id && !ist_uuid(id)) return fail(400);
		return tun(async () => ({ buchung: await scan_zuruecknehmen(id || null, station_von(locals)?.name) }));
	},

	/**
	 * „Falsches Produkt?“ (styr-intern #68): nimmt die Buchung zurück und öffnet
	 * das Zuordnen für diesen Code neu.
	 */
	falsch: async ({ request }) => {
		const id = String((await request.formData()).get('buchung') ?? '');
		if (!ist_uuid(id)) return fail(400);
		return tun(() => falsches_produkt(id));
	}
};
