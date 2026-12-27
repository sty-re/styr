/**
 * Was die Seite ändert, wenn jemand ein Feld verlässt, wartet, bis der Tipp zu
 * Ende ist (2026-12-27). Sonst rutschen zwischen Drücken und Loslassen die
 * Knöpfe, und der Klick trifft ins Leere: Mit der Maus verliert das Feld den
 * Fokus schon beim Drücken.
 */
let gedrueckt = false;
let wartend: (() => void)[] = [];

function losgelassen() {
	gedrueckt = false;
	for (const tun of wartend.splice(0)) setTimeout(tun);
}

if (typeof window !== 'undefined') {
	addEventListener('pointerdown', (e) => (gedrueckt = e.button === 0), true);
	addEventListener('pointerup', losgelassen, true);
	addEventListener('pointercancel', losgelassen, true);
}

export function nach_dem_tipp(tun: () => void): void {
	if (gedrueckt) wartend.push(tun);
	else setTimeout(tun);
}

/**
 * Ein Feld mit einer Zahl ist beim Antippen ganz markiert, Tippen ersetzt sie.
 * Safari setzt beim Loslassen den Cursor und hebt das wieder auf: Aus 180 und
 * „200“ wurden 180200.
 */
export function ganz_markieren(e: FocusEvent & { currentTarget: HTMLInputElement }): void {
	const feld = e.currentTarget;
	const wert = feld.value;
	feld.select();
	// Hat jemand schon getippt, bleibt der Cursor: Sonst ersetzte die zweite Ziffer die erste.
	nach_dem_tipp(() => document.activeElement === feld && feld.value === wert && feld.select());
}
