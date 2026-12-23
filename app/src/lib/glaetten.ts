/**
 * Gemessenes glätten (2026-12-23), nach dem Aufnehmen: Aus 503 g werden
 * 500 g, aus 47:30 werden 45 Minuten. Genommen wird die rundeste Zahl, die
 * nah genug liegt. Wo keine liegt, bleibt das Gemessene: 7 g Salz sind
 * keine 5 g, und aus 23 g Hefe werden keine 25.
 */

/** Der größte Schritt, auf dessen Vielfachem etwas nah genug an `x` liegt. */
function rund(x: number, schritte: readonly number[], hoechstens: number): number {
	for (const s of schritte) {
		const n = Math.round(x / s) * s;
		if (n > 0 && Math.abs(n - x) <= hoechstens) return n;
	}
	return x;
}

/** Gramm (oder Milliliter). */
export function menge_glaetten(g: number): number {
	if (!(g > 0)) return g;
	const abstand = g * (g < 100 ? 0.05 : 0.03);
	// 125 und 175 sind übliche Mengen, 325 nicht.
	const schritte = g < 200 ? [100, 50, 25, 10, 5, 1] : [1000, 500, 250, 100, 50, 10, 5, 1];
	const n = rund(g, schritte, Math.max(abstand, g >= 5 ? 0.5 : 0.05));
	return Number(n.toFixed(1));
}

/** Kürzer hat niemand auf die Uhr gesehen: Der Schritt bekommt keine Zeit. */
export const OHNE_ZEIT_S = 20;

/** Sekunden. null heißt: zu kurz, um eine Zeit hinzuschreiben. */
export function zeit_glaetten(s: number): number | null {
	if (s < OHNE_ZEIT_S) return null;
	if (s < 100) return Math.round(s / 10) * 10;
	const n = rund(s, [3600, 1800, 900, 600, 300, 60], s * 0.06);
	return n === s ? Math.max(60, Math.round(s / 60) * 60) : n;
}
