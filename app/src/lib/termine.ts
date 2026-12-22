/**
 * Termine: Tage zählen, Tage als Text, Wochen.
 *
 * Bis 2026-12-06 stand hier auch das Lesen von Terminen aus der Eingabe
 * („Müll rausbringen morgen“) und die Gliederung nach Fälligkeit, beides
 * nur für die Aufgaben. Mit ihnen ist es gegangen (Git-Verlauf).
 *
 * Ein Tag ist hier immer ein ganzer Tag, keine Uhrzeit. Gehalten
 * wird er als UTC-Mitternacht des gemeinten Tages – in Europe/Berlin
 * derselbe Kalendertag, und dasselbe Muster, das der Vorrat fuer
 * "haltbar bis" schon benutzt.
 */
/* ---------------------------------------------------------------- *
 * Tage zaehlen
 * ---------------------------------------------------------------- */

/**
 * Tage bis zu einem Datum, negativ wenn es vorbei ist. Verglichen
 * werden Kalendertage, nicht Zeitpunkte – sonst waere etwas, das
 * "heute" abläuft, am Abend schon vorbei.
 *
 * Das Ziel ist als UTC-Mitternacht gespeichert, also zählt sein
 * UTC-Kalendertag; heute ist der örtliche Kalendertag. Bis 2026-12-06
 * (styr-intern #30) wurde auch das Ziel auf die örtliche Mitternacht
 * geschnitten – westlich von UTC ist das der Vortag, in New York war
 * alles einen Tag zu früh fällig.
 *
 * orte.ts und die Vorratsseite holen ihn von hier.
 */
export function tage_bis(datum: Date | null, jetzt = new Date()): number | null {
	if (!datum) return null;
	const heute = Date.UTC(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate());
	const ziel = new Date(datum);
	const tag = Date.UTC(ziel.getUTCFullYear(), ziel.getUTCMonth(), ziel.getUTCDate());
	return Math.round((tag - heute) / 86400000);
}

/* ---------------------------------------------------------------- *
 * Kalendertage als Zeichenkette
 * ---------------------------------------------------------------- *
 *
 * Der Essensplan rechnet nicht mit Zeitpunkten, sondern mit Tagen:
 * "2026-11-17". Das ist dasselbe, was in der Spalte `datum` steht, und
 * es gibt keine Zeitzone, die daran etwas verschieben koennte.
 */

/** Heute, als "JJJJ-MM-TT" im oertlichen Kalender. */
const BERLIN = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * Kalendertag in Berlin als „2026-12-22“, unabhängig von der Zeitzone des
 * Prozesses. Aus Teilen gebaut, nicht über `sv-SE`: Ein Node ohne alle
 * Sprachdaten (Alpine-Paket, Home-Assistant-App) schreibt sonst 12/22/2026.
 */
export function tag_in_berlin(d: Date): string {
	const t = Object.fromEntries(BERLIN.formatToParts(d).map((x) => [x.type, x.value]));
	return `${t.year}-${t.month}-${t.day}`;
}

export function heute_als_text(d = new Date()): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function als_tag(text: string): Date {
	const [j, m, t] = text.split('-').map(Number);
	return new Date(Date.UTC(j, m - 1, t));
}

const als_text = (tag: Date) => tag.toISOString().slice(0, 10);

/**
 * Gibt es diesen Tag? "2026-02-30", "2026-13-45" und "9999-99-99" nicht
 * (styr-intern #24: vorher rechnete Styr daraus eine falsche Woche oder brach
 * mit einem Fehler 500 ab). Jahre nur von 1900 bis 2999 – dahinter
 * schreibt `toISOString` sechsstellige Jahre, und so weit plant niemand.
 */
export function tag_gueltig(text: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
	const jahr = Number(text.slice(0, 4));
	return jahr >= 1900 && jahr <= 2999 && als_text(als_tag(text)) === text;
}

export function tag_verschieben(text: string, tage: number): string {
	const tag = als_tag(text);
	return als_text(new Date(Date.UTC(tag.getUTCFullYear(), tag.getUTCMonth(), tag.getUTCDate() + tage)));
}

/** Der Montag der Woche, in der dieser Tag liegt. */
export function wochenanfang(text: string): string {
	const tag = als_tag(text);
	// Sonntag ist 0, der Montag davor liegt sechs Tage zurueck.
	const abstand = (tag.getUTCDay() + 6) % 7;
	return tag_verschieben(text, -abstand);
}

/** Sieben Tage ab diesem. */
export function woche_ab(tag: string): string[] {
	return Array.from({ length: 7 }, (_, i) => tag_verschieben(tag, i));
}

/**
 * Erster Tag des Abschnitts im Essensplan, in dem dieser Tag liegt
 * (2026-12-13). Gezählt wird in Siebenerschritten ab heute: heute bis in
 * sechs Tagen, davor und danach je sieben. So steht heute immer oben,
 * und ein verlinkter Tag (Kalender-Abo) ist immer dabei.
 */
export function abschnitt_anfang(tag: string, heute: string): string {
	const abstand = Math.round((als_tag(tag).getTime() - als_tag(heute).getTime()) / 86400000);
	return tag_verschieben(heute, Math.floor(abstand / 7) * 7);
}

/** Was davon noch kommt, heute eingeschlossen. */
export const ab_heute = (tage: string[], heute: string) => tage.filter((t) => t >= heute);

const wochentagsformat = new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'UTC' });
const kurztagformat = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' });
const kurzformat = new Intl.DateTimeFormat('de-DE', {
	day: 'numeric',
	month: 'numeric',
	timeZone: 'UTC'
});

export const tagesname = (text: string) => wochentagsformat.format(als_tag(text));
export const kurzdatum = (text: string) => kurzformat.format(als_tag(text));
/** "Sa, 19.12." */
export const kurztag = (text: string) => `${kurztagformat.format(als_tag(text))}, ${kurzdatum(text)}`;
