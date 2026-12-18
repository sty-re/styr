type Verlauf = { entries(): { url: string | null }[]; currentEntry: { index: number } | null };

/**
 * Wohin `history.back()` führt, als Pfad mit Suche; `null`, wenn davor
 * nichts von Styr liegt. Gefragt wird die Navigation API des Browsers.
 *
 * Bis 2026-12-13 galt die zuletzt gezeigte Seite (`von`) als Seite davor.
 * Nach einem Zurück ist das aber die, die man gerade verlassen hat:
 * Einstellungen → Mitteilungen → Kalender-Abo → zurück → zurück legte die
 * Einstellungen ein zweites Mal in den Verlauf, und die Zurück-Geste
 * landete wieder bei den Mitteilungen. Ohne Navigation API (Safari vor
 * 26.2) bleibt es bei `von`.
 */
export function seite_davor(von: URL | null): string | null {
	const nav = (globalThis as { navigation?: Verlauf }).navigation;
	let url = von;
	if (nav?.currentEntry) {
		const davor = nav.entries()[nav.currentEntry.index - 1]?.url;
		url = davor ? new URL(davor) : null;
	}
	return url ? url.pathname + url.search : null;
}
