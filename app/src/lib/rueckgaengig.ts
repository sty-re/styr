/**
 * Die Seite des Browsers zu lib/server/rueckgaengig.ts (2026-12-04).
 *
 * `geloescht_melden` ist ein `use:enhance`-Rückruf für die
 * Löschformulare: Nach dem Löschen steht unten "„Milch“ gelöscht ·
 * Rückgängig". Ohne Netz bleibt alles, wie es war, und der Hinweis sagt
 * das.
 */
import type { SubmitFunction } from '$app/forms';
import { hinweis_zeigen } from './hinweis.svelte';
import { absenden, am_netz, keine_verbindung } from './netz';

/**
 * `text` steht im Hinweis ("„Milch“ gelöscht"), `was` im Fall ohne Netz
 * ("„Milch“" ist unverändert).
 */
export function geloescht_melden(
	/** Fester Text oder aus der Zahl der gelöschten Zeilen gebaut (styr-intern #7). */
	text: string | ((anzahl: number) => string),
	was: string,
	aktion = 'wiederherstellen',
	/** Läuft nach dem Löschen, etwa um eine aufgeklappte Zeile zu schließen. */
	danach?: () => void
): SubmitFunction {
	return () =>
		async ({ result, update }) => {
			if (result.type === 'error' && am_netz(result.error)) {
				keine_verbindung(was);
				return;
			}
			await update();
			danach?.();
			const zeilen = result.type === 'success' ? result.data?.geloescht : undefined;
			if (Array.isArray(zeilen) && zeilen.length > 0) {
				hinweis_zeigen({
					text: typeof text === 'function' ? text(zeilen.length) : text,
					rueckgaengig: async () => {
						await absenden(aktion, { zeilen: JSON.stringify(zeilen) }, was);
					}
				});
			}
		};
}
