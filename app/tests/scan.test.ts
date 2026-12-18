/**
 * Scans lesen (lib/scan.ts, lib/gs1.ts) und Strichcodes zeichnen
 * (lib/strichcode.ts), 2026-12-06. Ohne Gerät: Tasten und Zeiten sind
 * vorgegeben.
 */
import { describe, expect, it } from 'vitest';
import { code_lesen, DoppelSperre, gtin_anzeigen, hauscode, ist_hauscode, ScanLeser, zeichen_von_taste, type Taste } from '#lib/scan';
import { gs1_lesen, gs1_pruefziffer_ok, gtin14 } from '#lib/gs1';
import { code128, code128_pruefzeichen, code128_werte, ean13, mit_pruefziffer } from '#lib/strichcode';

describe('Prüfziffer und einheitliche Form', () => {
	it('rechnet GS1-Prüfziffern', () => {
		expect(gs1_pruefziffer_ok('4006381333931')).toBe(true); // EAN-13
		expect(gs1_pruefziffer_ok('4006381333932')).toBe(false);
		expect(gs1_pruefziffer_ok('96385074')).toBe(true); // EAN-8
		expect(gs1_pruefziffer_ok('036000291452')).toBe(true); // UPC-A
		expect(gs1_pruefziffer_ok('09520123456788')).toBe(true); // GTIN-14 aus dem Standard
	});

	it('bringt alles auf 14 Stellen, UPC-A und EAN-13 mit Null sind dasselbe', () => {
		expect(gtin14('4006381333931')).toBe('04006381333931');
		expect(gtin14('036000291452')).toBe('00036000291452');
		expect(gtin14('0036000291452')).toBe('00036000291452');
		expect(gtin14('96385074')).toBe('00000096385074');
		expect(gtin14('4006381333932')).toBe(null);
	});

	it('zeigt EAN-13 und EAN-8 ohne die aufgefüllten Nullen', () => {
		expect(gtin_anzeigen('04006381333931')).toBe('4006381333931');
		expect(gtin_anzeigen('00000096385074')).toBe('96385074');
		expect(gtin_anzeigen('14006381333938')).toBe('14006381333938');
	});
});

describe('code_lesen', () => {
	it('erkennt Produkte, verwirft Fehllesungen', () => {
		expect(code_lesen('4006381333931')).toEqual({ art: 'produkt', gtin: '04006381333931', quelle: 'ean' });
		expect(code_lesen('4006381333932')).toEqual({ art: 'unlesbar' });
		expect(code_lesen('12345')).toEqual({ art: 'unlesbar' });
	});

	it('Waage-Etiketten und variable Maße bucht Styr nicht', () => {
		expect(code_lesen(mit_pruefziffer('212345601995'))).toEqual({ art: 'waage' });
		expect(code_lesen(mit_pruefziffer('9952012345678'))).toEqual({ art: 'waage' });
	});

	it('Befehle, groß und klein gleich', () => {
		expect(code_lesen('STREIN')).toEqual({ art: 'befehl', befehl: 'einraeumen' });
		expect(code_lesen('strmal6')).toEqual({ art: 'befehl', befehl: 'mal', faktor: 6 });
		expect(code_lesen('STRRUECK')).toEqual({ art: 'befehl', befehl: 'rueckgaengig' });
	});

	it('Hauscodes: STRH und vier Ziffern, groß und klein gleich (2026-12-07)', () => {
		expect(code_lesen('STRH0001')).toEqual({ art: 'produkt', gtin: 'STRH0001', quelle: 'haus' });
		expect(code_lesen('strh0042')).toEqual({ art: 'produkt', gtin: 'STRH0042', quelle: 'haus' });
		expect(code_lesen('STRH01')).toEqual({ art: 'kein_produkt' });
		expect(code_lesen('STRH00001')).toEqual({ art: 'kein_produkt' });
		expect(hauscode(7)).toBe('STRH0007');
		expect(ist_hauscode('STRH0007')).toBe(true);
		expect(ist_hauscode('04006381333931')).toBe(false);
	});

	it('Werbe-QR und Text sind kein Produktcode', () => {
		expect(code_lesen('https://example.com/gewinnspiel?id=7')).toEqual({ art: 'kein_produkt' });
		expect(code_lesen('Hallo Welt')).toEqual({ art: 'kein_produkt' });
	});

	it('liest die GTIN aus Digital Link und Elementfolge', () => {
		expect(code_lesen('https://id.gs1.org/01/09520123456788/10/ABC1?17=271231')).toEqual({
			art: 'produkt',
			gtin: '09520123456788',
			quelle: 'digital_link'
		});
		expect(code_lesen(']d20109520123456788172712311' + '0ABC1')).toMatchObject({ gtin: '09520123456788', quelle: 'elementfolge' });
	});
});

describe('GS1 Digital Link', () => {
	it('liest das Beispiel aus dem Standard samt Feldern', () => {
		const r = gs1_lesen('https://example.com/01/09520123456788?3103=000195&3922=0299&17=201225');
		expect(r).toEqual({
			art: 'gs1',
			gs1: {
				gtin: '09520123456788',
				art: 'digital_link',
				felder: { '01': '09520123456788', '3103': '000195', '3922': '0299', '17': '201225' }
			}
		});
	});

	it('nimmt jede Domain, auch mit Pfad davor, und ältere GTIN-Längen', () => {
		const r = gs1_lesen('https://marke.example/produkte/de/01/4006381333931/21/X%2F1?linkType=all;10=L9');
		expect(r?.art).toBe('gs1');
		if (r?.art !== 'gs1') return;
		expect(r.gs1.gtin).toBe('04006381333931');
		expect(r.gs1.felder['21']).toBe('X/1');
		expect(r.gs1.felder['10']).toBe('L9');
		expect(r.gs1.felder.linkType).toBeUndefined();
	});

	it('Reihenfolge im Pfad: erst 10, dann 21', () => {
		expect(gs1_lesen('https://id.gs1.org/01/09520123456788/21/S1/10/L1')).toEqual({ art: 'kaputt' });
	});

	it('falsche Prüfziffer ist kaputt, doppelter Parameter: der letzte gilt', () => {
		expect(gs1_lesen('https://id.gs1.org/01/09520123456789')).toEqual({ art: 'kaputt' });
		const r = gs1_lesen('https://id.gs1.org/01/09520123456788?17=200101&17=211231');
		expect(r?.art === 'gs1' && r.gs1.felder['17']).toBe('211231');
	});

	it('komprimierte Adressen werden erkannt, nicht entpackt', () => {
		expect(gs1_lesen('https://id.gs1.org/ehAQ2Rg2Q6wAKBhfDNo')).toEqual({ art: 'komprimiert' });
		expect(code_lesen('https://id.gs1.org/ehAQ2Rg2Q6wAKBhfDNo')).toEqual({ art: 'nicht_lesbar' });
	});
});

describe('GS1-Elementfolgen', () => {
	it('mit GS nach Feldern variabler Länge', () => {
		const r = gs1_lesen('010952012345678810ABC1\x1d17271231');
		expect(r?.art === 'gs1' && r.gs1.felder).toEqual({ '01': '09520123456788', '10': 'ABC1', '17': '271231' });
	});

	it('mit Ersatzzeichen statt GS', () => {
		const r = gs1_lesen('010952012345678810ABC1~17271231');
		expect(r?.art === 'gs1' && r.gs1.felder['17']).toBe('271231');
	});

	it('ohne Trennzeichen, wenn nur feste Felder vorkommen', () => {
		const r = gs1_lesen('01095201234567881727123131030001 95'.replace(' ', ''));
		expect(r?.art === 'gs1' && r.gs1.felder).toEqual({ '01': '09520123456788', '17': '271231', '3103': '000195' });
	});

	it('in Klammern', () => {
		const r = gs1_lesen('(01)09520123456788(10)ABC1');
		expect(r?.art === 'gs1' && r.gs1.gtin).toBe('09520123456788');
	});

	it('eine nackte EAN ist keine Elementfolge', () => {
		expect(gs1_lesen('4006381333931')).toBe(null);
	});
});

const taste = (code: string, key = '', shiftKey = false): Taste => ({
	code,
	key,
	shiftKey,
	ctrlKey: false,
	altKey: false,
	metaKey: false
});

/** Tippt `text` mit amerikanischen Tastencodes, `abstand` ms zwischen den Tasten. */
function tippen(leser: ScanLeser, text: string, start: number, abstand: number) {
	let t = start;
	for (const z of text) {
		const code = /\d/.test(z)
			? `Digit${z}`
			: /[a-z]/i.test(z)
				? `Key${z.toUpperCase()}`
				: ({ '/': 'Slash', ':': 'Semicolon', '?': 'Slash', '=': 'Equal', '.': 'Period', '&': 'Digit7' } as Record<string, string>)[z];
		const shift = /[A-Z:?&]/.test(z);
		// Ein deutsch eingestelltes Gerät meldet für dieselbe Taste ein anderes Zeichen.
		leser.taste(taste(code, 'x', shift), t);
		t += abstand;
	}
	return leser.taste(taste('Enter', 'Enter'), t);
}

describe('Tastatur', () => {
	it('übersetzt Tasten mit amerikanischer Belegung, gleich was das Gerät meldet', () => {
		expect(zeichen_von_taste(taste('Slash', '-'))).toBe('/');
		expect(zeichen_von_taste(taste('KeyY', 'z', true))).toBe('Y');
		expect(zeichen_von_taste(taste('Semicolon', 'Ö', true))).toBe(':');
		expect(zeichen_von_taste({ ...taste('BracketRight', ''), ctrlKey: true })).toBe('\x1d');
	});

	it('erkennt einen schnellen Scan und lässt langsames Tippen liegen', () => {
		const leser = new ScanLeser();
		expect(tippen(leser, '4006381333931', 1000, 8)).toBe('4006381333931');
		expect(tippen(leser, '4006381333931', 5000, 150)).toBe(null);
	});

	it('eine Digital-Link-Adresse kommt unverstümmelt an', () => {
		const leser = new ScanLeser();
		const dl = 'https://id.gs1.org/01/09520123456788?17=271231';
		expect(tippen(leser, dl, 1000, 5)).toBe(dl);
	});

	it('im Entwickeln zählt auch Tippen mit Enter', () => {
		const leser = new ScanLeser(true);
		expect(tippen(leser, 'STREIN', 0, 300)).toBe('STREIN');
	});

	it('Doppellesung: dieselbe GTIN kurz hintereinander zählt einmal, EAN und QR derselben Packung auch', () => {
		const sperre = new DoppelSperre();
		expect(sperre.neu('A', 'ean', 0)).toBe(true);
		expect(sperre.neu('A', 'ean', 300)).toBe(false);
		expect(sperre.neu('A', 'ean', 1500)).toBe(true);
		expect(sperre.neu('A', 'digital_link', 2500)).toBe(false);
		expect(sperre.neu('B', 'ean', 2600)).toBe(true);
	});

	it('Kamera: zählt neu erst, wenn die Packung eine Weile aus dem Bild war (styr-intern #76)', () => {
		const sperre = new DoppelSperre(1500);
		expect(sperre.neu('A', 'kamera', 0)).toBe(true);
		// Bleibt im Bild: viele Erkennungen, keine zählt.
		for (let t = 180; t <= 5000; t += 180) expect(sperre.neu('A', 'kamera', t)).toBe(false);
		// 1,6 s nicht gesehen: die nächste Dose.
		expect(sperre.neu('A', 'kamera', 6700)).toBe(true);
	});
});

describe('Strichcodes', () => {
	it('jedes Muster hat 11 Module, die Befehle beginnen in Satz B', () => {
		const bild = code128('STREIN');
		// Start + 6 Zeichen + Prüfzeichen je 11 Module, Stop 13, Ruhezonen 2 × 10.
		expect(bild.module).toBe(8 * 11 + 13 + 20);
		expect(code128_werte('STREIN')[0]).toBe(104);
	});

	it('Prüfzeichen: 104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7 = 879, mod 103 = 55', () => {
		const w = code128_werte('PJJ123C');
		expect(code128_pruefzeichen(w)).toBe(55);
	});

	it('Ziffern paarweise in Satz C, GS1-128 mit FNC1', () => {
		expect(code128_werte('010952012345678817271231', true).slice(0, 4)).toEqual([105, 102, 1, 9]);
	});

	it('EAN-13 hat 95 Module plus Ruhezonen', () => {
		const b = ean13('4006381333931');
		expect(b.module).toBe(11 + 95 + 7);
		expect(b.balken.reduce((s, x) => s + x.breite, 0)).toBeGreaterThan(20);
		expect(mit_pruefziffer('400638133393')).toBe('4006381333931');
	});
});
