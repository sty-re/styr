/**
 * Eine Zubereitung aus freiem Text in Schritte (2026-12-04).
 *
 * So kommt sie von Webseiten ("1. …" mit Leerzeilen dazwischen), und so
 * stand sie bis 2026-12-23 in `rezept.anleitung`. `lib/anleitung.ts`
 * macht daraus die Schritte eines Rezeptdokuments.
 *
 * - Leerzeilen trennen Schritte. Gibt es keine, trennt jede Zeile.
 * - Eine Nummer vorn ("1.", "2)") fällt weg; der Kochmodus zählt selbst.
 *   Nicht aber eine Zahl: "1.5 l Milch erwärmen" bleibt, wie es ist
 *   (2026-12-06, styr-intern #16) – nach der Nummer folgt keine Ziffer.
 * - Eine kurze Zeile mit Doppelpunkt am Ende ("Teig:") ist eine
 *   Abschnittsüberschrift und hängt sich an den folgenden Schritt.
 *   Zwei hintereinander werden eine („Teig: Boden“). Folgt keiner mehr,
 *   wird sie selbst der letzte Schritt, damit nichts verschwindet.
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
			const neu = zeilen.shift()!.replace(/^\d+[.)](?!\d)\s*/, '').slice(0, -1).trim();
			abschnitt = abschnitt && neu ? `${abschnitt}: ${neu}` : neu || abschnitt;
			if (zeilen.length === 0) continue;
		}

		const inhalt = zeilen.join(' ').replace(/^\d+[.)](?!\d)\s*/, '').trim();
		if (!inhalt) continue;
		schritte.push({ abschnitt, text: inhalt });
		abschnitt = null;
	}
	if (abschnitt) schritte.push({ abschnitt: null, text: `${abschnitt}:` });
	return schritte;
}

/**
 * Ein Absatz in einzelne Sätze (2026-12-06): je Bildschirm eine
 * Handlung, wie bei einem geführten Kochgerät.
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
	// Nicht mitten in „……“ beginnen: Bei sehr vielen Punkten am Stück suchte das jedes Mal bis zu ihrem Ende.
	for (const m of text.matchAll(/(?<![.!?])[.!?]+(?=\s+[\p{Lu}\d„"(])/gu)) {
		const ende = (m.index ?? 0) + m[0].length;
		// Nur das letzte Wort: Bei einer langen Seite voller Punkte suchte das sonst jedes Mal von vorn.
		const davor = text.slice(Math.max(von, (m.index ?? 0) - 40), m.index).match(/([\p{L}\d]+)$/u)?.[1] ?? '';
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
 * Je Satz eine Handlung. `nr` zählt wie `kochschritte()` (daran hingen
 * die Fotos), `teil` den Satz darin.
 */
export const handlungen = (anleitung: string | null | undefined) =>
	kochschritte(anleitung).flatMap((s, nr) =>
		teilschritte(s.text).map((text, teil) => ({ nr, teil, text, abschnitt: s.abschnitt }))
	);
