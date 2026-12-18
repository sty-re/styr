/**
 * Wie Styr ein Haltbarkeitsdatum ausspricht (2026-12-18, styr-intern #84).
 *
 * Seit den Chargen (styr-intern #80) hat ein Datum eine Art:
 *
 * - `mhd`: mindestens haltbar bis (GS1 15). Danach ist die Ware oft noch
 *   gut, deshalb heißt es dann „MHD seit 3 Tagen über“, in Orange.
 * - `verbrauch`: zu verbrauchen bis (GS1 17). Danach nicht mehr: „seit 3
 *   Tagen abgelaufen“, in Rot.
 * - ohne Art: von Hand eingetragen. Gilt wie ein MHD, so wie es vor styr-intern #84
 *   für jedes Datum galt.
 *
 * Steht im Code Tag 00, ist nur der Monat bekannt (`nurMonat`), das
 * Datum ist sein letzter Tag. Dann heißt es „bis Ende Dezember“ statt der
 * Tage.
 *
 * Die Wörter stehen hier einmal für Vorratsseite, Blatt, Station und
 * Kamera. Die Tage zählt `tage_bis()` in termine.ts.
 */
import { tage_bis } from './termine';

export type DatumArt = 'mhd' | 'verbrauch';

/** Ein Datum, wie es an einer Charge steht. `bis` als ISO-Text oder Date. */
export type Haltbar = { bis: string | Date; art: DatumArt | null; nurMonat: boolean };

/**
 * `bald`: in den nächsten zwei Tagen, `ueber`: MHD vorbei,
 * `abgelaufen`: Verbrauchsdatum vorbei. `ruhig`: der Rest.
 */
export type Stufe = 'ruhig' | 'bald' | 'ueber' | 'abgelaufen';

const MONATE = [
	'Januar',
	'Februar',
	'März',
	'April',
	'Mai',
	'Juni',
	'Juli',
	'August',
	'September',
	'Oktober',
	'November',
	'Dezember'
];

const als_datum = (d: string | Date) => (d instanceof Date ? d : new Date(d));
const zwei = (n: number) => String(n).padStart(2, '0');

/** „14.03.2027“, bei nur bekanntem Monat „Ende 03/2027“. Ein Tag gilt ab Mitternacht UTC wie im Datumsfeld. */
export function datum_zeigen(h: Haltbar): string {
	const d = als_datum(h.bis);
	const monat = `${zwei(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
	return h.nurMonat ? `Ende ${monat}` : `${zwei(d.getUTCDate())}.${zwei(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}

/** Die Stufe eines Datums, für Farbe und Ton. */
export function stufe(h: Haltbar | null, jetzt = new Date()): Stufe {
	if (!h) return 'ruhig';
	const tage = tage_bis(als_datum(h.bis), jetzt)!;
	if (tage < 0) return h.art === 'verbrauch' ? 'abgelaufen' : 'ueber';
	return tage <= 2 ? 'bald' : 'ruhig';
}

/**
 * Die kurze Angabe an der Zeile im Vorrat. Erst ab sieben Tagen vorher,
 * davor `null`, wie vor styr-intern #84. `teil` und `von`: „2 von 6 · “, wenn das
 * Datum nur einen Teil der Zeile betrifft.
 */
export function haltbarkeit_text(h: Haltbar | null, jetzt = new Date()): string | null {
	if (!h) return null;
	const tage = tage_bis(als_datum(h.bis), jetzt)!;
	if (tage > 7) return null;
	const verbrauch = h.art === 'verbrauch';
	if (tage < -1) return verbrauch ? `seit ${-tage} Tagen abgelaufen` : `MHD seit ${-tage} Tagen über`;
	if (tage === -1) return verbrauch ? 'seit gestern abgelaufen' : 'MHD seit gestern über';
	// Nur der Monat: das Monatsende ist kein Tag, an dem etwas abläuft.
	if (h.nurMonat) return `bis Ende ${MONATE[als_datum(h.bis).getUTCMonth()]}`;
	if (tage === 0) return verbrauch ? 'heute verbrauchen' : 'läuft heute ab';
	if (tage === 1) return verbrauch ? 'bis morgen verbrauchen' : 'noch bis morgen';
	return verbrauch ? `in ${tage} Tagen verbrauchen` : `noch ${tage} Tage`;
}

/** Im Blatt an der Packung: „MHD 14.03.2027“, „verbrauchen bis 22.12.2026“, von Hand „bis 14.03.2027“. */
export function datum_kurz(h: Haltbar): string {
	const d = datum_zeigen(h);
	if (h.art === 'verbrauch') return `verbrauchen bis ${d}`;
	if (h.art === 'mhd') return `MHD ${d}`;
	return `bis ${d}`;
}

/** An Station und Kamera: „haltbar bis 14.03.2027“, „zu verbrauchen bis 22.12.2026“. */
export function datum_lang(h: Haltbar): string {
	return `${h.art === 'verbrauch' ? 'zu verbrauchen' : 'haltbar'} bis ${datum_zeigen(h)}`;
}

/** „2 von 6 · “ vor der Angabe, wenn nicht die ganze Zeile betroffen ist. */
export function anteil_text(teil: number, ganz: number, zeigen: (n: number) => string = String): string {
	return teil < ganz ? `${zeigen(teil)} von ${zeigen(ganz)} · ` : '';
}

/** Was Station und Kamera nach einer Buchung zum Datum sagen (styr-intern #84). */
export type HaltbarMeldung = {
	stufe: Stufe;
	/** „Seit 2 Tagen abgelaufen“, „MHD seit 3 Tagen über“: nur wenn das Datum vorbei ist. */
	warnung: string | null;
	/** „haltbar bis 14.03.2027“, ergänzt um „trotzdem ausgebucht“ oder „diese:“. */
	datum: string | null;
	/** „Im Vorrat steht noch eine ältere: 2 Dosen MHD Ende 12/2026“. */
	aelter: string | null;
};

const gross = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function haltbar_meldung(
	b: { richtung: 'ein' | 'aus'; haltbar: Haltbar | null; aelter: (Haltbar & { menge: number }) | null },
	menge_text: (n: number) => string,
	jetzt = new Date()
): HaltbarMeldung | null {
	const aelter = b.richtung === 'aus' && b.aelter ? b.aelter : null;
	if (!b.haltbar && !aelter) return null;
	const s = stufe(b.haltbar, jetzt);
	const vorbei = s === 'abgelaufen' || s === 'ueber';
	const warnung = vorbei ? haltbarkeit_text(b.haltbar, jetzt) : null;
	let datum = b.haltbar ? datum_lang(b.haltbar) : null;
	if (datum && aelter) datum = `diese: ${datum}`;
	if (datum && s === 'abgelaufen' && b.richtung === 'aus') datum += ' · trotzdem ausgebucht';
	return {
		stufe: s,
		warnung: warnung ? gross(warnung) : null,
		datum,
		aelter: aelter ? `Im Vorrat steht noch eine ältere: ${menge_text(aelter.menge)} ${datum_kurz(aelter)}` : null
	};
}
