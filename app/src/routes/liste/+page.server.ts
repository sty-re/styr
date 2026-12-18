import { fail } from '@sveltejs/kit';
import { asc, desc, eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel } from '#lib/server/db/schema';
import { menge_zerlegen } from '#lib/eingabe';
import { kategorien } from '#lib/kategorien';
import { ist_laden, laden_von } from '#lib/laeden';
import { zeilen_lesen, zeilen_zuruecklegen } from '#lib/server/rueckgaengig';
import { liste_geaendert, melden } from '#lib/server/live';
import { bekannte_lebensmittel } from '#lib/server/lebensmittel';
import { posten_eintragen, posten_umschalten } from '#lib/server/liste';
import { bald_dran, vorschlag_pausieren } from '#lib/server/rhythmus';
import {
	buchungen_lesen,
	buchungen_zuruecknehmen,
	einraeumen,
	einraeumen_planen
} from '#lib/server/einraeumen';

/**
 * Welcher Laden zuletzt gewählt war, merkt sich jedes Gerät selbst
 * (2026-12-06, wie die zugeklappten Orte im Vorrat). Die Adresse
 * (`/liste?laden=aldi` aus der Erinnerung am Laden) geht vor.
 */
const LADEN_COOKIE = 'styr_laden';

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
		const r = await posten_eintragen(eingabe, locals.benutzer?.id);
		if (!r) return fail(400, { fehler: 'Bitte etwas eintragen.' });

		liste_geaendert();
		// „Milch von ALDI“: Die Seite sagt, dass Styr sich das gemerkt hat.
		return { erfolg: true, laden_gemerkt: r.laden ? { name: r.name, laden: r.laden } : null };
	},

	umschalten: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		if (!id) return fail(400);

		// Seit 2026-12-05 schickt die Seite den gewünschten Zustand mit
		// (`ziel`), weil sie den Haken sofort zeigt und erst nach einer
		// kurzen Pause sendet. Ohne `ziel` (kein JavaScript) wird umgeschaltet.
		const ziel_roh = daten.get('ziel');
		const ziel = ziel_roh === 'ja' ? true : ziel_roh === 'nein' ? false : undefined;
		const r = await posten_umschalten(id, locals.benutzer?.id, ziel);
		if (!r) return fail(404);
		return { erfolg: true };
	},

	/** „Diesmal nicht“ an einem Vorschlag von „Bald wieder dran“. */
	pausieren: async ({ request }) => {
		const id = String((await request.formData()).get('lebensmittel') ?? '');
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
		const id = String(daten.get('id') ?? '');
		if (!id) return fail(400);
		const geloescht = await db.delete(einkaufsposten).where(eq(einkaufsposten.id, id)).returning();
		liste_geaendert();
		return { erfolg: true, geloescht };
	},

	wiederherstellen: async ({ request }) => {
		const n = await zeilen_zuruecklegen(einkaufsposten, await request.formData());
		if (n === 0) return fail(400);
		liste_geaendert();
		return { erfolg: true };
	},

	/** Menge und Einheit aus einem Feld: "500 g", "2", leer (Kontextmenü). */
	menge: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const eingabe = String(daten.get('menge') ?? '');
		if (!id) return fail(400);
		if (eingabe.length > 40) return fail(400, { fehler: 'Das ist zu lang.' });
		const { menge, einheit } = menge_zerlegen(eingabe);
		await db.update(einkaufsposten).set({ menge, einheit }).where(eq(einkaufsposten.id, id));
		liste_geaendert();
		return { erfolg: true };
	},

	/**
	 * Hängt das Lebensmittel in eine andere Kategorie (Kontextmenü). Das
	 * gilt für das Lebensmittel, nicht nur für diese Zeile – beim
	 * nächsten Mal steht es gleich richtig.
	 */
	kategorie: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const kategorie = String(daten.get('kategorie') ?? '');
		if (!id || !kategorien.some((k) => k.schluessel === kategorie)) return fail(400);
		const [posten] = await db
			.select({ lebensmittelId: einkaufsposten.lebensmittelId })
			.from(einkaufsposten)
			.where(eq(einkaufsposten.id, id))
			.limit(1);
		if (!posten?.lebensmittelId) return fail(404);
		await db.update(lebensmittel).set({ kategorie }).where(eq(lebensmittel.id, posten.lebensmittelId));
		// Nach HA geht keine Kategorie, aber die andere Seite sortiert um.
		melden('liste');
		return { erfolg: true };
	},

	/**
	 * Gibt es das nur bei EDEKA oder nur bei ALDI (Kontextmenü)? Wie die
	 * Kategorie gilt das für das Lebensmittel. Leer heißt: überall.
	 */
	laden: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const wert = String(daten.get('laden') ?? '');
		if (!id || (wert !== '' && !ist_laden(wert))) return fail(400);
		const [posten] = await db
			.select({ lebensmittelId: einkaufsposten.lebensmittelId })
			.from(einkaufsposten)
			.where(eq(einkaufsposten.id, id))
			.limit(1);
		if (!posten?.lebensmittelId) return fail(404);
		await db
			.update(lebensmittel)
			.set({ laden: wert || null })
			.where(eq(lebensmittel.id, posten.lebensmittelId));
		melden('liste');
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
		const eintraege = Object.entries(zuordnung ?? {});
		if (eintraege.length > 500) return fail(400);
		for (const [id, wert] of eintraege) {
			if (wert !== '' && !ist_laden(wert)) return fail(400);
			if (!/^[0-9a-f-]{36}$/i.test(id)) return fail(400);
		}
		for (const [id, wert] of eintraege) {
			await db
				.update(lebensmittel)
				.set({ laden: (wert as string) || null })
				.where(eq(lebensmittel.id, id));
		}
		melden('liste');
		return { erfolg: true, geaendert: eintraege.length };
	},

	/**
	 * Bucht das Abgehakte auf den Vorrat und räumt dann weg
	 * (lib/server/einraeumen.ts). Was der Vorrat nicht führt, geht nur weg.
	 */
	einraeumen: async ({ locals }) => {
		const ergebnis = await einraeumen(locals.benutzer?.id);
		liste_geaendert();
		if (ergebnis.buchungen.length > 0) melden('vorrat');
		return { erfolg: true, ...ergebnis };
	},

	/** "Rückgängig" nach dem Einräumen: Vorrat zurück, Posten wieder in den Wagen. */
	einraeumen_zurueck: async ({ request }) => {
		const daten = await request.formData();
		const posten = zeilen_lesen(einkaufsposten, daten).map((z) => String(z.id));
		await buchungen_zuruecknehmen(buchungen_lesen(daten), posten);
		const n = await zeilen_zuruecklegen(einkaufsposten, daten);
		liste_geaendert();
		melden('vorrat');
		return n === 0 ? fail(400) : { erfolg: true };
	},

	/** Raeumt alles Abgehakte weg – ein Griff nach dem Einkauf. */
	aufraeumen: async () => {
		const geloescht = await db
			.delete(einkaufsposten)
			.where(eq(einkaufsposten.erledigt, true))
			.returning();
		liste_geaendert();
		return { erfolg: true, geloescht };
	}
};
