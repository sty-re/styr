/**
 * Die Packungen im Vorrat mit und ohne Datum (2026-12-18, styr-intern #86).
 * Was daraus folgt, rechnet lib/bald.ts.
 */
import { eq, gt } from 'drizzle-orm';
import { db } from './db';
import { lebensmittel, vorrat, vorratCharge } from './db/schema';
import type { Packung } from '#lib/bald';
import type { DatumArt } from '#lib/haltbarkeit';
import type { Abfrage } from './vorrat';

export type Packungen = {
	/** Packungen mit Datum. */
	mit_datum: Packung[];
	/** Bestand ohne Datum je Lebensmittel und Einheit. */
	ohne_datum: { lebensmittelId: string; einheit: string; menge: number }[];
};

/**
 * Liest die Chargen, mit derselben Regel wie `angleichen()` in
 * chargen.ts für Zeilen, deren Chargen nicht zur Menge passen (Zeilen von
 * vor der Migration, Testdaten): Eine Zeile ganz ohne Chargen ist eine
 * Packung mit ihrem eigenen Datum, ein Rest ohne Charge zählt ohne Datum.
 * Geschrieben wird hier nichts.
 */
export async function packungen_lesen(q: Abfrage = db): Promise<Packungen> {
	const [zeilen, chargen] = await Promise.all([
		q
			.select({
				id: vorrat.id,
				lebensmittelId: vorrat.lebensmittelId,
				name: lebensmittel.name,
				einheit: vorrat.einheit,
				menge: vorrat.menge,
				bis: vorrat.haltbarBis
			})
			.from(vorrat)
			.innerJoin(lebensmittel, eq(lebensmittel.id, vorrat.lebensmittelId))
			.where(gt(vorrat.menge, 0)),
		q
			.select({
				vorratId: vorratCharge.vorratId,
				menge: vorratCharge.menge,
				bis: vorratCharge.haltbarBis,
				art: vorratCharge.datumArt,
				nurMonat: vorratCharge.nurMonat
			})
			.from(vorratCharge)
			.where(gt(vorratCharge.menge, 0))
	]);

	const mit_datum: Packung[] = [];
	const ohne_datum: Packungen['ohne_datum'] = [];
	const ohne = (z: (typeof zeilen)[number], menge: number) => {
		const da = ohne_datum.find((o) => o.lebensmittelId === z.lebensmittelId && o.einheit === z.einheit);
		if (da) da.menge += menge;
		else ohne_datum.push({ lebensmittelId: z.lebensmittelId, einheit: z.einheit, menge });
	};
	for (const z of zeilen) {
		const eigene = chargen.filter((c) => c.vorratId === z.id);
		const basis = { lebensmittelId: z.lebensmittelId, name: z.name, einheit: z.einheit };
		if (eigene.length === 0) {
			if (z.bis) mit_datum.push({ ...basis, menge: z.menge, bis: z.bis, art: null, nurMonat: false });
			else ohne(z, z.menge);
			continue;
		}
		for (const c of eigene) {
			if (c.bis) {
				const art: DatumArt | null = c.art === 'mhd' || c.art === 'verbrauch' ? c.art : null;
				mit_datum.push({ ...basis, menge: c.menge, bis: c.bis, art, nurMonat: c.nurMonat });
			} else ohne(z, c.menge);
		}
		const rest = Math.round((z.menge - eigene.reduce((s, c) => s + c.menge, 0)) * 1000) / 1000;
		if (rest > 0) ohne(z, rest);
	}
	return { mit_datum, ohne_datum };
}
