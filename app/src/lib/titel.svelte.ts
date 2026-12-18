/**
 * Großer Titel und schmale Leiste (2026-12-05).
 *
 * toolbars.md: Der große Titel geht beim Scrollen in einen normalen
 * Titel über und kommt oben wieder. status-bars.md: Inhalt unter der
 * Statusleiste gehört hinter einen unscharfen Rand, sonst läuft er
 * ungeschützt unter Uhrzeit und Akku durch.
 *
 * `Seitenkopf.svelte` misst, ob sein großer Titel schon unter der Leiste
 * verschwunden ist, und schreibt es hierher. Die Leiste selbst zeichnet
 * entweder der Seitenkopf (Bereiche) oder `ZurueckLeiste.svelte`
 * (Unterseiten) – nie beide.
 */
export const titelzustand = $state({
	/** Der Text für die schmale Leiste. */
	titel: '',
	/** Der große Titel ist unter der Leiste verschwunden. */
	kompakt: false,
	/** Es ist überhaupt etwas gescrollt (Rand hinter der Statusleiste). */
	gescrollt: false,
	/** Die Seite hat eine ZurueckLeiste; die trägt dann den Titel. */
	hat_leiste: false
});
