import { seite_davor } from '#lib/seite_davor';
import { ohne_basis } from '#lib/pfad';

/**
 * Wo man herkam (2026-12-04, Paket B, Gedanke aus der Torterei).
 *
 * `vorige`: die Seite davor im Verlauf. Der Zurück-Knopf ("‹ Rezepte") geht per
 * `history.back()` dorthin, wenn sie die Übersicht ist – dann steht die
 * Liste wieder an derselben Stelle. Sonst (direkt geöffnet, aus einer
 * Mitteilung) führt er per Link an die Übersicht.
 *
 * Einen Stapel je Tab gibt es bewusst nicht mehr: Ein Tipp auf einen Tab
 * führt immer an den Anfang des Bereichs (+layout.svelte, wie die
 * Torterei seit 2026-11-29).
 */
export const verlauf = $state<{ vorige: string | null }>({ vorige: null });

/** Nach jeder Navigation (Layout, afterNavigate). */
export function merken(von: URL | null) {
	const roh = seite_davor(von);
	verlauf.vorige = roh ? ohne_basis(roh) : null;
}
