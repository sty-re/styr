/**
 * Rückgängig nach dem Löschen (2026-12-04, Muster aus der Torterei).
 *
 * Gelöscht wird sofort und richtig – kein Papierkorb, keine Spalte
 * `geloescht_am`, die jede Abfrage mitdenken müsste. Die Aktion gibt
 * dafür die gelöschten Zeilen zurück; tippt man "Rückgängig", schickt
 * der Browser sie an `?/wiederherstellen`, und sie kommen mit derselben
 * ID wieder hinein. Was in der Zwischenzeit wieder angelegt wurde, wird
 * nicht überschrieben (`on conflict do nothing`).
 */
import { getTableColumns } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { db } from './db';

/** Höchstens so viele Zeilen auf einmal – "Aufräumen" nach einem Großeinkauf. */
const HOECHSTENS = 200;

/** Liest `zeilen` (JSON) aus dem Formular und behält nur Spalten der Tabelle. */
export function zeilen_lesen(tabelle: PgTable, daten: FormData): Record<string, unknown>[] {
	try {
		return zeilen_pruefen(tabelle, JSON.parse(String(daten.get('zeilen') ?? '')));
	} catch {
		return [];
	}
}

/** Dasselbe für schon gelesenes JSON (Befehle). */
export function zeilen_pruefen(tabelle: PgTable, roh: unknown): Record<string, unknown>[] {
	if (!Array.isArray(roh)) return [];

	const spalten = getTableColumns(tabelle);
	return roh.slice(0, HOECHSTENS).flatMap((z) => {
		if (!z || typeof z !== 'object' || typeof (z as { id?: unknown }).id !== 'string') return [];
		const zeile: Record<string, unknown> = {};
		for (const [schluessel, spalte] of Object.entries(spalten)) {
			if (!(schluessel in z)) continue;
			let wert = (z as Record<string, unknown>)[schluessel];
			// JSON kennt kein Datum; Zeitspalten kommen als Text zurück.
			if (spalte.columnType === 'PgTimestamp' && typeof wert === 'string') wert = new Date(wert);
			zeile[schluessel] = wert;
		}
		return [zeile];
	});
}

/** Legt die Zeilen wieder an. Gibt zurück, wie viele es waren. */
export async function zeilen_zuruecklegen(tabelle: PgTable, daten: FormData): Promise<number> {
	return zeilen_anlegen(tabelle, zeilen_lesen(tabelle, daten));
}

/** Legt Zeilen aus `zeilen_pruefen()` wieder an. Gibt zurück, wie viele es waren. */
export async function zeilen_anlegen(tabelle: PgTable, zeilen: Record<string, unknown>[]): Promise<number> {
	if (zeilen.length === 0) return 0;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	await db.insert(tabelle).values(zeilen as any).onConflictDoNothing();
	return zeilen.length;
}
