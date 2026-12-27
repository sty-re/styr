/**
 * Ein Doppelklick gilt dem, was der erste Klick getroffen hat (2026-12-27).
 *
 * Verschwindet mit dem ersten eine Zeile, ein Abschnitt oder ein Blatt, liegt
 * unter dem zweiten etwas anderes: Er hakte die nächste Sache ab, buchte auf die
 * nächste Ware oder öffnete ein fremdes Blatt. Deshalb zählt er nur, wenn er
 * noch einmal dasselbe trifft. Hängt einmal am Fenster (routes/+layout.svelte).
 */

/** Länger liegen die beiden Hälften nicht auseinander. */
const HOECHSTENS_MS = 500;
/** Kürzer ist es derselbe Klick: Eine Beschriftung klickt gleich noch ihr Feld. */
const MINDESTENS_MS = 20;
/** Der zweite landet nie genau auf dem ersten. */
const DANEBEN_PX = 12;
const BEDIENBAR = 'a[href], button, input, select, textarea, label, summary, [role="button"], [role="checkbox"], [role="menuitem"], [role="option"], [role="radio"], [role="switch"]';

let zuletzt: { was: Element; x: number; y: number; um: number } | null = null;

export function doppelklick(e: MouseEvent): void {
	// Enter und Leertaste klicken auch, aber ohne Zeiger.
	if (e.detail === 0) return;
	const seit = zuletzt ? e.timeStamp - zuletzt.um : Infinity;
	if (seit < MINDESTENS_MS) return;
	const was = (e.target as Element | null)?.closest?.(BEDIENBAR) ?? null;
	if (zuletzt && was && seit < HOECHSTENS_MS && Math.hypot(e.clientX - zuletzt.x, e.clientY - zuletzt.y) < DANEBEN_PX && !was.contains(zuletzt.was) && !zuletzt.was.contains(was)) {
		e.preventDefault();
		e.stopImmediatePropagation();
		// Wer dreimal klickt, ist noch dabei.
		zuletzt.um = e.timeStamp;
		return;
	}
	zuletzt = was && { was, x: e.clientX, y: e.clientY, um: e.timeStamp };
}
