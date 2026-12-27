/**
 * Die ganze Seite neu öffnen, ohne dass jemand darum gebeten hat: Die Anmeldung
 * ist abgelaufen, oder das Skript einer Seite kam nicht. Hilft es nicht, stünde
 * der nächste Versuch gleich wieder an, und Styr lüde im Kreis. Deshalb werden
 * die Abstände je Tab länger, bis zu einer halben Minute.
 */
const PAUSEN_MS = [3000, 10_000, 30_000];
/** So lange nach dem letzten Mal ist es eine neue Störung. */
const VERGESSEN_MS = 120_000;
const SCHLUESSEL = 'styr-neu-geoeffnet';
/** Ohne Speicher gibt es kein Gedächtnis über das Laden hinweg. Dann lädt Styr nicht von selbst. */
const jetzt_dran = (): boolean => {
	try {
		const [um = 0, bisher = 0] = (sessionStorage.getItem(SCHLUESSEL) ?? '').split(' ').map(Number);
		const her = Math.abs(Date.now() - um);
		const mal = her < VERGESSEN_MS ? bisher : 0;
		if (mal > 0 && her < PAUSEN_MS[Math.min(mal, PAUSEN_MS.length) - 1]) return false;
		sessionStorage.setItem(SCHLUESSEL, `${Date.now()} ${mal + 1}`);
		return true;
	} catch {
		return false;
	}
};

/** Lädt diese Seite neu oder geht nach `ziel`. `false`, wenn es eben erst geschah. */
export function neu_oeffnen(ziel?: string): boolean {
	if (!jetzt_dran()) return false;
	if (ziel) location.assign(ziel);
	else location.reload();
	return true;
}
