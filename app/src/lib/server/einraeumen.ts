/**
 * Eingekauft → Vorrat (2026-12-04).
 *
 * Nach dem Einkauf liegt alles „Im Wagen“. Bisher räumte „Aufräumen“ es
 * nur weg, und der Vorrat musste von Hand nachgezogen werden – ohne das
 * stimmt „Was kann ich kochen?“ irgendwann nicht mehr. „Einräumen“
 * bucht das Abgehakte auf den Vorrat und räumt dann weg.
 *
 * Aufgefüllt wird nur, **was der Vorrat schon führt**. Brot, Blumen oder
 * der Geburtstagskuchen bekommen keine Vorratszeile, nur weil sie einmal
 * gekauft wurden; wer etwas im Vorrat haben will, legt es dort einmal an.
 *
 * Und nur **in derselben Einheit** – Styr rechnet nicht um (siehe
 * docs/architektur.md, Essensplan). „Kiste“ und „Kisten“ gelten als
 * dieselbe. Ohne Menge zählt ein Posten als 1, aber nur bei zählbaren
 * Einheiten (Stück, Packung, Kiste …): „Butter“ ohne Menge auf einen
 * Vorrat in Gramm zu buchen hieße 1 g, und das ist geraten.
 *
 * Was sich nicht buchen lässt, wird trotzdem weggeräumt; die Antwort
 * sagt, wie viel davon in den Vorrat ging.
 */
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { db } from './db';
import { einkaufsposten, kauf, lebensmittel, vorrat } from './db/schema';
import { gleiche_einheit } from '#lib/menge';
import { buchen, zuruecknehmen, type Abfrage } from './vorrat';
import { zeilen_anlegen } from './rueckgaengig';
import { liste_geaendert, melden } from './live';

const MASSEINHEITEN = new Set(['g', 'kg', 'ml', 'l']);

/** Seit 2026-12-06 mit der Journalzeile (`buchungId`), über die Rückgängig geht. */
export type Buchung = { vorratId: string; menge: number; buchungId?: string };

/**
 * Was „Einräumen“ jetzt täte: je Vorratszeile die Menge, die
 * dazukommt, und welche Posten dabei gebucht würden. Ändert nichts.
 */
export async function einraeumen_planen(
	q: Abfrage = db
): Promise<{ buchungen: Buchung[]; posten: string[] }> {
	const im_wagen = await q
		.select({
			id: einkaufsposten.id,
			lebensmittelId: einkaufsposten.lebensmittelId,
			menge: einkaufsposten.menge,
			einheit: einkaufsposten.einheit,
			standardEinheit: lebensmittel.standardEinheit
		})
		.from(einkaufsposten)
		.innerJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
		.where(and(eq(einkaufsposten.erledigt, true), isNotNull(einkaufsposten.lebensmittelId)));
	if (im_wagen.length === 0) return { buchungen: [], posten: [] };

	const ids = [...new Set(im_wagen.map((p) => p.lebensmittelId!))];
	// Jüngst geänderte Zeile zuerst: Steht Mehl im Keller und in der
	// Küche, wird die aufgefüllt, mit der zuletzt jemand gearbeitet hat.
	const zeilen = await q
		.select({
			id: vorrat.id,
			lebensmittelId: vorrat.lebensmittelId,
			einheit: vorrat.einheit
		})
		.from(vorrat)
		.where(inArray(vorrat.lebensmittelId, ids))
		.orderBy(desc(vorrat.geaendertAm));

	const summe = new Map<string, number>();
	const gebucht: string[] = [];
	for (const p of im_wagen) {
		const einheit = p.einheit ?? p.standardEinheit;
		const ziel = zeilen.find(
			(z) => z.lebensmittelId === p.lebensmittelId && gleiche_einheit(z.einheit, einheit)
		);
		if (!ziel) continue;
		const menge = p.menge ?? (MASSEINHEITEN.has(ziel.einheit) ? null : 1);
		if (menge === null || !(menge > 0)) continue;
		summe.set(ziel.id, (summe.get(ziel.id) ?? 0) + menge);
		gebucht.push(p.id);
	}

	return {
		buchungen: [...summe].map(([vorratId, menge]) => ({ vorratId, menge })),
		posten: gebucht
	};
}

/**
 * Bucht auf den Vorrat und räumt alles Abgehakte weg, in einem Zug.
 * Gibt die gelöschten Posten und die Buchungen zurück – beides braucht
 * „Rückgängig“.
 *
 * Seit 2026-12-06 über `buchen()` (lib/server/vorrat.ts) mit Quelle
 * „liste“, und jeder gebuchte Kauf gilt als eingeräumt
 * (`kauf.eingeraeumt_am`, styr-intern #58): Scannt danach jemand dieselben
 * Sachen an der Station, bucht sie nicht noch einmal ab, sondern sagt
 * „Schon über die Liste eingeräumt“.
 */
export async function einraeumen(benutzerId: string | undefined) {
	return db.transaction(async (tx) => {
		const plan = await einraeumen_planen(tx);
		const buchungen: Buchung[] = [];
		for (const b of plan.buchungen) {
			const r = await buchen(
				{ vorratId: b.vorratId, menge: b.menge, quelle: 'liste', benutzerId: benutzerId ?? null },
				tx
			);
			if (r.art === 'gebucht') buchungen.push({ ...b, buchungId: r.buchung.id });
		}
		if (plan.posten.length > 0) {
			await tx
				.update(kauf)
				.set({ eingeraeumtAm: new Date(), eingeraeumtDurch: 'liste' })
				.where(inArray(kauf.postenId, plan.posten));
		}
		const geloescht = await tx
			.delete(einkaufsposten)
			.where(eq(einkaufsposten.erledigt, true))
			.returning();
		return { geloescht, buchungen, eingeraeumt: plan.posten.length };
	});
}

/** Liest die Buchungen aus dem Formular (Rückgängig), höchstens 200. */
export function buchungen_lesen(daten: FormData): Buchung[] {
	let roh: unknown;
	try {
		roh = JSON.parse(String(daten.get('buchungen') ?? ''));
	} catch {
		return [];
	}
	return buchungen_pruefen(roh);
}

/** Dasselbe für schon gelesenes JSON (Befehle). */
export function buchungen_pruefen(roh: unknown): Buchung[] {
	if (!Array.isArray(roh)) return [];
	return roh.slice(0, 200).flatMap((b) =>
		b && typeof b.vorratId === 'string' && typeof b.menge === 'number' && Number.isFinite(b.menge)
			? [
					{
						vorratId: b.vorratId,
						menge: b.menge,
						...(typeof b.buchungId === 'string' ? { buchungId: b.buchungId } : {})
					}
				]
			: []
	);
}

/**
 * Nimmt Buchungen zurück – über das Journal, wenn die Buchung eine
 * Journalzeile hat, sonst wie bisher (Seiten, die vor dem Einspielen
 * geladen wurden). `posten`: die Posten, die wieder in den Wagen kommen;
 * ihre Käufe gelten dann wieder als nicht eingeräumt.
 */
export async function buchungen_zuruecknehmen(buchungen: Buchung[], posten: string[] = []) {
	await db.transaction(async (tx: Abfrage) => {
		for (const b of buchungen) {
			if (b.buchungId) {
				await zuruecknehmen(b.buchungId, tx);
				continue;
			}
			await tx
				.update(vorrat)
				.set({
					menge: sql`greatest(0, round((${vorrat.menge} - ${b.menge})::numeric, 3)::double precision)`,
					geaendertAm: new Date()
				})
				.where(eq(vorrat.id, b.vorratId));
		}
		if (posten.length > 0) {
			await tx
				.update(kauf)
				.set({ eingeraeumtAm: null, eingeraeumtDurch: null })
				.where(and(inArray(kauf.postenId, posten.slice(0, 200)), eq(kauf.eingeraeumtDurch, 'liste')));
		}
	});
}

/** „Einräumen“ samt Meldung an alle offenen Seiten. */
export async function einraeumen_und_melden(benutzerId: string | undefined) {
	const ergebnis = await einraeumen(benutzerId);
	liste_geaendert();
	if (ergebnis.buchungen.length > 0) melden('vorrat');
	return ergebnis;
}

/** Macht „Einräumen“ rückgängig: Vorrat zurück, Posten wieder in den Wagen. Gibt zurück, wie viele Posten es waren. */
export async function einraeumen_zuruecknehmen(buchungen: Buchung[], zeilen: Record<string, unknown>[]): Promise<number> {
	await buchungen_zuruecknehmen(buchungen, zeilen.map((z) => String(z.id)));
	const n = await zeilen_anlegen(einkaufsposten, zeilen);
	liste_geaendert();
	melden('vorrat');
	return n;
}
