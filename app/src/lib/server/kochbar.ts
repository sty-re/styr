/**
 * "Was kann ich mit dem kochen, was da ist?"
 *
 * Haelt jedes Rezept gegen den Vorrat und sortiert nach dem, was noch
 * fehlt. Dieselbe Regel wie im Essensplan (`essensplan.ts`):
 *
 * - gleiche Einheit und genug da → `da`
 * - gleiche Einheit, aber zu wenig → `knapp`
 * - gar nichts da → `fehlt`
 * - nur in anderer Einheit da → `unklar` (Styr rechnet nichts um)
 *
 * `unklar` verhindert **nicht**, dass ein Rezept als machbar gilt: Wer
 * "1 Packung Mehl" im Schrank hat, kann sehr wohl 500 g davon
 * nehmen. Styr sagt es dazu und ueberlaesst die Entscheidung dem
 * Menschen. Zutaten ohne Lebensmittel (Freitext) zaehlen nicht mit –
 * Styr kann sie nicht gegen den Vorrat halten.
 *
 * **Bald ablaufend** (styr-intern #86, 2026-12-18): Rezepte, die etwas verbrauchen,
 * das heute bis in drei Tagen abläuft, rücken in ihrem Abschnitt nach
 * vorn, das früheste zuerst (`bald`, lib/bald.ts).
 */
import { eq } from 'drizzle-orm';
import { db } from './db';
import { lebensmittel, rezept, rezeptZutat, vorrat } from './db/schema';
import { einheit_grundform, gleiche_einheit } from '#lib/menge';
import { bald_je_lebensmittel, type Packung } from '#lib/bald';
import { packungen_lesen } from './bald';

export type Zustand = 'da' | 'knapp' | 'fehlt' | 'unklar';

export type ZutatStand = {
	name: string;
	menge: number | null;
	einheit: string | null;
	zustand: Zustand;
};

export type Kochbar = {
	rezeptId: string;
	titel: string;
	/** Zutaten, die sich gegen den Vorrat halten lassen. */
	gezaehlt: number;
	/** Alles da (`unklar` darf sein). */
	machbar: boolean;
	/** `fehlt` und `knapp`. */
	fehlt: ZutatStand[];
	unklar: ZutatStand[];
	/** Zutaten im Vorrat, die bald ablaufen (styr-intern #86), früheste zuerst. */
	bald: Packung[];
};

export type ZutatZeile = {
	lebensmittelId: string | null;
	name: string | null;
	menge: number | null;
	einheit: string | null;
};

/** Vorrat je Lebensmittel, nach Einheit zusammengezaehlt. */
export type Bestand = Map<string, { einheit: string; menge: number }[]>;

export function bestand_bilden(
	zeilen: { lebensmittelId: string; einheit: string; menge: number }[]
): Bestand {
	const b: Bestand = new Map();
	for (const z of zeilen) {
		if (!(z.menge > 0)) continue; // Eine leere Zeile ist kein Vorrat.
		const liste = b.get(z.lebensmittelId) ?? [];
		const gleiche = liste.find((x) => gleiche_einheit(x.einheit, z.einheit));
		if (gleiche) gleiche.menge += z.menge;
		else liste.push({ einheit: einheit_grundform(z.einheit), menge: z.menge });
		b.set(z.lebensmittelId, liste);
	}
	return b;
}

export function zustand_von(z: ZutatZeile, bestand: Bestand): Zustand {
	const vorhanden = bestand.get(z.lebensmittelId ?? '') ?? [];
	if (vorhanden.length === 0) return 'fehlt';
	const passend = vorhanden.find((v) => z.einheit === null || gleiche_einheit(v.einheit, z.einheit));
	if (!passend) return 'unklar';
	if (z.menge === null) return 'da';
	return passend.menge >= z.menge ? 'da' : 'knapp';
}

export function bewerten(
	r: { id: string; titel: string },
	zutaten: ZutatZeile[],
	bestand: Bestand,
	/** Je Lebensmittel die Packung, die als nächste abläuft (`bald_je_lebensmittel()`). */
	bald_je: Map<string, Packung> = new Map()
): Kochbar | null {
	const mitLebensmittel = zutaten.filter((z) => z.lebensmittelId);
	// Ein Rezept ohne pruefbare Zutat hat nichts zu sagen.
	if (mitLebensmittel.length === 0) return null;

	const fehlt: ZutatStand[] = [];
	const unklar: ZutatStand[] = [];
	for (const z of mitLebensmittel) {
		const zustand = zustand_von(z, bestand);
		const stand = { name: z.name ?? '?', menge: z.menge, einheit: z.einheit, zustand };
		if (zustand === 'fehlt' || zustand === 'knapp') fehlt.push(stand);
		else if (zustand === 'unklar') unklar.push(stand);
	}

	return {
		rezeptId: r.id,
		titel: r.titel,
		gezaehlt: mitLebensmittel.length,
		machbar: fehlt.length === 0,
		fehlt,
		unklar,
		bald: [...new Set(mitLebensmittel.map((z) => z.lebensmittelId!))]
			.map((id) => bald_je.get(id))
			.filter((p): p is Packung => p !== undefined)
			.sort((a, b) => new Date(a.bis).getTime() - new Date(b.bis).getTime())
	};
}

/** Wann das Früheste abläuft, das ein Rezept verbraucht; ohne: ganz hinten. */
const bald_rang = (k: Kochbar) => (k.bald[0] ? new Date(k.bald[0].bis).getTime() : Infinity);

/** Machbare zuerst, darin was bald Ablaufendes verbraucht (styr-intern #86), dann die mit den wenigsten Luecken. */
export function sortieren(liste: Kochbar[]): Kochbar[] {
	return [...liste].sort(
		(a, b) =>
			Number(b.machbar) - Number(a.machbar) ||
			(bald_rang(a) === bald_rang(b) ? 0 : bald_rang(a) < bald_rang(b) ? -1 : 1) ||
			a.fehlt.length - b.fehlt.length ||
			a.unklar.length - b.unklar.length ||
			a.titel.localeCompare(b.titel, 'de')
	);
}

export async function kochbare_rezepte(jetzt = new Date()): Promise<Kochbar[]> {
	const rezepte = await db.select({ id: rezept.id, titel: rezept.titel }).from(rezept);

	const zutaten = await db
		.select({
			rezeptId: rezeptZutat.rezeptId,
			lebensmittelId: rezeptZutat.lebensmittelId,
			name: lebensmittel.name,
			menge: rezeptZutat.menge,
			einheit: rezeptZutat.einheit
		})
		.from(rezeptZutat)
		.leftJoin(lebensmittel, eq(lebensmittel.id, rezeptZutat.lebensmittelId));

	const bestand = bestand_bilden(
		(
			await db
				.select({
					lebensmittelId: vorrat.lebensmittelId,
					einheit: vorrat.einheit,
					menge: vorrat.menge
				})
				.from(vorrat)
		).map((v) => ({ ...v, menge: Number(v.menge) }))
	);

	const bald_je = bald_je_lebensmittel((await packungen_lesen()).mit_datum, jetzt);

	const ergebnis: Kochbar[] = [];
	for (const r of rezepte) {
		const k = bewerten(
			r,
			zutaten.filter((z) => z.rezeptId === r.id),
			bestand,
			bald_je
		);
		if (k) ergebnis.push(k);
	}
	return sortieren(ergebnis);
}
