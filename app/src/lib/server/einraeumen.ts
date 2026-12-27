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
import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { db } from './db';
import { einkaufsposten, kauf, lebensmittel, vorrat } from './db/schema';
import { gleiche_einheit } from '#lib/menge';
import { ist_uuid } from '#lib/uuid';
import { Fachfehler } from './fehler';
import { bon_sperren, verrechnen } from './bon_zeilen';
import { buchen, eben_vom_bon, zuruecknehmen, type Abfrage } from './vorrat';
import { HOECHSTENS, zeilen_anlegen } from './rueckgaengig';
import { liste_geaendert, melden } from './live';

const MASSEINHEITEN = new Set(['g', 'kg', 'ml', 'l']);

export type Buchung = { vorratId: string; menge: number; /** Journalzeile, über die Rückgängig geht. */ buchungId: string };

/**
 * Was „Einräumen“ jetzt täte: je Vorratszeile die Menge, die
 * dazukommt, und welche Posten dabei gebucht würden. Ändert nichts.
 * `nur`: genau diese Posten, sonst alles im Wagen.
 */
export async function einraeumen_planen(
	q: Abfrage = db,
	nur?: string[]
): Promise<{ buchungen: Omit<Buchung, 'buchungId'>[]; posten: string[] }> {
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
		.where(and(eq(einkaufsposten.erledigt, true), isNotNull(einkaufsposten.lebensmittelId), nur ? inArray(einkaufsposten.id, nur) : undefined));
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

	// Hat ein Kassenbon dasselbe eben irgendwo eingeräumt, geht diese Zeile vor.
	const vom_bon = await eben_vom_bon(ids, q);
	zeilen.sort((a, b) => Number(vom_bon.includes(b.id)) - Number(vom_bon.includes(a.id)));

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
 * „Schon eingeräumt“.
 *
 * `gesehen`: die Posten, die jemand vor sich im Wagen hatte. Was in diesem
 * Moment jemand anderes abhakt, bleibt im Wagen: Sonst wäre es weg, ohne
 * im Vorrat zu stehen (2026-12-27).
 */
export async function einraeumen(benutzerId: string | undefined, gesehen?: string[]) {
	return db.transaction(async (tx) => {
		await bon_sperren(tx);
		const im_wagen = (
			await tx
				.select({ id: einkaufsposten.id })
				.from(einkaufsposten)
				.where(and(eq(einkaufsposten.erledigt, true), gesehen ? inArray(einkaufsposten.id, gesehen) : undefined))
				.orderBy(einkaufsposten.id)
				.for('update')
		).map((p) => p.id);
		if (im_wagen.length === 0) return { geloescht: [], buchungen: [], eingeraeumt: 0 };
		const plan = await einraeumen_planen(tx, im_wagen);
		const buchungen: Buchung[] = [];
		// Dieselbe Zeit an Buchung und Kauf: Daran erkennt ein Kassenbon, welcher Einkauf es war (bon_zeilen.ts).
		const jetzt = new Date();
		for (const b of plan.buchungen) {
			const r = await buchen(
				{ vorratId: b.vorratId, menge: b.menge, quelle: 'liste', benutzerId: benutzerId ?? null, zeitpunkt: jetzt },
				tx
			);
			if (r.art === 'gebucht') buchungen.push({ ...b, buchungId: r.buchung.id });
		}
		if (plan.posten.length > 0) {
			await tx
				.update(kauf)
				.set({ eingeraeumtAm: jetzt, eingeraeumtDurch: 'liste' })
				.where(inArray(kauf.postenId, plan.posten));
		}
		// Hat ein Kassenbon dasselbe schon eingeräumt, schrumpft seine Buchung.
		for (const b of buchungen) await verrechnen(tx, b.buchungId);
		const geloescht = await tx
			.delete(einkaufsposten)
			.where(inArray(einkaufsposten.id, im_wagen))
			.returning();
		return { geloescht, buchungen, eingeraeumt: plan.posten.length };
	});
}

/** Die Ids der Buchungen aus der Antwort von „Einräumen“. Ohne gibt es kein Zurück: Eine Menge ändert nur das Journal. */
export function buchungen_pruefen(roh: unknown): string[] {
	if (!Array.isArray(roh) || roh.length > HOECHSTENS || !roh.every((b) => typeof b?.buchungId === 'string' && ist_uuid(b.buchungId))) {
		throw new Fachfehler('Jede Buchung braucht ihre „buchungId“ aus der Antwort vom Einräumen.');
	}
	return roh.map((b) => b.buchungId);
}

/** „Einräumen“ samt Meldung an alle offenen Seiten. */
export async function einraeumen_und_melden(benutzerId: string | undefined, gesehen?: string[]) {
	const ergebnis = await einraeumen(benutzerId, gesehen);
	liste_geaendert();
	if (ergebnis.buchungen.length > 0) melden('vorrat');
	return ergebnis;
}

/**
 * Macht „Einräumen“ rückgängig: Der Vorrat geht über das Journal zurück,
 * die Posten kommen wieder in den Wagen, und ihre Käufe gelten wieder als
 * nicht eingeräumt. Gibt zurück, wie viele Posten es waren.
 */
export async function einraeumen_zuruecknehmen(buchungen: string[], zeilen: Record<string, unknown>[]): Promise<number> {
	await db.transaction(async (tx: Abfrage) => {
		await bon_sperren(tx);
		for (const id of buchungen) await zuruecknehmen(id, tx);
		if (zeilen.length > 0) {
			await tx
				.update(kauf)
				.set({ eingeraeumtAm: null, eingeraeumtDurch: null })
				.where(and(inArray(kauf.postenId, zeilen.map((z) => String(z.id))), eq(kauf.eingeraeumtDurch, 'liste')));
		}
	});
	const n = await zeilen_anlegen(einkaufsposten, zeilen);
	liste_geaendert();
	melden('vorrat');
	return n;
}
