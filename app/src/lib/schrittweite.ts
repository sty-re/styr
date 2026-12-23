/**
 * Plus und Minus an den großen Zahlen des Rezepteditors (2026-12-23): Wie
 * weit springt ein Tipp? So weit, wie man auch abmisst, und immer auf
 * runde Werte: Von 230 g geht es auf 250.
 */
const runden = (x: number) => Number(x.toFixed(3));

/** Der nächste runde Wert. Unter dem kleinsten Schritt ist Schluss: null. */
function springen(wert: number | null, richtung: 1 | -1, weite: (w: number) => number, anfang: number): number | null {
	if (wert === null) return richtung === 1 ? anfang : null;
	// Abwärts zählt die Weite des Bereichs darunter: von 100 auf 90, nicht auf 50.
	const w = weite(richtung === 1 ? wert : wert - 1e-6);
	const n = richtung === 1 ? Math.floor(runden(wert / w)) + 1 : Math.ceil(runden(wert / w)) - 1;
	return n <= 0 ? null : runden(n * w);
}

export function menge_weiter(einheit: string | null) {
	const e = (einheit ?? '').toLowerCase();
	const [weite, anfang]: [(w: number) => number, number] =
		e === 'g' || e === 'ml'
			? [(w) => (w < 10 ? 1 : w < 100 ? 10 : w < 500 ? 50 : 100), 100]
			: e === 'kg' || e === 'l'
				? [(w) => (w < 1 ? 0.1 : 0.25), 1]
				: e === 'cl' || e === 'dl'
					? [() => 1, 1]
					: [(w) => (w < 1 ? 0.25 : w < 3 ? 0.5 : 1), 1];
	return (wert: number | null, richtung: 1 | -1) => springen(wert, richtung, weite, anfang);
}

export const zeit_weiter = (einheit: 's' | 'min' | 'std') => (wert: number | null, richtung: 1 | -1) =>
	springen(wert, richtung, (w) => (einheit === 'std' ? 0.5 : einheit === 's' ? 10 : w < 10 ? 1 : w < 60 ? 5 : 15), einheit === 'std' ? 1 : einheit === 's' ? 30 : 10);

export const grad_weiter = (wert: number | null, richtung: 1 | -1) => {
	const n = springen(wert, richtung, () => 10, 180);
	return n === null ? null : Math.min(n, 300);
};

export const anteil_weiter = (wert: number | null, richtung: 1 | -1) => springen(wert, richtung, (w) => (w < 1 ? 0.25 : 0.5), 1) ?? 0.25;

/** 2700 → 45 Minuten. Die größte Einheit, in der es eine kurze Zahl bleibt. */
export function zeit_zerlegen(s: number | null): { zahl: number | null; einheit: 's' | 'min' | 'std' } {
	if (s === null) return { zahl: null, einheit: 'min' };
	if (s % 60 !== 0) return { zahl: s, einheit: 's' };
	return s >= 7200 && s % 1800 === 0 ? { zahl: s / 3600, einheit: 'std' } : { zahl: s / 60, einheit: 'min' };
}
export const ZEIT_FAKTOR = { s: 1, min: 60, std: 3600 } as const;
