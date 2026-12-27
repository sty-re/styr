/**
 * Live-Abgleich, Seite des Browsers (2026-12-04). Gegenstück zu
 * lib/server/live.ts: hält den Ereigniskanal `/live` offen und lädt die
 * Seitendaten nach, sobald jemand anderes etwas geändert hat.
 *
 * Nie mitten in einer Handlung: Solange ein Dialog offen ist oder ein
 * Finger auf dem Glas liegt (Wischen, langes Drücken), wartet das
 * Nachladen, bis es vorbei ist. Ein fokussiertes Eingabefeld hält es
 * nicht auf – das angefangene Wort steht in eigenem Zustand der Seite
 * und übersteht das Nachladen, und wer gerade einträgt, soll die Zeilen
 * der anderen trotzdem sehen.
 *
 * Im Hintergrund wird der Kanal geschlossen (iOS kappt ihn dort ohnehin)
 * und beim Zurückkommen neu geöffnet. Jede Verbindung nach der ersten
 * lädt einmal nach: Was in der Lücke geändert wurde, kam nicht an.
 *
 * Die eigene Änderung kommt als Ereignis ebenfalls zurück und löst ein
 * zweites, überflüssiges Nachladen aus. Das ist gewollt einfach: Ein
 * Abgleich der Seitendaten kostet ein paar Kilobyte, eine Absenderkennung
 * durch jedes Formular zu reichen kostete Übersicht.
 *
 * `klopfen` gilt auf jeder Seite: Eine andere App möchte sich verbinden. Darum
 * kümmert sich components/Klopft.svelte im Rahmen, nicht die Seite.
 */
import { neu_laden } from './netz';
import { pfad } from './pfad';

type Bereich = 'liste' | 'vorrat' | 'kochen' | 'waage';

/** Ereignis am Fenster, wenn der Kanal `klopfen` meldet. */
export const ES_KLOPFT = 'styr:klopfen';

/** Mehrere Ereignisse kurz hintereinander („Aufräumen“, „Auf die Liste“) = ein Nachladen. */
const BUENDELN_MS = 300;
/** So oft wird nachgesehen, ob die Handlung vorbei ist. */
const WARTEN_MS = 800;

let finger_unten = 0;

function beschaeftigt() {
	return finger_unten > 0 || document.querySelector('dialog[open]') !== null;
}

/**
 * Öffnet den Kanal für `bereich`. Gibt die Abmeldung zurück (für onMount).
 * `nebenbei`: weitere Ereignisse, die nicht die Seite nachladen, sondern
 * etwas Eigenes tun (seit 2026-12-18 `waage`, lib/waage.svelte.ts).
 */
export function live_verbinden(bereich: Bereich, nebenbei: Partial<Record<Bereich, () => void>> = {}): () => void {
	if (typeof EventSource === 'undefined') return () => {};

	let quelle: EventSource | null = null;
	let verbindungen = 0;
	let zeitgeber: ReturnType<typeof setTimeout> | null = null;

	const nachladen = () => {
		if (zeitgeber) clearTimeout(zeitgeber);
		zeitgeber = setTimeout(function versuchen() {
			if (beschaeftigt()) {
				zeitgeber = setTimeout(versuchen, WARTEN_MS);
				return;
			}
			zeitgeber = null;
			// Ohne Netz nicht melden: Der Kanal kommt von selbst wieder.
			if (navigator.onLine !== false) void neu_laden();
		}, BUENDELN_MS);
	};

	const oeffnen = () => {
		if (quelle) return;
		quelle = new EventSource(pfad('/live'));
		quelle.addEventListener('open', () => {
			verbindungen += 1;
			if (verbindungen > 1) nachladen();
		});
		quelle.addEventListener(bereich, nachladen);
		quelle.addEventListener('klopfen', () => window.dispatchEvent(new Event(ES_KLOPFT)));
		for (const [b, fn] of Object.entries(nebenbei)) quelle.addEventListener(b, fn);
	};

	const schliessen = () => {
		quelle?.close();
		quelle = null;
	};

	const sichtbarkeit = () => {
		if (document.visibilityState === 'hidden') schliessen();
		else oeffnen();
	};

	const runter = (e: TouchEvent) => (finger_unten = e.touches.length);
	const hoch = (e: TouchEvent) => (finger_unten = e.touches.length);

	oeffnen();
	document.addEventListener('visibilitychange', sichtbarkeit);
	window.addEventListener('touchstart', runter, { passive: true });
	window.addEventListener('touchend', hoch, { passive: true });
	window.addEventListener('touchcancel', hoch, { passive: true });

	return () => {
		schliessen();
		if (zeitgeber) clearTimeout(zeitgeber);
		document.removeEventListener('visibilitychange', sichtbarkeit);
		window.removeEventListener('touchstart', runter);
		window.removeEventListener('touchend', hoch);
		window.removeEventListener('touchcancel', hoch);
	};
}
