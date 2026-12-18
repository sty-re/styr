/**
 * Strichcodes zum Ausdrucken (2026-12-06, styr-intern #67, #85): Code 128 für
 * die Befehlskarte und GS1-128, EAN-13 für den Prüfbogen.
 *
 * Die Striche im Konzept waren Zierde, die liest kein Scanner. Hier
 * entstehen echte: als Liste von Balken in Modulen, gezeichnet von
 * `Strichcode.svelte`. Code 128 liest auch ein 1D-Scanner.
 */

/** Code 128: je Wert sechs Breiten (Strich, Lücke, …), zusammen 11 Module. */
const MUSTER_128 = [
	'212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
	'221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
	'221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
	'212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
	'231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
	'231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
	'314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
	'112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
	'111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
	'214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
	'114131', '311141', '411131', '211412', '211214', '211232'
];
const STOP_128 = '2331112';
const START_B = 104;
const START_C = 105;
const CODE_B = 100;
const CODE_C = 99;
const FNC1 = 102;

/** Ziffern am Stück ab `i`. */
function ziffern_ab(text: string, i: number): number {
	let n = 0;
	while (i + n < text.length && text[i + n] >= '0' && text[i + n] <= '9') n++;
	return n;
}

/**
 * Text → Werte von Code 128 (ohne Prüfzeichen und Stop). Ziffernfolgen ab
 * vier Stellen paarweise in Zeichensatz C, alles andere in B. Mit `gs1`
 * steht FNC1 vorn (GS1-128), und GS (ASCII 29) im Text wird FNC1.
 */
export function code128_werte(text: string, gs1 = false): number[] {
	for (const z of text) {
		const c = z.charCodeAt(0);
		if (z !== '\x1d' && (c < 32 || c > 126)) throw new Error(`Zeichen nicht in Code 128 B: ${JSON.stringify(z)}`);
	}
	const werte: number[] = [];
	let satz: 'B' | 'C' = ziffern_ab(text, 0) >= 4 || (gs1 && ziffern_ab(text, 0) >= 2) ? 'C' : 'B';
	werte.push(satz === 'C' ? START_C : START_B);
	if (gs1) werte.push(FNC1);

	let i = 0;
	while (i < text.length) {
		const z = text[i];
		if (z === '\x1d') {
			werte.push(FNC1);
			i++;
			continue;
		}
		const lauf = ziffern_ab(text, i);
		if (satz === 'C') {
			if (lauf >= 2) {
				werte.push(Number(text.slice(i, i + 2)));
				i += 2;
				continue;
			}
			werte.push(CODE_B);
			satz = 'B';
			continue;
		}
		// Satz B: Lohnt der Wechsel nach C? Bei ungerader Länge erst eine Ziffer in B.
		if (lauf >= 4) {
			if (lauf % 2 === 1) {
				werte.push(text.charCodeAt(i) - 32);
				i++;
			}
			werte.push(CODE_C);
			satz = 'C';
			continue;
		}
		werte.push(z.charCodeAt(0) - 32);
		i++;
	}
	return werte;
}

/** Prüfzeichen: Startwert plus Summe Wert × Stelle, modulo 103. */
export function code128_pruefzeichen(werte: number[]): number {
	let summe = werte[0];
	for (let i = 1; i < werte.length; i++) summe += werte[i] * i;
	return summe % 103;
}

export type Balken = { x: number; breite: number };
export type Strichbild = { balken: Balken[]; module: number };

/** Breitenfolge (Strich, Lücke, …) → Balken, mit Ruhezone links und rechts. */
function zeichnen(breiten: number[], ruhe: number): Strichbild {
	const balken: Balken[] = [];
	let x = ruhe;
	breiten.forEach((b, i) => {
		if (i % 2 === 0) balken.push({ x, breite: b });
		x += b;
	});
	return { balken, module: x + ruhe };
}

/** Code 128 als Balken. Ruhezone 10 Module (Mindestmaß nach Norm). */
export function code128(text: string, gs1 = false): Strichbild {
	const werte = code128_werte(text, gs1);
	werte.push(code128_pruefzeichen(werte));
	const breiten = [...werte.map((w) => MUSTER_128[w]).join(''), ...STOP_128].map(Number);
	return zeichnen(breiten, 10);
}

/* ------------------------------------------------------------------ */
/* EAN-13                                                              */
/* ------------------------------------------------------------------ */

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((m) => [...m].map((b) => (b === '0' ? '1' : '0')).join(''));
const G = R.map((m) => [...m].reverse().join(''));
/** Welche der ersten sechs Ziffern mit G statt L kodiert werden, je nach erster Ziffer. */
const PARITAET = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** EAN-13 (13 Ziffern mit Prüfziffer) als Balken. Ruhezone 11 Module links, 7 rechts. */
export function ean13(ziffern: string): Strichbild {
	if (!/^\d{13}$/.test(ziffern)) throw new Error('EAN-13 braucht 13 Ziffern.');
	const p = PARITAET[Number(ziffern[0])];
	let bits = '101';
	for (let i = 1; i <= 6; i++) bits += (p[i - 1] === 'L' ? L : G)[Number(ziffern[i])];
	bits += '01010';
	for (let i = 7; i <= 12; i++) bits += R[Number(ziffern[i])];
	bits += '101';
	const balken: Balken[] = [];
	const ruhe = 11;
	for (let i = 0; i < bits.length; i++) {
		if (bits[i] !== '1') continue;
		const letzte = balken.at(-1);
		if (letzte && letzte.x + letzte.breite === ruhe + i) letzte.breite++;
		else balken.push({ x: ruhe + i, breite: 1 });
	}
	return { balken, module: ruhe + bits.length + 7 };
}

/** Hängt die Prüfziffer an zwölf Ziffern (für Prüfcodes aus dem Beispielbereich von GS1). */
export function mit_pruefziffer(ziffern: string): string {
	let summe = 0;
	for (let i = 0; i < ziffern.length; i++) {
		const abstand = ziffern.length - i;
		summe += Number(ziffern[i]) * (abstand % 2 === 1 ? 3 : 1);
	}
	return ziffern + ((10 - (summe % 10)) % 10);
}
