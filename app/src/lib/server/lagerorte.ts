/**
 * Lagerorte (2026-12-18): einstellbar statt fest in lib/orte.ts.
 *
 * `vorrat.ort`, `produkt.ort` und `station.ort` zeigen per Text auf den
 * Schlüssel. Der bleibt beim Umbenennen; neue Orte bekommen einen aus dem
 * Namen. „Sonstiges“ gibt es immer: Es fängt Zeilen ohne Ort auf, lässt
 * sich nicht entfernen und steht zuletzt. Ist die Tabelle leer (frische
 * Testdatenbank), legt `lagerorte_lesen` die Startorte an.
 *
 * Wird ein Ort entfernt, in dem noch etwas liegt, wandert alles an einen
 * anderen Ort: Vorratszeilen, Codes und Stationen. Das Journal behält den
 * alten Schlüssel.
 */
import { and, asc, count, eq, gt, inArray, sql } from 'drizzle-orm';
import { db } from './db';
import { Fachfehler } from './fehler';
import { bonName, lagerort, produkt, station, vorrat } from './db/schema';
import { bon_sperren } from './bon_zeilen';
import { lebensmittel_sperren } from './sperre';
import type { Abfrage } from './vorrat';
import { doppelte_zeilen_zusammenlegen } from './zusammenfuehren';
import { abschnitt_suess, ORTE_MAX, ORTE_START, SONSTIGES, type Ort } from '#lib/orte';

export class LagerortFehler extends Fachfehler {
	constructor(
		message: string,
		/** Wie viel noch im Ort liegt, wenn deshalb ein Ziel fehlt. */
		readonly belegt = 0
	) {
		super(message, belegt > 0 ? 409 : 400, belegt > 0 ? { belegt } : {});
	}
}

const NAME_MAX = 30;

/** Alle Orte in ihrer Reihenfolge, „Sonstiges“ zuletzt. */
export async function lagerorte_lesen(q: Abfrage = db): Promise<Ort[]> {
	let zeilen = await q
		.select({ schluessel: lagerort.schluessel, name: lagerort.name, vorauswahl: lagerort.vorauswahl })
		.from(lagerort)
		.orderBy(asc(lagerort.rang), asc(lagerort.name));
	if (zeilen.length === 0 || !zeilen.some((o) => o.schluessel === SONSTIGES)) {
		const start = zeilen.length === 0 ? ORTE_START : ORTE_START.filter((o) => o.schluessel === SONSTIGES);
		await q
			.insert(lagerort)
			.values(start.map((o, i) => ({ ...o, rang: zeilen.length + i })))
			.onConflictDoNothing();
		return lagerorte_lesen(q);
	}
	return [...zeilen.filter((o) => o.schluessel !== SONSTIGES), ...zeilen.filter((o) => o.schluessel === SONSTIGES)];
}

/** Gibt es diesen Ort? */
export const ort_gueltig = async (schluessel: string | null | undefined, q: Abfrage = db) =>
	!!schluessel && (await lagerorte_lesen(q)).some((o) => o.schluessel === schluessel);

/** Der erste Ort: dort bucht die Stationsseite ohne gekoppeltes Gerät. */
export const erster_ort = async (q: Abfrage = db) => (await lagerorte_lesen(q))[0].schluessel;

/** Wie viele Sachen je Ort im Vorrat liegen (mit Bestand); ohne Ort zählt zu „Sonstiges“. */
export async function lagerorte_zaehlen(): Promise<Record<string, number>> {
	const zeilen = await db
		.select({ ort: vorrat.ort, n: count() })
		.from(vorrat)
		.where(gt(vorrat.menge, 0))
		.groupBy(vorrat.ort);
	const n: Record<string, number> = {};
	for (const z of zeilen) n[z.ort ?? SONSTIGES] = (n[z.ort ?? SONSTIGES] ?? 0) + z.n;
	return n;
}

function name_pruefen(roh: string, orte: Ort[], ausser?: string) {
	const name = roh.trim().replace(/\s+/g, ' ');
	if (!name) throw new LagerortFehler('Bitte einen Namen eingeben.');
	if (name.length > NAME_MAX) throw new LagerortFehler(`Höchstens ${NAME_MAX} Zeichen.`);
	const klein = name.toLocaleLowerCase('de-DE');
	if (orte.some((o) => o.schluessel !== ausser && o.name.toLocaleLowerCase('de-DE') === klein))
		throw new LagerortFehler(`„${name}“ gibt es schon.`);
	return name;
}

/** „Kühlschrank Keller“ → `kuehlschrank-keller`, eindeutig gemacht. */
export function schluessel_bilden(name: string, vergeben: string[]) {
	const basis =
		name
			.toLocaleLowerCase('de-DE')
			.replace(/ä/g, 'ae')
			.replace(/ö/g, 'oe')
			.replace(/ü/g, 'ue')
			.replace(/ß/g, 'ss')
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 30) || 'ort';
	// Schlüssel der Abschnitte im Vorrat sind tabu.
	const belegt = new Set([...vergeben, abschnitt_suess.schluessel, SONSTIGES]);
	let s = basis;
	for (let i = 2; belegt.has(s); i++) s = `${basis}-${i}`;
	return s;
}

export async function lagerort_anlegen(roh: string): Promise<Ort> {
	return db.transaction(async (tx) => {
		await tx.execute(sql`lock table ${lagerort} in exclusive mode`);
		const orte = await lagerorte_lesen(tx);
		if (orte.length >= ORTE_MAX) throw new LagerortFehler(`Mehr als ${ORTE_MAX} Orte gehen nicht.`);
		const name = name_pruefen(roh, orte);
		const schluessel = schluessel_bilden(
			name,
			orte.map((o) => o.schluessel)
		);
		const [{ rang }] = await tx.select({ rang: sql<number>`coalesce(max(${lagerort.rang}), -1)::int` }).from(lagerort);
		await tx.insert(lagerort).values({ schluessel, name, rang: rang + 1 });
		return { schluessel, name, vorauswahl: false };
	});
}

export async function lagerort_umbenennen(schluessel: string, roh: string) {
	const orte = await lagerorte_lesen();
	if (!orte.some((o) => o.schluessel === schluessel)) throw new LagerortFehler('Diesen Ort gibt es nicht mehr.');
	const name = name_pruefen(roh, orte, schluessel);
	await db.update(lagerort).set({ name }).where(eq(lagerort.schluessel, schluessel));
}

/** Neue Reihenfolge; `schluessel` sind alle Orte außer „Sonstiges“. */
export async function lagerorte_ordnen(schluessel: string[]) {
	await db.transaction(async (tx) => {
		const orte = (await lagerorte_lesen(tx)).filter((o) => o.schluessel !== SONSTIGES).map((o) => o.schluessel);
		const neu = schluessel.filter((s) => s !== SONSTIGES);
		if (neu.length !== orte.length || new Set(neu).size !== neu.length || !neu.every((s) => orte.includes(s)))
			throw new LagerortFehler('Die Orte haben sich inzwischen geändert. Bitte neu laden.');
		for (const [i, s] of neu.entries()) await tx.update(lagerort).set({ rang: i }).where(eq(lagerort.schluessel, s));
		await tx.update(lagerort).set({ rang: neu.length }).where(eq(lagerort.schluessel, SONSTIGES));
	});
}

export async function lagerort_vorauswahl(schluessel: string) {
	await db.transaction(async (tx) => {
		if (!(await ort_gueltig(schluessel, tx))) throw new LagerortFehler('Diesen Ort gibt es nicht mehr.');
		await tx.update(lagerort).set({ vorauswahl: sql`${lagerort.schluessel} = ${schluessel}` });
	});
}

/** Was noch auf einen Ort zeigt: Vorratszeilen (auch leere), Codes, Stationen. */
async function belegung(schluessel: string, q: Abfrage) {
	const [v] = await q.select({ n: count() }).from(vorrat).where(and(eq(vorrat.ort, schluessel), gt(vorrat.menge, 0)));
	const [alle] = await q.select({ n: count() }).from(vorrat).where(eq(vorrat.ort, schluessel));
	const [p] = await q.select({ n: count() }).from(produkt).where(eq(produkt.ort, schluessel));
	const [s] = await q.select({ n: count() }).from(station).where(eq(station.ort, schluessel));
	return { sachen: v.n, verweise: alle.n + p.n + s.n };
}

/**
 * Entfernt einen Ort. Liegt noch etwas darin (oder zeigt ein Code oder
 * eine Station darauf), braucht es `ziel`, sonst `LagerortFehler` mit
 * `belegt`. War er die Vorauswahl, wird es das Ziel bzw. der erste Ort.
 */
export async function lagerort_entfernen(schluessel: string, ziel: string | null = null) {
	if (schluessel === SONSTIGES) throw new LagerortFehler('„Sonstiges“ bleibt immer.');
	await db.transaction(async (tx) => {
		// Zwei Zeilen werden dabei vielleicht eine: Dann soll niemand gerade daraus abbuchen.
		await bon_sperren(tx);
		await tx.execute(sql`lock table ${lagerort} in exclusive mode`);
		const orte = await lagerorte_lesen(tx);
		const ort = orte.find((o) => o.schluessel === schluessel);
		if (!ort) return;
		const b = await belegung(schluessel, tx);
		if (b.verweise > 0) {
			if (!ziel) throw new LagerortFehler(`In „${ort.name}“ liegt noch etwas.`, Math.max(b.sachen, 1));
			if (ziel === schluessel || !orte.some((o) => o.schluessel === ziel))
				throw new LagerortFehler('Dieses Ziel gibt es nicht.');
			const waren = [...new Set((await tx.select({ id: vorrat.lebensmittelId }).from(vorrat).where(eq(vorrat.ort, schluessel))).map((z) => z.id))];
			await lebensmittel_sperren(tx, waren);
			// Was am Ziel schon liegt, nimmt die dazukommende Zeile auf.
			const da = waren.length === 0 ? [] : await tx.select({ id: vorrat.id }).from(vorrat).where(and(eq(vorrat.ort, ziel), inArray(vorrat.lebensmittelId, waren)));
			await tx.update(vorrat).set({ ort: ziel }).where(eq(vorrat.ort, schluessel));
			for (const z of da) await doppelte_zeilen_zusammenlegen(tx, z.id, null);
			await tx.update(produkt).set({ ort: ziel }).where(eq(produkt.ort, schluessel));
			await tx.update(station).set({ ort: ziel }).where(eq(station.ort, schluessel));
		}
		// Ein gemerkter Bon-Name hält keinen Ort am Leben. Ohne Ziel gilt für ihn wieder die Vorauswahl.
		await tx.update(bonName).set({ ort: ziel }).where(eq(bonName.ort, schluessel));
		await tx.delete(lagerort).where(eq(lagerort.schluessel, schluessel));
		if (ort.vorauswahl) {
			const rest = orte.filter((o) => o.schluessel !== schluessel);
			const neu = ziel && rest.some((o) => o.schluessel === ziel) ? ziel : rest[0].schluessel;
			await tx.update(lagerort).set({ vorauswahl: true }).where(inArray(lagerort.schluessel, [neu]));
		}
	});
}
