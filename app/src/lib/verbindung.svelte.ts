/**
 * Wie steht es um die Verbindung? (2026-12-05, Offline-Mittelweg)
 *
 * Drei Fälle, alle mit „Stand HH:MM“ (Verbindung.svelte):
 * - `offline`: das Gerät meldet kein Netz.
 * - `getrennt`: Das Gerät hält sich für online, erreicht Styr aber seit ein
 *   paar Sekunden nicht (lib/leitung.ts). Was dasteht, ändert sich dann nicht
 *   mehr, auch wenn zu Hause jemand etwas einträgt.
 * - `zwischenspeicher`: Die Seite kam aus dem Speicher des Service
 *   Workers, weil der Server nicht antwortete. Dann steht die Zeit der
 *   gemerkten Liste am `<html>` (service-worker.ts). Sobald Daten wieder
 *   frisch geladen sind, gilt sie nicht mehr.
 */
import { page } from '$app/state';
import { live_starten } from './live';
import { neu_laden } from './netz';
import { nachsenden } from './warteschlange.svelte';

export const verbindung = $state({
	offline: false,
	getrennt: false,
	/** ISO-Zeit der gemerkten Liste, wenn die Seite aus dem Speicher kam. */
	zwischenspeicher: null as string | null,
	/** `page.data.stand` der gemerkten Seite: Steht ein anderer da, ist sie abgelöst. */
	gemerkter_stand: 0
});

/** Die Seite kam nicht, deshalb steht da, was dort um diese Zeit stand (lib/seitenwechsel.ts). Gilt, solange es dieselben Daten sind. `raw`, sonst wären es für Svelte nie dieselben. */
let vorhin = $state.raw<{ um: Date; daten: unknown } | null>(null);
export const steht_von_vorhin = (um: Date) => void (vorhin = { um, daten: page.data });

/** Steht noch die Seite aus dem Speicher da? */
export const aus_dem_speicher = () => verbindung.zwischenspeicher !== null && page.data.stand === verbindung.gemerkter_stand;

/** Von wann ist, was gerade dasteht? */
export function stand(): Date | null {
	if (vorhin?.daten === page.data) return vorhin.um;
	const roh = aus_dem_speicher() ? verbindung.zwischenspeicher : (page.data.stand as number | undefined);
	return roh ? new Date(roh) : null;
}

/** Im Layout einmal starten. Gibt die Aufräumfunktion zurück. */
export function verbindung_beobachten(): () => void {
	verbindung.offline = navigator.onLine === false;
	verbindung.zwischenspeicher = document.documentElement.dataset.zwischenspeicher || null;
	verbindung.gemerkter_stand = (page.data.stand as number | undefined) ?? 0;

	const frisch = () => void (aus_dem_speicher() && !verbindung.offline && neu_laden());
	const wieder_da = () => {
		verbindung.offline = false;
		void nachsenden();
		frisch();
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
	const live_zu = live_starten((steht) => {
		// Steht die Leitung wieder, geht auch, was wartet.
		if (steht && verbindung.getrennt) void nachsenden();
		verbindung.getrennt = !steht;
	});
	// Bei zähem Netz kommt kein „online“-Ereignis: alle 20 s still nachfragen.
	const uhr = setInterval(() => {
		void nachsenden();
		frisch();
	}, 20_000);
	void nachsenden();
	frisch();

	return () => {
		window.removeEventListener('online', wieder_da);
		window.removeEventListener('offline', weg);
		document.removeEventListener('visibilitychange', sichtbar);
		live_zu();
		clearInterval(uhr);
	};
}

/** Den Service Worker bitten, die Liste frisch zu merken. */
export function liste_merken_lassen() {
	navigator.serviceWorker?.controller?.postMessage('liste_merken');
}
