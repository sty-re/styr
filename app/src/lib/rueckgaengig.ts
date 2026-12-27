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
import { absenden, ergebnis_setzen, neu_laden, netz_sicher } from './netz';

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
	return (hinaus) =>
		netz_sicher(was, async (eingang) => {
			const { result } = eingang;
			// Erst der Hinweis, dann das Nachladen: Gelöscht ist es schon, und „Rückgängig“ soll nicht auf das Netz warten.
			await ergebnis_setzen(eingang);
			danach?.();
			const zeilen = result.type === 'success' ? result.data?.geloescht : undefined;
			if (Array.isArray(zeilen) && zeilen.length > 0) {
				hinweis_zeigen({
					text: typeof text === 'function' ? text(zeilen.length) : text,
					rueckgaengig: zuruecknehmen(aktion, { zeilen: JSON.stringify(zeilen) }, was, hinaus.action.pathname)
				});
			}
			if (result.type === 'success') await neu_laden();
		})(hinaus);
}

/**
 * Was „Rückgängig“ im Hinweis tut. Der bleibt beim Seitenwechsel stehen, also
 * steht jetzt schon fest, auf welcher Seite es zurückgeht: Aus dem Vorrat
 * gelöscht und auf der Einkaufsliste zurückgeholt, landete es sonst als fremde
 * Zeile dort, und im Vorrat fehlte es (2026-12-27).
 */
export const zuruecknehmen =
	(aktion: string, felder: Record<string, string>, was: string, /** Etwa `/vorrat`. Beim Antworten ist vielleicht schon eine andere offen. */ seite: string) =>
	async (): Promise<void> =>
		void (await absenden(aktion, felder, was, seite));
