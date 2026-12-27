import { fail } from '@sveltejs/kit';
import { asc, desc, eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel } from '#lib/server/db/schema';
import { kategorien } from '#lib/kategorien';
import { ist_laden, laden_von } from '#lib/laeden';
import { zeilen_lesen, zeilen_zuruecklegen } from '#lib/server/rueckgaengig';
import { als_fail } from '#lib/server/fehler';
import { liste_geaendert } from '#lib/server/live';
import { bekannte_lebensmittel, kategorie_setzen, laeden_setzen } from '#lib/server/lebensmittel';
import { liste_aufraeumen, posten_aendern, posten_eintragen, posten_loeschen, posten_umschalten } from '#lib/server/liste';
import { bald_dran, vorschlag_pausieren } from '#lib/server/rhythmus';
import { schluessel_lesen } from '#lib/server/scannen';
import { erledigt_merken, schon_da } from '#lib/server/schon_da';
import { ist_uuid } from '#lib/uuid';
import {
	buchungen_pruefen,
	einraeumen_planen,
	einraeumen_und_melden,
	einraeumen_zuruecknehmen
} from '#lib/server/einraeumen';

/**
 * Welcher Laden zuletzt gewählt war, merkt sich jedes Gerät selbst
 * (2026-12-06, wie die zugeklappten Orte im Vorrat). Die Adresse
 * (`/liste?laden=aldi` aus der Erinnerung am Laden) geht vor.
 */
const LADEN_COOKIE = 'styr_laden';

/** Eine Id aus dem Formular, oder leer: Eine krumme endete in der Datenbank mit einem Fehler 500. */
const id_aus = (wert: unknown) => (typeof wert === 'string' && ist_uuid(wert) ? wert : '');
/** Die Posten, die jemand vor sich im Wagen hatte. Eine Seite von vorher schickt sie nicht. */
const gesehen_aus = (daten: FormData) => (daten.has('gesehen') ? String(daten.get('gesehen')).split(',').filter(ist_uuid) : undefined);

export const load: PageServerLoad = async ({ cookies }) => {
	const posten = await db
		.select({
			id: einkaufsposten.id,
			menge: einkaufsposten.menge,
			einheit: einkaufsposten.einheit,
			notiz: einkaufsposten.notiz,
			erledigt: einkaufsposten.erledigt,
			freitext: einkaufsposten.freitext,
			lebensmittelId: einkaufsposten.lebensmittelId,
			name: lebensmittel.name,
			kategorie: lebensmittel.kategorie,
			laden: lebensmittel.laden
		})
		.from(einkaufsposten)
		.leftJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
		.orderBy(asc(einkaufsposten.erledigt), desc(einkaufsposten.hinzugefuegtAm));

	// Vorschlaege fuer den leeren Zustand: was Styr schon kennt und
	// gerade nicht auf der Liste steht. writing.md zu leeren Seiten:
	// "guide people on actions they can take, and give them a button
	// or link to do so if possible" – ein Tipp ist schneller als tippen.
	const drauf = new Set(posten.map((p) => p.name).filter(Boolean));
	// Eine Abfrage fuer zwei Zwecke: die jungsten sechs als Chips auf
	// der leeren Seite, alle als Vorschlaege beim Tippen. Nur Name und
	// Einheit, das bleibt auch bei einigen hundert Eintraegen ein paar
	// Kilobyte.
	const bekannt = await bekannte_lebensmittel();

	const vorschlaege = bekannt.filter((l) => !drauf.has(l.name)).slice(0, 6);

	return {
		posten: posten.map((p) => ({
			...p,
			bezeichnung: p.name ?? p.freitext ?? 'Ohne Namen',
			kategorie: p.kategorie ?? 'sonstiges'
		})),
		vorschlaege,
		// Alphabetisch, damit bei gleich guten Treffern eine Reihenfolge
		// herauskommt, die sich nicht von Einkauf zu Einkauf umsortiert.
		bekannte: [...bekannt].sort((a, b) => a.name.localeCompare(b.name, 'de')),
		// Beim allerersten Mal kennt Styr noch gar nichts. Dann sind das
		// hier die Startvorschlaege, damit die leere Seite trotzdem
		// etwas anzubieten hat.
		ist_neu: bekannt.length === 0,
		// Was im festen Takt gekauft wird und bald wieder dran ist
		// (lib/server/rhythmus.ts). Ohne Kaufgeschichte leer.
		dran: await bald_dran(),
		// Wie viel vom Abgehakten "Einräumen" auf den Vorrat buchen würde.
		// Bei null bleibt "Aufräumen" ein Griff ohne Rückfrage.
		einraeumbar: posten.some((p) => p.erledigt) ? (await einraeumen_planen()).posten.length : 0,
		laden_gemerkt: laden_von(cookies?.get(LADEN_COOKIE))?.schluessel ?? null
	};
};

export const actions: Actions = {
	hinzufuegen: async ({ request, locals }) => {
		const daten = await request.formData();
		const eingabe = String(daten.get('eingabe') ?? '').trim();
		if (!eingabe) return fail(400, { fehler: 'Bitte etwas eintragen.' });
		if (eingabe.length > 200) return fail(400, { fehler: 'Das ist zu lang.' });

		// Kennt Styr das Lebensmittel schon, haengt der Posten daran –
		// nur so weiss der Vorrat spaeter, dass es dasselbe Ding ist.
		// Derselbe Weg wie fuer Siri (lib/server/liste.ts).
		let r;
		try {
			r = await posten_eintragen(eingabe, locals.benutzer?.id, { id: schluessel_lesen(daten.get('schluessel')) });
		} catch (f) {
			return als_fail(f);
		}
		if (!r) return fail(400, { fehler: 'Bitte etwas eintragen.' });

		liste_geaendert();
		// „Milch von ALDI“: Die Seite sagt, dass Styr sich das gemerkt hat.
		return { erfolg: true, laden_gemerkt: r.laden ? { name: r.name, laden: r.laden } : null };
	},

	umschalten: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = id_aus(daten.get('id'));
		if (!id) return fail(400);
		const schluessel = schluessel_lesen(daten.get('schluessel'));
		if (schon_da(schluessel)) return { erfolg: true };

		// Seit 2026-12-05 schickt die Seite den gewünschten Zustand mit
		// (`ziel`), weil sie den Haken sofort zeigt und erst nach einer
		// kurzen Pause sendet. Ohne `ziel` (kein JavaScript) wird umgeschaltet.
		const ziel_roh = daten.get('ziel');
		const ziel = ziel_roh === 'ja' ? true : ziel_roh === 'nein' ? false : undefined;
		const r = await posten_umschalten(id, locals.benutzer?.id, ziel);
		if (!r) return fail(404);
		erledigt_merken(schluessel);
		return { erfolg: true };
	},

	/** „Diesmal nicht“ an einem Vorschlag von „Bald wieder dran“. */
	pausieren: async ({ request }) => {
		const id = id_aus((await request.formData()).get('lebensmittel'));
		if (!id) return fail(400);
		await vorschlag_pausieren(id);
		return { erfolg: true };
	},

	/**
	 * Löscht sofort und gibt die Zeile zurück, damit "Rückgängig" sie
	 * wieder anlegen kann (lib/server/rueckgaengig.ts).
	 */
	entfernen: async ({ request }) => {
		const daten = await request.formData();
		const id = id_aus(daten.get('id'));
		if (!id) return fail(400);
		return { erfolg: true, geloescht: await posten_loeschen(id) };
	},

	wiederherstellen: async ({ request }) => {
		const n = await zeilen_zuruecklegen(einkaufsposten, await request.formData());
		if (n === 0) return fail(400);
		liste_geaendert();
		return { erfolg: true };
	},

	/** Menge und Einheit aus einem Feld: "500 g", "2", leer (Kontextmenü). */
	menge: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = id_aus(daten.get('id'));
		const eingabe = String(daten.get('menge') ?? '');
		if (!id) return fail(400);
		if (eingabe.length > 40) return fail(400, { fehler: 'Das ist zu lang.' });
		try {
			await posten_aendern(id, { menge_text: eingabe }, locals.benutzer?.id);
		} catch (f) {
			return als_fail(f);
		}
		return { erfolg: true };
	},

	/**
	 * Hängt das Lebensmittel in eine andere Kategorie (Kontextmenü). Das
	 * gilt für das Lebensmittel, nicht nur für diese Zeile – beim
	 * nächsten Mal steht es gleich richtig.
	 */
	kategorie: async ({ request }) => {
		const daten = await request.formData();
		const id = id_aus(daten.get('id'));
		const kategorie = String(daten.get('kategorie') ?? '');
		if (!id || !kategorien.some((k) => k.schluessel === kategorie)) return fail(400);
		const [posten] = await db
			.select({ lebensmittelId: einkaufsposten.lebensmittelId })
			.from(einkaufsposten)
			.where(eq(einkaufsposten.id, id))
			.limit(1);
		if (!posten?.lebensmittelId) return fail(404);
		await kategorie_setzen(posten.lebensmittelId, kategorie);
		return { erfolg: true };
	},

	/**
	 * Gibt es das nur bei EDEKA oder nur bei ALDI (Kontextmenü)? Wie die
	 * Kategorie gilt das für das Lebensmittel. Leer heißt: überall.
	 */
	laden: async ({ request }) => {
		const daten = await request.formData();
		const id = id_aus(daten.get('id'));
		const wert = String(daten.get('laden') ?? '');
		if (!id || (wert !== '' && !ist_laden(wert))) return fail(400);
		const [posten] = await db
			.select({ lebensmittelId: einkaufsposten.lebensmittelId })
			.from(einkaufsposten)
			.where(eq(einkaufsposten.id, id))
			.limit(1);
		if (!posten?.lebensmittelId) return fail(404);
		await laeden_setzen({ [posten.lebensmittelId]: wert });
		return { erfolg: true };
	},

	/**
	 * „Läden zuordnen“ (2026-12-06): mehrere Lebensmittel auf einmal.
	 * Feld `zuordnung` als JSON `{"<lebensmittelId>": "aldi" | ""}`,
	 * leer heißt überall.
	 */
	laeden: async ({ request }) => {
		let zuordnung: Record<string, unknown>;
		try {
			zuordnung = JSON.parse(String((await request.formData()).get('zuordnung') ?? '{}'));
		} catch {
			return fail(400);
		}
		try {
			return { erfolg: true, geaendert: await laeden_setzen(zuordnung ?? {}) };
		} catch (f) {
			return als_fail(f);
		}
	},

	/**
	 * Bucht das Abgehakte auf den Vorrat und räumt dann weg
	 * (lib/server/einraeumen.ts). Was der Vorrat nicht führt, geht nur weg.
	 */
	einraeumen: async ({ request, locals }) => {
		return { erfolg: true, ...(await einraeumen_und_melden(locals.benutzer?.id, gesehen_aus(await request.formData()))) };
	},

	/** "Rückgängig" nach dem Einräumen: Vorrat zurück, Posten wieder in den Wagen. */
	einraeumen_zurueck: async ({ request }) => {
		const daten = await request.formData();
		try {
			const buchungen = buchungen_pruefen(JSON.parse(String(daten.get('buchungen') || '[]')));
			const n = await einraeumen_zuruecknehmen(buchungen, zeilen_lesen(einkaufsposten, daten));
			return n === 0 ? fail(400) : { erfolg: true };
		} catch (f) {
			return f instanceof SyntaxError ? fail(400) : als_fail(f);
		}
	},

	/** Raeumt alles Abgehakte weg – ein Griff nach dem Einkauf. */
	aufraeumen: async ({ request }) => {
		return { erfolg: true, geloescht: await liste_aufraeumen(gesehen_aus(await request.formData())) };
	}
};
