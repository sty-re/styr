/**
 * Zubereitung in Schritte für den Kochmodus (2026-12-04).
 *
 * Die Zubereitung ist freier Text aus einem Textfeld – getippt oder aus
 * dem Rezeptimport ("1. …" mit Leerzeilen dazwischen). Hier wird daraus
 * eine Folge von Schritten, die der Kochmodus einzeln groß zeigt.
 *
 * - Leerzeilen trennen Schritte. Gibt es keine, trennt jede Zeile.
 * - Eine Nummer vorn ("1.", "2)") fällt weg; der Kochmodus zählt selbst.
 *   Nicht aber eine Zahl: "1.5 l Milch erwärmen" bleibt, wie es ist
 *   (2026-12-06, styr-intern #16) – nach der Nummer folgt keine Ziffer.
 * - Eine kurze Zeile mit Doppelpunkt am Ende ("Teig:") ist eine
 *   Abschnittsüberschrift und hängt sich an den folgenden Schritt.
 */

export type Kochschritt = { abschnitt: string | null; text: string };

const ist_ueberschrift = (z: string) => z.endsWith(':') && z.length <= 60 && !z.includes('. ');

export function kochschritte(anleitung: string | null | undefined): Kochschritt[] {
	const text = (anleitung ?? '').replace(/\r\n?/g, '\n').trim();
	if (!text) return [];

	const bloecke = /\n\s*\n/.test(text) ? text.split(/\n\s*\n/) : text.split('\n');

	const schritte: Kochschritt[] = [];
	let abschnitt: string | null = null;
	for (const roh of bloecke) {
		const zeilen = roh
			.split('\n')
			.map((z) => z.trim())
			.filter(Boolean);
		if (zeilen.length === 0) continue;

		// "Teig:" allein oder als erste Zeile eines Blocks.
		if (ist_ueberschrift(zeilen[0].replace(/^\d+[.)](?!\d)\s*/, ''))) {
			abschnitt = zeilen.shift()!.replace(/^\d+[.)](?!\d)\s*/, '').slice(0, -1).trim();
			if (zeilen.length === 0) continue;
		}

		const inhalt = zeilen.join(' ').replace(/^\d+[.)](?!\d)\s*/, '').trim();
		if (!inhalt) continue;
		schritte.push({ abschnitt, text: inhalt });
		abschnitt = null;
	}
	return schritte;
}

/**
 * Ein Schritt in einzelne Sätze, für den Kochmodus (2026-12-06): je
 * Bildschirm eine Handlung, wie bei einem geführten Kochgerät.
 *
 * Getrennt wird nach Punkt, Ausrufe- oder Fragezeichen, wenn danach ein
 * großgeschriebenes Wort oder eine Zahl beginnt. Nicht nach einer
 * Abkürzung („ca. 20 Minuten“, „z. B. Gouda“) und nicht nach einer Zahl
 * („die 2. Hälfte“). Lieber ein Satz zu viel auf einer Seite als ein
 * zerrissener.
 */
const ABKUERZUNG = new Set([
	'ca', 'min', 'std', 'sek', 'bzw', 'evtl', 'ggf', 'usw', 'etc', 'nr', 'tl', 'el', 'pck', 'pkg',
	'msp', 'gr', 'kl', 'mind', 'max', 'inkl', 'zb', 'vgl', 'stk', 'tk', 'od', 'ggfs'
]);

export function teilschritte(text: string): string[] {
	const aus: string[] = [];
	let von = 0;
	for (const m of text.matchAll(/[.!?]+(?=\s+[\p{Lu}\d„"(])/gu)) {
		const ende = (m.index ?? 0) + m[0].length;
		const davor = text.slice(von, m.index).match(/([\p{L}\d]+)$/u)?.[1] ?? '';
		if (m[0] === '.') {
			if (/^\d+$/.test(davor)) continue;
			if (davor.length <= 1 || ABKUERZUNG.has(davor.toLocaleLowerCase('de'))) continue;
		}
		aus.push(text.slice(von, ende).trim());
		von = ende;
	}
	const rest = text.slice(von).trim();
	if (rest) aus.push(rest);
	return aus;
}

/**
 * Die Seiten des Kochmodus nach den Zutaten: je Satz eines Schritts eine.
 * `nr` zählt wie `kochschritte()` (daran hängen die Fotos), `teil` den
 * Satz darin. Auch für die Kachel unter Heute („Schritt 3 von 9“).
 */
export const handlungen = (anleitung: string | null | undefined) =>
	kochschritte(anleitung).flatMap((s, nr) =>
		teilschritte(s.text).map((text, teil) => ({ nr, teil, text, abschnitt: s.abschnitt }))
	);
