/**
 * Lebenszeichen der Scanstation (2026-12-06, styr-intern #75), Seite des
 * Browsers.
 *
 * Die Station an der Wand ruft alle `LEBENSZEICHEN_MS`
 * `/vorrat/station/lebenszeichen` auf. Dabei passiert zweierlei:
 *
 * - **Zuletzt gesehen.** Der Hook trägt bei jedem Aufruf mit dem
 *   Stations-Cookie `station.zuletzt_gesehen` nach (höchstens einmal je
 *   Minute, `station_pruefen()`). Der Live-Kanal reicht dafür nicht: Er
 *   ist eine einzige lange Anfrage und kommt nur einmal am Hook vorbei.
 *   Daraus rechnet `metriken.ts` die Sekunden seit dem letzten
 *   Lebenszeichen, den Alarm baut das Monitoring.
 * - **Neue Fassung.** Die Antwort nennt die Fassung, die der Server
 *   gerade ausliefert (`version` aus SvelteKit, beim Bauen gesetzt). Ein
 *   Gerät im Vollbild lädt sonst nie neu und liefe nach dem Einspielen
 *   mit altem Code weiter. Neu geladen wird nur im Ruhezustand:
 *   `darf_neu_laden()`.
 *
 * Wurde die Station in den Einstellungen entfernt, leitet der Hook das
 * Lebenszeichen zum Koppeln um; die Seite folgt dann dorthin.
 */

/** So oft meldet sich die Station. Unter einer Minute, weil der Hook nur einmal je Minute schreibt. */
export const LEBENSZEICHEN_MS = 30_000;
/** So lange darf niemand gescannt oder getippt haben, bevor die Station neu lädt. */
export const RUHE_MS = 60_000;
/**
 * Hat ein Neuladen die neue Fassung nicht gebracht (ein Zwischenspeicher,
 * ein halb fertiges Einspielen), wird es für dieselbe Fassung erst nach
 * dieser Zeit wieder versucht – sonst lüde die Station alle 30 Sekunden.
 */
export const NEU_LADEN_SPERRE_MS = 10 * 60_000;
/** Merkt sich den letzten Versuch über das Neuladen hinweg. */
export const VERSUCH_SCHLUESSEL = 'styr-station-neu-geladen';

export type Versuch = { fassung: string; zeit: number };

export type Lage = {
	/** Die Fassung, mit der diese Seite gebaut ist. */
	hier: string;
	/** Die Fassung, die der Server nennt. */
	server: string;
	/** Steht etwas auf dem Schirm, läuft eine Runde, wartet ein Scan? */
	beschaeftigt: boolean;
	/** Zeitpunkt der letzten Taste, des letzten Scans oder der letzten Berührung. */
	letzte_handlung: number;
	jetzt: number;
	/** Der letzte Versuch, neu zu laden (aus dem sessionStorage). */
	versuch: Versuch | null;
};

/** Ob die Station jetzt neu laden soll, um die neue Fassung zu holen. */
export function darf_neu_laden(l: Lage): boolean {
	if (!l.server || l.server === l.hier) return false;
	if (l.beschaeftigt) return false;
	if (l.jetzt - l.letzte_handlung < RUHE_MS) return false;
	if (l.versuch && l.versuch.fassung === l.server && l.jetzt - l.versuch.zeit < NEU_LADEN_SPERRE_MS) return false;
	return true;
}

/** Ist das Lebenszeichen beim Koppeln gelandet, gilt das Cookie nicht mehr. */
export function entkoppelt(antwort: Pick<Response, 'redirected' | 'url'>): boolean {
	if (!antwort.redirected) return false;
	try {
		return new URL(antwort.url).pathname.startsWith('/station/koppeln');
	} catch {
		return false;
	}
}
