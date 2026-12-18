/**
 * Chargen im Vorrat (2026-12-18, styr-intern #80 und #81).
 *
 * Eine Vorratszeile hält Packungen mit verschiedenem Datum: sechs Dosen,
 * zwei bis März und vier bis November. Jede solche Gruppe ist eine
 * Charge (`vorrat_charge`). Die Zeile behält `menge` und `haltbar_bis`
 * als abgeleitete Werte – Summe der Chargen und frühestes Datum mit
 * Bestand –, weil Essensplan, Kochvorschläge, Zähler und Metriken sie
 * lesen. Beides schreibt nur `nachfuehren()`, in derselben Transaktion.
 *
 * Aufgerufen wird das hier nur aus `buchen()`, `zuruecknehmen()` und
 * `anzahl_aendern()` in lib/server/vorrat.ts und aus dem Blatt „Vorrat
 * ändern“ (`merkmale_setzen()`, seit styr-intern #84; `datum_setzen()` nur noch für
 * Seiten, die vor styr-intern #84 geladen wurden). Keine Seite schreibt Chargen selbst.
 *
 * **Einräumen:** Gleiches Datum, gleiche Art und gleiches Los an derselben
 * Zeile sind dieselbe Charge, die Menge wird addiert. Eine Packung mit
 * Seriennummer ist immer eine eigene; ist dieselbe Seriennummer schon
 * da, wird nichts gebucht (`schon_da`).
 *
 * **Entnehmen:** Trägt der Code Seriennummer, Los oder Datum, zuerst genau
 * diese Charge. Gibt es sie nicht, weil beim Einräumen nur die EAN
 * gelesen wurde, die Charge ohne Datum. Danach – und ohne Angaben im
 * Code – das früheste Datum zuerst, Chargen ohne Datum dahinter nach
 * ihrem Einräumdatum. Das ist eine Annahme: Man nimmt meist die vordere
 * Packung. Eine Entnahme, die größer ist als die Charge, läuft in die
 * nächste. Eine leere Charge wird gelöscht.
 *
 * **Rückgängig:** Das Journal trägt je Buchung die bewegten Chargen mit
 * allen Merkmalen (`vorrat_buchung.chargen`). Daraus legt `zurueck()`
 * eine geleerte Charge mit derselben Id wieder an.
 *
 * **Angleichen:** Laufen Zeile und Chargen auseinander (Zeile aus der
 * Zeit vor der Migration, Testdaten, Rückgängig einer Seite, die vor dem
 * Einspielen geladen wurde), legt `angleichen()` die Differenz als
 * Charge ohne Datum an oder nimmt sie in der Entnahme-Reihenfolge weg.
 * Eine Zeile ganz ohne Chargen bekommt ihr bisheriges Datum, wie in der
 * Migration 0019.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { vorrat, vorratCharge, type VorratCharge } from './db/schema';
import type { ChargeAusCode } from '#lib/gs1';
import type { Abfrage } from './vorrat';

export type DatumArt = 'mhd' | 'verbrauch';

/** Was eine Charge ausmacht, ohne Menge. */
export type Merkmale = {
	haltbarBis: Date | null;
	datumArt: DatumArt | null;
	nurMonat: boolean;
	los: string | null;
	serie: string | null;
};

export const OHNE_MERKMALE: Merkmale = { haltbarBis: null, datumArt: null, nurMonat: false, los: null, serie: null };

/** Eine Charge, wie sie im Journal steht: Menge mit Vorzeichen, Zeiten als ISO-Text. */
export type ChargenTeil = {
	chargeId: string;
	menge: number;
	haltbarBis: string | null;
	datumArt: DatumArt | null;
	nurMonat: boolean;
	los: string | null;
	serie: string | null;
	eingeraeumtAm: string;
};

const runden = (x: number) => Math.round(x * 1000) / 1000;
const ZEIT_SPAET = 8.64e15;

/** Aus dem Code (lib/gs1.ts) in Merkmale. Ein Tag gilt ab Mitternacht UTC, wie im Datumsfeld. */
export function merkmale_aus_code(c: ChargeAusCode | null | undefined): Merkmale {
	if (!c) return OHNE_MERKMALE;
	return {
		haltbarBis: c.haltbarBis ? new Date(c.haltbarBis) : null,
		datumArt: c.datumArt,
		nurMonat: c.nurMonat,
		los: c.los,
		serie: c.serie
	};
}

export function merkmale_von(c: Pick<VorratCharge, 'haltbarBis' | 'datumArt' | 'nurMonat' | 'los' | 'serie'>): Merkmale {
	return {
		haltbarBis: c.haltbarBis,
		datumArt: (c.datumArt as DatumArt | null) ?? null,
		nurMonat: c.nurMonat,
		los: c.los,
		serie: c.serie
	};
}

function merkmale_von_teil(t: ChargenTeil): Merkmale {
	return {
		haltbarBis: t.haltbarBis ? new Date(t.haltbarBis) : null,
		datumArt: t.datumArt,
		nurMonat: t.nurMonat,
		los: t.los,
		serie: t.serie
	};
}

const hat_merkmal = (m: Merkmale | null | undefined) => Boolean(m && (m.haltbarBis || m.los || m.serie));

const gleicher_tag = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** Dieselbe Charge im Sinne von styr-intern #80: Datum, Art, Monatsmerker und Los gleich, keine Seriennummer. */
const gleiche_charge = (c: VorratCharge, m: Merkmale) =>
	!c.serie &&
	!m.serie &&
	gleicher_tag(c.haltbarBis, m.haltbarBis) &&
	(c.datumArt ?? null) === m.datumArt &&
	c.nurMonat === m.nurMonat &&
	(c.los ?? null) === m.los;

/** Entnahme-Reihenfolge: frühestes Datum zuerst, ohne Datum dahinter nach Einräumdatum. */
const fifo = (a: VorratCharge, b: VorratCharge) =>
	(a.haltbarBis?.getTime() ?? ZEIT_SPAET) - (b.haltbarBis?.getTime() ?? ZEIT_SPAET) ||
	a.eingeraeumtAm.getTime() - b.eingeraeumtAm.getTime();

function teil(c: VorratCharge, menge: number): ChargenTeil {
	return {
		chargeId: c.id,
		menge: runden(menge),
		haltbarBis: c.haltbarBis ? c.haltbarBis.toISOString() : null,
		datumArt: (c.datumArt as DatumArt | null) ?? null,
		nurMonat: c.nurMonat,
		los: c.los,
		serie: c.serie,
		eingeraeumtAm: c.eingeraeumtAm.toISOString()
	};
}

/** Liest `vorrat_buchung.chargen` zurück; null bei Buchungen von vor styr-intern #80 oder Unlesbarem. */
export function chargen_lesen(roh: unknown): ChargenTeil[] | null {
	if (!Array.isArray(roh)) return null;
	const teile: ChargenTeil[] = [];
	for (const t of roh) {
		if (!t || typeof t !== 'object') return null;
		const x = t as Record<string, unknown>;
		if (typeof x.chargeId !== 'string' || typeof x.menge !== 'number' || !Number.isFinite(x.menge)) return null;
		const text = (w: unknown) => (typeof w === 'string' ? w : null);
		teile.push({
			chargeId: x.chargeId,
			menge: x.menge,
			haltbarBis: text(x.haltbarBis),
			datumArt: x.datumArt === 'mhd' || x.datumArt === 'verbrauch' ? x.datumArt : null,
			nurMonat: x.nurMonat === true,
			los: text(x.los),
			serie: text(x.serie),
			eingeraeumtAm: text(x.eingeraeumtAm) ?? new Date().toISOString()
		});
	}
	return teile;
}

/** Teile derselben Charge zusammenfassen, leere weglassen. */
export function zusammenlegen(teile: ChargenTeil[]): ChargenTeil[] {
	const nach_id = new Map<string, ChargenTeil>();
	for (const t of teile) {
		const da = nach_id.get(t.chargeId);
		if (da) da.menge = runden(da.menge + t.menge);
		else nach_id.set(t.chargeId, { ...t });
	}
	return [...nach_id.values()].filter((t) => t.menge !== 0);
}

export const summe = (teile: ChargenTeil[]) => runden(teile.reduce((s, t) => s + t.menge, 0));

/** Alle Chargen einer Zeile, gesperrt, in Entnahme-Reihenfolge. */
export async function chargen_laden(q: Abfrage, vorratId: string): Promise<VorratCharge[]> {
	const cs = await q.select().from(vorratCharge).where(eq(vorratCharge.vorratId, vorratId)).for('update');
	return cs.sort(fifo);
}

/** Schreibt eine Charge neu oder löscht sie, wenn nichts mehr drin ist. */
async function menge_setzen(q: Abfrage, c: VorratCharge, menge: number): Promise<void> {
	const neu = runden(menge);
	if (neu <= 0) await q.delete(vorratCharge).where(eq(vorratCharge.id, c.id));
	else await q.update(vorratCharge).set({ menge: neu }).where(eq(vorratCharge.id, c.id));
	c.menge = Math.max(0, neu);
}

/**
 * Räumt `menge` ein. Gibt die bewegte Charge zurück, oder `schon_da`,
 * wenn eine Packung mit dieser Seriennummer schon an der Zeile liegt.
 */
export async function zugang(
	q: Abfrage,
	vorratId: string,
	menge: number,
	m: Merkmale,
	zeitpunkt?: Date
): Promise<ChargenTeil[] | 'schon_da'> {
	const cs = await chargen_laden(q, vorratId);
	if (m.serie && cs.some((c) => c.serie === m.serie)) return 'schon_da';
	const gleich = cs.find((c) => gleiche_charge(c, m));
	if (gleich) {
		await menge_setzen(q, gleich, gleich.menge + menge);
		return [teil(gleich, menge)];
	}
	const [neu] = await q
		.insert(vorratCharge)
		.values({ vorratId, menge: runden(menge), ...m, ...(zeitpunkt ? { eingeraeumtAm: zeitpunkt } : {}) })
		.returning();
	return [teil(neu, menge)];
}

/** In welcher Reihenfolge eine Entnahme die Chargen leert. Siehe Kopf der Datei. */
export function entnahme_reihenfolge(cs: VorratCharge[], m?: Merkmale | null): VorratCharge[] {
	const alle = cs.filter((c) => c.menge > 0).sort(fifo);
	if (!m || !hat_merkmal(m)) return alle;
	const treffer = alle.filter((c) =>
		m.serie
			? c.serie === m.serie
			: (!m.los || c.los === m.los) && (!m.haltbarBis || gleicher_tag(c.haltbarBis, m.haltbarBis))
	);
	const vorne = treffer.length > 0 ? treffer : alle.filter((c) => !c.haltbarBis && !c.los && !c.serie);
	return [...vorne, ...alle.filter((c) => !vorne.includes(c))];
}

/** Nimmt `menge` (positiv) heraus, nie mehr als da ist. Gibt die Teile mit negativer Menge zurück. */
export async function entnahme(q: Abfrage, vorratId: string, menge: number, m?: Merkmale | null): Promise<ChargenTeil[]> {
	const cs = await chargen_laden(q, vorratId);
	const teile: ChargenTeil[] = [];
	let rest = runden(menge);
	for (const c of entnahme_reihenfolge(cs, m)) {
		if (rest <= 0) break;
		const weg = Math.min(c.menge, rest);
		teile.push(teil(c, -weg));
		await menge_setzen(q, c, c.menge - weg);
		rest = runden(rest - weg);
	}
	return teile;
}

/**
 * Bucht auf genau eine Charge (styr-intern #84: Menge im Blatt, Packung löschen).
 * Gibt es sie an dieser Zeile nicht, wird nichts bewegt.
 */
export async function auf_charge(q: Abfrage, vorratId: string, chargeId: string, delta: number): Promise<ChargenTeil[]> {
	const c = (await chargen_laden(q, vorratId)).find((x) => x.id === chargeId);
	if (!c || delta === 0) return [];
	const d = delta > 0 ? runden(delta) : -Math.min(c.menge, runden(-delta));
	if (d === 0) return [];
	const t = teil(c, d);
	await menge_setzen(q, c, c.menge + d);
	return [t];
}

/** Zugang oder Entnahme je nach Vorzeichen. Eine doppelte Seriennummer bucht nichts. */
export async function bewegen(q: Abfrage, vorratId: string, delta: number, m?: Merkmale | null): Promise<ChargenTeil[]> {
	if (delta > 0) {
		const r = await zugang(q, vorratId, delta, m ?? OHNE_MERKMALE);
		return r === 'schon_da' ? [] : r;
	}
	if (delta < 0) return entnahme(q, vorratId, -delta, m);
	return [];
}

/**
 * Nimmt Teile zurück, in umgekehrter Reihenfolge. Eine Entnahme kommt in
 * ihre Charge zurück, die wieder angelegt wird, wenn sie inzwischen weg
 * ist. Ein Zugang geht aus seiner Charge; reicht die nicht mehr (schon
 * etwas davon entnommen), kommt der Rest in Entnahme-Reihenfolge aus den
 * anderen. Gibt zurück, was wirklich bewegt wurde.
 */
export async function zurueck(q: Abfrage, vorratId: string, teile: ChargenTeil[]): Promise<ChargenTeil[]> {
	const bewegt: ChargenTeil[] = [];
	for (const t of [...teile].reverse()) {
		const [c] = await q.select().from(vorratCharge).where(eq(vorratCharge.id, t.chargeId)).for('update');
		const hier = c && c.vorratId === vorratId ? c : null;
		if (t.menge < 0) {
			const plus = runden(-t.menge);
			if (hier) {
				await menge_setzen(q, hier, hier.menge + plus);
				bewegt.push(teil(hier, plus));
			} else {
				const [neu] = await q
					.insert(vorratCharge)
					.values({
						// Dieselbe Id, solange sie frei ist – dann passen spätere Journalzeilen noch.
						...(c ? {} : { id: t.chargeId }),
						vorratId,
						menge: plus,
						...merkmale_von_teil(t),
						eingeraeumtAm: new Date(t.eingeraeumtAm)
					})
					.returning();
				bewegt.push(teil(neu, plus));
			}
		} else if (t.menge > 0) {
			let rest = runden(t.menge);
			if (hier) {
				const weg = Math.min(hier.menge, rest);
				bewegt.push(teil(hier, -weg));
				await menge_setzen(q, hier, hier.menge - weg);
				rest = runden(rest - weg);
			}
			if (rest > 0) bewegt.push(...(await entnahme(q, vorratId, rest)));
		}
	}
	return zusammenlegen(bewegt);
}

/** Summe und frühestes Datum mit Bestand. */
export async function stand(q: Abfrage, vorratId: string): Promise<{ menge: number; haltbarBis: Date | null }> {
	const [s] = await q
		.select({
			menge: sql<number>`coalesce(sum(${vorratCharge.menge}), 0)::double precision`,
			haltbarBis: sql<string | null>`min(${vorratCharge.haltbarBis}) filter (where ${vorratCharge.menge} > 0)`
		})
		.from(vorratCharge)
		.where(eq(vorratCharge.vorratId, vorratId));
	return {
		menge: runden(Number(s?.menge ?? 0)),
		haltbarBis: s?.haltbarBis ? new Date(s.haltbarBis) : null
	};
}

/** Schreibt Summe und frühestes Datum an die Zeile. Gibt den Stand zurück. */
export async function nachfuehren(
	q: Abfrage,
	vorratId: string,
	extra: Partial<Pick<typeof vorrat.$inferInsert, 'geaendertAm' | 'geaendertVon'>> = {}
): Promise<{ menge: number; haltbarBis: Date | null }> {
	const s = await stand(q, vorratId);
	await q
		.update(vorrat)
		.set({ menge: s.menge, haltbarBis: s.haltbarBis, ...extra })
		.where(eq(vorrat.id, vorratId));
	return s;
}

/** Siehe Kopf der Datei. Die Zeile muss gesperrt sein. */
export async function angleichen(
	q: Abfrage,
	z: { id: string; menge: number; haltbarBis: Date | null; geaendertAm: Date }
): Promise<void> {
	const cs = await chargen_laden(q, z.id);
	const da = runden(cs.reduce((s, c) => s + c.menge, 0));
	const diff = runden(z.menge - da);
	if (diff > 0) {
		await q.insert(vorratCharge).values({
			vorratId: z.id,
			menge: diff,
			haltbarBis: cs.length === 0 ? z.haltbarBis : null,
			eingeraeumtAm: z.geaendertAm
		});
	} else if (diff < 0) {
		await entnahme(q, z.id, -diff);
	}
}

/**
 * Blatt „Vorrat ändern“, bis die Chargenliste kommt (styr-intern #84): Das eine
 * Datumsfeld zeigt das früheste Datum und setzt es an der Charge, die
 * als nächste drankommt. Ein von Hand gesetztes Datum hat keine Art.
 * Trifft es danach eine gleiche Charge, werden beide eine. Ohne Bestand
 * gibt es keine Charge und damit kein Datum: false.
 */
export async function datum_setzen(q: Abfrage, vorratId: string, datum: Date | null): Promise<boolean> {
	const [z] = await q
		.select({ id: vorrat.id, menge: vorrat.menge, haltbarBis: vorrat.haltbarBis, geaendertAm: vorrat.geaendertAm })
		.from(vorrat)
		.where(eq(vorrat.id, vorratId))
		.for('update');
	if (!z) return false;
	await angleichen(q, z);
	const cs = await chargen_laden(q, vorratId);
	const [erste] = entnahme_reihenfolge(cs);
	if (!erste) return false;
	if (!gleicher_tag(erste.haltbarBis, datum)) {
		const m: Merkmale = { ...merkmale_von(erste), haltbarBis: datum, datumArt: null, nurMonat: false };
		const gleich = cs.find((c) => c.id !== erste.id && c.menge > 0 && gleiche_charge(c, m));
		if (gleich) {
			await menge_setzen(q, gleich, gleich.menge + erste.menge);
			await q.delete(vorratCharge).where(eq(vorratCharge.id, erste.id));
		} else {
			await q
				.update(vorratCharge)
				.set({ haltbarBis: datum, datumArt: null, nurMonat: false })
				.where(eq(vorratCharge.id, erste.id));
		}
	}
	await nachfuehren(q, vorratId);
	return true;
}

/**
 * Blatt „Vorrat ändern“ seit styr-intern #84: Datum, Art und „nur der Monat“ einer
 * Packung. Los und Seriennummer bleiben. Trifft es danach eine gleiche
 * Charge, werden beide eine (wie beim Einräumen). Ist nur der Monat
 * bekannt, gilt sein letzter Tag. Gibt false zurück, wenn es die Charge
 * an dieser Zeile nicht gibt.
 */
export async function merkmale_setzen(
	q: Abfrage,
	vorratId: string,
	chargeId: string,
	neu: Pick<Merkmale, 'haltbarBis' | 'datumArt' | 'nurMonat'>
): Promise<boolean> {
	const [z] = await q.select({ id: vorrat.id }).from(vorrat).where(eq(vorrat.id, vorratId)).for('update');
	if (!z) return false;
	const cs = await chargen_laden(q, vorratId);
	const c = cs.find((x) => x.id === chargeId);
	if (!c) return false;
	const haltbarBis = neu.haltbarBis && neu.nurMonat ? monatsende(neu.haltbarBis) : neu.haltbarBis;
	const m: Merkmale = {
		...merkmale_von(c),
		haltbarBis,
		datumArt: haltbarBis ? neu.datumArt : null,
		nurMonat: haltbarBis ? neu.nurMonat : false
	};
	const gleich = cs.find((x) => x.id !== c.id && x.menge > 0 && gleiche_charge(x, m));
	if (gleich) {
		await menge_setzen(q, gleich, gleich.menge + c.menge);
		await q.delete(vorratCharge).where(eq(vorratCharge.id, c.id));
	} else {
		await q
			.update(vorratCharge)
			.set({ haltbarBis: m.haltbarBis, datumArt: m.datumArt, nurMonat: m.nurMonat })
			.where(eq(vorratCharge.id, c.id));
	}
	await nachfuehren(q, vorratId);
	return true;
}

/** Letzter Tag des Monats, Mitternacht UTC – wie Tag 00 im Code (lib/gs1.ts). */
export const monatsende = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));

/** Hat die Zeile eine Charge mit diesen Merkmalen? Für die Wahl der Zeile beim Entnehmen. */
export async function hat_charge(q: Abfrage, vorratId: string, m: Merkmale): Promise<boolean> {
	const cs = await q
		.select()
		.from(vorratCharge)
		.where(and(eq(vorratCharge.vorratId, vorratId), sql`${vorratCharge.menge} > 0`))
		.orderBy(asc(vorratCharge.haltbarBis));
	const [erste] = entnahme_reihenfolge(cs, m);
	if (!erste) return false;
	return m.serie
		? erste.serie === m.serie
		: (!m.los || erste.los === m.los) && (!m.haltbarBis || gleicher_tag(erste.haltbarBis, m.haltbarBis));
}
