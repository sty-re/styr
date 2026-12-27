/**
 * „Essen um“ (2026-12-23): die Uhrzeit, von der Zeitplan und Kochmodus
 * zurückrechnen. Gemerkt je Gerät, denn meist isst man zur selben Zeit.
 */
const SCHLUESSEL = 'styr-essenszeit';
const TAG_S = 86_400;

export const ist_uhrzeit = (t: unknown): t is string => typeof t === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t);

export function essenszeit_lesen(): string {
	try {
		const t = localStorage.getItem(SCHLUESSEL);
		return ist_uhrzeit(t) ? t : '19:00';
	} catch {
		return '19:00';
	}
}

export function essenszeit_merken(t: string) {
	try {
		localStorage.setItem(SCHLUESSEL, t);
	} catch {
		// Dann gilt sie nur, solange die Seite offen ist.
	}
}

export const sekunden_am_tag = (t: string) => Number(t.slice(0, 2)) * 3600 + Number(t.slice(3)) * 60;

/** Knapp vorbei zählt noch als heute: Wer um zehn nach sieben „19:00“ stellt, isst gleich. */
const VORBEI_S = 3 * 3600;
/** Die nächste Gelegenheit dieser Uhrzeit, als Zeitpunkt in ms. */
export function naechste_uhrzeit(t: string, jetzt = Date.now()): number {
	const d = new Date(jetzt);
	d.setHours(Number(t.slice(0, 2)), Number(t.slice(3)), 0, 0);
	// Der nächste Kalendertag, nicht 24 Stunden später: In der Nacht der Zeitumstellung ist das eine Stunde Unterschied.
	if (d.getTime() < jetzt - VORBEI_S * 1000) d.setDate(d.getDate() + 1);
	return d.getTime();
}

/** Sekunden seit Mitternacht, auch über den Tag hinaus, als „17:05“. */
export function uhrzeit(s: number): string {
	const minuten = Math.round((((s % TAG_S) + TAG_S) % TAG_S) / 60) % 1440;
	return `${String(Math.floor(minuten / 60)).padStart(2, '0')}:${String(minuten % 60).padStart(2, '0')}`;
}
