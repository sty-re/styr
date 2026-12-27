/**
 * Live-Abgleich, Seite des Browsers (2026-12-04). Gegenstück zu
 * lib/server/live.ts: Die App hält **eine** Leitung zu `/live` offen
 * (lib/leitung.ts, gestartet im Rahmen), und jede Seite sagt, was sie davon
 * angeht. Hat jemand anderes etwas geändert, lädt sie ihre Daten nach.
 *
 * Nie mitten in einer Handlung: Solange ein Dialog offen ist oder ein
 * Finger auf dem Glas liegt (Wischen, langes Drücken), wartet das
 * Nachladen, bis es vorbei ist. Ein fokussiertes Eingabefeld hält es
 * nicht auf – das angefangene Wort steht in eigenem Zustand der Seite
 * und übersteht das Nachladen, und wer gerade einträgt, soll die Zeilen
 * der anderen trotzdem sehen.
 *
 * Was geschah, während die Leitung weg war oder die Seite noch lud, meldet
 * niemand nach. Deshalb sagt der Server beim Verbinden, wann sich was
 * zuletzt geändert hat, und die Seite vergleicht das mit ihren Daten
 * (`page.data.stand`). So lädt sie nach einer Lücke genau dann, wenn es nötig
 * ist, auch gleich nach dem Öffnen.
 *
 * Die eigene Änderung kommt als Ereignis ebenfalls zurück und löst ein
 * zweites, überflüssiges Nachladen aus. Das ist gewollt einfach: Ein
 * Abgleich der Seitendaten kostet ein paar Kilobyte, eine Absenderkennung
 * durch jedes Formular zu reichen kostete Übersicht.
 *
 * `klopfen` gilt auf jeder Seite: Eine andere App möchte sich verbinden. Darum
 * kümmert sich components/Klopft.svelte im Rahmen, nicht die Seite.
 */
import { page } from '$app/state';
import { leitung } from './leitung';
import { neu_laden } from './netz';
import { pfad } from './pfad';
import { heute_als_text } from './termine';

const BEREICHE = ['liste', 'vorrat', 'kochen', 'essensplan', 'rezepte', 'waage', 'aufnahme', 'klopfen'] as const;
export type Bereich = (typeof BEREICHE)[number];

/** Ereignis am Fenster, wenn der Kanal `klopfen` meldet. */
export const ES_KLOPFT = 'styr:klopfen';

/** Mehrere Ereignisse kurz hintereinander („Aufräumen“, „Auf die Liste“) = ein Nachladen. */
const BUENDELN_MS = 300;
/** So oft wird nachgesehen, ob die Handlung vorbei ist. */
const WARTEN_MS = 800;
/** Kam kurz vor dem Öffnen einer Seite noch eine Meldung, wissen ihre Daten vielleicht nichts davon. */
const EBEN_MS = 10_000;

/* ---- Wer zuhört ---- */

type Zuhoerer = { bereiche: Partial<Record<Bereich, () => void>>; verbunden?: () => void };
const zuhoerer = new Set<Zuhoerer>();
/** Wann eine Meldung zuletzt ankam, je Bereich. */
const zuletzt = new Map<string, number>();
let steht = false;

/**
 * Hört auf einzelne Bereiche. `verbunden` läuft, sobald die Leitung steht, und
 * nach jeder Lücke wieder: Dann ist vielleicht etwas an einem vorbeigegangen.
 * Gibt die Abmeldung zurück (für onMount).
 */
export function hoeren(z: Zuhoerer): () => void {
	zuhoerer.add(z);
	if (steht && z.verbunden) queueMicrotask(() => zuhoerer.has(z) && z.verbunden?.());
	return () => void zuhoerer.delete(z);
}

function weitersagen(art: string) {
	zuletzt.set(art, Date.now());
	if (art === 'klopfen') window.dispatchEvent(new Event(ES_KLOPFT));
	for (const z of [...zuhoerer]) z.bereiche[art as Bereich]?.();
}

/** Einmal im Rahmen. `schild`: ob die Leitung steht, für „Ohne Verbindung“. Gibt das Aufräumen zurück. */
export function live_starten(schild: (steht: boolean) => void): () => void {
	let tag = heute_als_text();
	/** „Heute“ und „morgen“ auf der Seite gelten nicht mehr. */
	const neuer_tag = () => {
		const heute = heute_als_text();
		if (heute === tag) return;
		tag = heute;
		nachladen();
	};
	const zu = leitung({
		adresse: pfad('/live'),
		arten: BEREICHE,
		ereignis: weitersagen,
		verbunden: (stand) => {
			steht = true;
			const meiner = (page.data.stand as number | undefined) ?? 0;
			for (const art of BEREICHE) if (art !== 'klopfen' && Math.max(stand.seit ?? 0, stand[art] ?? 0) > meiner) weitersagen(art);
			for (const z of [...zuhoerer]) z.verbunden?.();
			neuer_tag();
		},
		puls: neuer_tag,
		steht: (ja) => {
			if (!ja) steht = false;
			schild(ja);
		},
		// Die Daten zu holen führt zur Anmeldung.
		abgemeldet: () => void neu_laden()
	});
	return () => {
		steht = false;
		zu();
	};
}

/* ---- Nachladen, aber nie mitten in einer Handlung ---- */

let finger_unten = 0;
if (typeof window !== 'undefined') {
	const zaehlen = (e: TouchEvent) => void (finger_unten = e.touches.length);
	for (const art of ['touchstart', 'touchend', 'touchcancel'] as const) window.addEventListener(art, zaehlen, { passive: true, capture: true });
	// Verschwindet die Zeile unter dem Finger, kommt ihr `touchend` hier nicht mehr an. `pointerup` schon, und immer davor.
	window.addEventListener('pointerup', (e) => void (e.pointerType === 'touch' && finger_unten && finger_unten--), { passive: true, capture: true });
	// Ging die App unter dem Finger zu, meldet niemand mehr das Loslassen.
	document.addEventListener('visibilitychange', () => void (finger_unten = 0));
}

const beschaeftigt = () => finger_unten > 0 || document.querySelector('dialog[open]') !== null;

let zeitgeber: ReturnType<typeof setTimeout> | undefined;

/** Lädt gleich nach, gebündelt, und wartet, solange jemand mitten in etwas ist. */
export function nachladen(): void {
	clearTimeout(zeitgeber);
	zeitgeber = setTimeout(function versuchen() {
		if (beschaeftigt()) zeitgeber = setTimeout(versuchen, WARTEN_MS);
		else void neu_laden();
	}, BUENDELN_MS);
}

/**
 * Hält die Seite auf dem Stand des Bereichs. Gibt die Abmeldung zurück (für onMount).
 * `nebenbei`: weitere Ereignisse, die nicht die Seite nachladen, sondern
 * etwas Eigenes tun (seit 2026-12-18 `waage`, lib/waage.svelte.ts).
 */
export function live_verbinden(bereich: Bereich | Bereich[], nebenbei: Partial<Record<Bereich, () => void>> = {}): () => void {
	const meine = [bereich].flat();
	if (meine.some((b) => Date.now() - (zuletzt.get(b) ?? 0) < EBEN_MS)) nachladen();
	return hoeren({ bereiche: { ...Object.fromEntries(meine.map((b) => [b, nachladen])), ...nebenbei } });
}
