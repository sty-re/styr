/**
 * Wie steht es um die Verbindung? (2026-12-05, Offline-Mittelweg)
 *
 * Zwei Fälle, beide mit „Stand HH:MM“ (Verbindung.svelte):
 * - `offline`: das Gerät meldet kein Netz.
 * - `zwischenspeicher`: Die Seite kam aus dem Speicher des Service
 *   Workers, weil der Server nicht antwortete. Dann steht die Zeit der
 *   gemerkten Liste am `<html>` (service-worker.ts). Das kann auch bei
 *   „Netz da, aber zäh“ passieren – das Gerät hält sich dann für online.
 *
 * Sobald Daten wieder frisch geladen sind, verschwindet die Marke.
 */
import { refreshAll } from '$app/navigation';
import { nachsenden } from './warteschlange.svelte';

export const verbindung = $state({
	offline: false,
	/** ISO-Zeit der gemerkten Liste, wenn die Seite aus dem Speicher kam. */
	zwischenspeicher: null as string | null
});

/** Still versuchen, frische Daten zu holen; bei Erfolg Marke weg. */
async function auffrischen() {
	if (!verbindung.zwischenspeicher || verbindung.offline) return;
	try {
		await refreshAll();
		verbindung.zwischenspeicher = null;
		delete document.documentElement.dataset.zwischenspeicher;
	} catch {
		// weiter warten
	}
}

/** Im Layout einmal starten. Gibt die Aufräumfunktion zurück. */
export function verbindung_beobachten(): () => void {
	verbindung.offline = navigator.onLine === false;
	verbindung.zwischenspeicher = document.documentElement.dataset.zwischenspeicher || null;

	const wieder_da = () => {
		verbindung.offline = false;
		void nachsenden();
		void auffrischen();
	};
	const weg = () => (verbindung.offline = true);
	/* Zurück im Vordergrund: Das Gerät fragen, nicht annehmen. Vorher galt
	   jede Rückkehr als „wieder da“, das Schild verschwand, obwohl das
	   Netz fehlte (styr-intern #43). Ein verpasstes „offline“ holt das nach. */
	const sichtbar = () => {
		if (document.visibilityState !== 'visible') return;
		if (navigator.onLine === false) weg();
		else wieder_da();
	};

	window.addEventListener('online', wieder_da);
	window.addEventListener('offline', weg);
	document.addEventListener('visibilitychange', sichtbar);
	// Bei zähem Netz kommt kein „online“-Ereignis: alle 20 s still nachfragen.
	const uhr = setInterval(() => {
		void nachsenden();
		void auffrischen();
	}, 20_000);
	void nachsenden();

	return () => {
		window.removeEventListener('online', wieder_da);
		window.removeEventListener('offline', weg);
		document.removeEventListener('visibilitychange', sichtbar);
		clearInterval(uhr);
	};
}

/** Den Service Worker bitten, die Liste frisch zu merken. */
export function liste_merken_lassen() {
	navigator.serviceWorker?.controller?.postMessage('liste_merken');
}
