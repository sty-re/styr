/**
 * Gedächtnis des Essensplans (2026-12-04): wann ein Rezept zuletzt dran
 * war und was lange nicht mehr. Rein, ohne Server, damit es sich testen
 * lässt; die Abfrage steht in `lib/server/gedaechtnis.ts`.
 *
 * „Gekocht“ heißt: Das Rezept stand an einem Tag bis heute im Plan. Ein
 * Plan ist eine Absicht, kein Beleg – aber einen Haken „wirklich
 * gekocht“ pflegt niemand, und wer etwas nicht gekocht hat, nimmt es
 * aus dem Plan. Dieselbe Regel gilt seit Paket B auf der Rezeptseite
 * („zuletzt am …“).
 */

export type RezeptGedaechtnis = {
	id: string;
	titel: string;
	/** Letzter Plantag bis einschließlich heute, "JJJJ-MM-TT". */
	zuletzt: string | null;
	/** Nächster Plantag nach heute. */
	demnaechst: string | null;
};

const tag = (text: string) => {
	const [j, m, t] = text.split('-').map(Number);
	return Date.UTC(j, m - 1, t) / 86_400_000;
};

export const tage_zwischen = (von: string, bis: string) => Math.round(tag(bis) - tag(von));

/** "vor 3 Wochen" – grob genug, dass man es beim Planen auf einen Blick liest. */
export function wann_text(zuletzt: string | null, heute: string): string {
	if (!zuletzt) return 'noch nie';
	const n = tage_zwischen(zuletzt, heute);
	if (n <= 0) return 'heute';
	if (n === 1) return 'gestern';
	if (n < 14) return `vor ${n} Tagen`;
	if (n < 60) return `vor ${Math.round(n / 7)} Wochen`;
	if (n < 365) return `vor ${Math.round(n / 30)} Monaten`;
	return 'vor über einem Jahr';
}

/** Ab so vielen Tagen gilt ein Rezept als „lange nicht gegessen“. */
export const LANGE_NICHT_AB = 14;

/**
 * Vorschläge beim Planen: zuerst, was am längsten nicht dran war (aber
 * schon einmal), dann, was noch nie gekocht wurde. Was schon wieder
 * geplant ist, fällt heraus.
 */
export function lange_nicht(
	rezepte: RezeptGedaechtnis[],
	heute: string,
	anzahl = 4
): RezeptGedaechtnis[] {
	const frei = rezepte.filter((r) => !r.demnaechst);
	const lange = frei
		.filter((r) => r.zuletzt && tage_zwischen(r.zuletzt, heute) >= LANGE_NICHT_AB)
		.sort((a, b) => a.zuletzt!.localeCompare(b.zuletzt!));
	const nie = frei.filter((r) => !r.zuletzt);
	return [...lange, ...nie].slice(0, anzahl);
}
