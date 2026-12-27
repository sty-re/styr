/**
 * Scans lesen (2026-12-06, styr-intern #64, #78, #82). Reine Funktionen, ohne
 * Gerät testbar (tests/scan.test.ts).
 *
 * Ein Scanner im Tastaturmodus „tippt“ den Code und schließt mit Enter.
 * Die Stationsseite hört auf `keydown` am Dokument, ohne Eingabefeld.
 *
 * **Belegung.** Scanner tippen ab Werk mit amerikanischer Belegung. Liest
 * man `event.key`, wird auf einem deutsch eingestellten Gerät aus `/`
 * ein `-`, aus `:` ein `Ö`, und Y und Z sind vertauscht – eine
 * Digital-Link-Adresse käme verstümmelt an. Styr liest deshalb
 * `event.code` (die Taste, nicht das Zeichen) und übersetzt sie selbst
 * mit amerikanischer Belegung. Groß und klein kommen aus `shiftKey`, eine
 * eingerastete Feststelltaste spielt damit keine Rolle.
 *
 * **Geschwindigkeit.** Ein Scan ist eine schnelle Zeichenfolge. Liegt
 * zwischen zwei Tasten mehr als `SCHNELL_MS`, beginnt die Zeichenfolge
 * neu – so landet Tippen auf einer Tastatur am Mac nicht als Scan. Im
 * Entwickeln (`langsam_erlaubt`) zählt auch Tippen mit Enter.
 *
 * Die Schwellen sind geschätzt und mit dem Testscanner zu messen.
 */
import { gs1_lesen, gtin14, menge_aus_code, GS } from './gs1';

/** Höchster Abstand zwischen zwei Tasten eines Scans. Mit dem Testscanner messen. */
export const SCHNELL_MS = 70;
/** Kürzester Scan: EAN-8 hat 8 Stellen, Befehle mindestens 6 Zeichen. */
export const MIN_LAENGE = 6;
/** Derselbe Code innerhalb dieser Zeit ist eine Doppellesung (Präsentationsscanner liest nach). */
export const DOPPEL_MS = 700;
/** EAN und QR-Code derselben Packung kommen kurz nacheinander: einmal zählen (styr-intern #82). */
export const ZWEI_CODES_MS = 2000;

/* ------------------------------------------------------------------ */
/* Codes                                                               */
/* ------------------------------------------------------------------ */

/**
 * Befehlscodes von der Befehlskarte (styr-intern #67). Der Vorsatz `STR` kann
 * kein Produktcode sein; nur Großbuchstaben ohne Y und Z, damit sie auch
 * dann ankommen, wenn ein Scanner doch deutsch tippt.
 */
export const BEFEHLE = {
	STREIN: { befehl: 'einraeumen', text: 'Einräumen' },
	STRFERTIG: { befehl: 'fertig', text: 'Fertig' },
	STRRUECK: { befehl: 'rueckgaengig', text: 'Rückgängig' },
	STRMAL2: { befehl: 'mal', faktor: 2, text: '× 2' },
	STRMAL3: { befehl: 'mal', faktor: 3, text: '× 3' },
	STRMAL6: { befehl: 'mal', faktor: 6, text: '× 6' }
} as const;

/**
 * Hauscodes (2026-12-07): eigene Codes für Ware ohne Strichcode (Brot,
 * Eier, Selbstgemachtes), ausgedruckt auf dem Bogen „Ohne Strichcode“.
 * `STRH` und vier Ziffern; der Vorsatz `STR` kann wie bei den Befehlen
 * kein Produktcode sein. Der GS1-Bereich für ladeninterne Nummern
 * (`2…`) ginge nicht: Den lehnt `ist_waage()` als Waage-Etikett ab.
 */
export const HAUSCODE = /^STRH\d{4}$/;

/** Hauscode aus der Nummer: 1 → `STRH0001`. */
export const hauscode = (nummer: number) => `STRH${String(nummer).padStart(4, '0')}`;

/** Ist das ein Hauscode (gespeicherte Form, groß)? */
export const ist_hauscode = (code: string) => HAUSCODE.test(code);

export type Befehl = 'einraeumen' | 'fertig' | 'rueckgaengig' | 'mal';

export type Gelesen =
	| {
			art: 'produkt';
			/** 14 Stellen; bei einem Hauscode der Code selbst (`STRH0001`). */
			gtin: string;
			quelle: 'ean' | 'digital_link' | 'elementfolge' | 'haus';
	  }
	| { art: 'befehl'; befehl: Befehl; faktor?: number }
	/** Waage-Etikett oder Ware mit variablem Maß: jedes Mal ein anderer Code. */
	| { art: 'waage' }
	/** Lesbar, aber kein Produkt (Werbe-QR, Webadresse, Text). */
	| { art: 'kein_produkt' }
	/** Komprimierter Digital Link: erkannt, aber noch nicht entpackt. */
	| { art: 'nicht_lesbar' }
	/** Falsche Prüfziffer oder kaputter Aufbau – eine Fehllesung. */
	| { art: 'unlesbar' };

/**
 * Ladeninterne Nummern (EAN-13 mit 2 vorn, UPC-A mit 2 vorn) tragen Preis
 * oder Gewicht und sind jedes Mal anders. GTIN-14 mit 9 vorn ist Ware mit
 * variablem Maß. Beides bucht Styr nicht (styr-intern #64) – außer der Code
 * trägt neben der GTIN mit 9 auch Gewicht, Volumen oder Stückzahl (styr-intern #83,
 * `code_lesen()`): Dann ist es ein Produkt, und gebucht wird die Menge aus
 * dem Code.
 */
export function ist_waage(g14: string): boolean {
	return g14.startsWith('02') || g14.startsWith('002') || g14.startsWith('9');
}

/** 14 Stellen → zum Anzeigen und für Open Food Facts: EAN-13, bei EAN-8 die 8 Stellen. */
export function gtin_anzeigen(g14: string): string {
	if (/^0{6}\d{8}$/.test(g14)) return g14.slice(6);
	return g14.length === 14 && g14.startsWith('0') ? g14.slice(1) : g14;
}

/** Was ist diese Zeichenkette? Siehe `Gelesen`. */
export function code_lesen(eingabe: string): Gelesen {
	const text = eingabe.trim();
	if (!text) return { art: 'unlesbar' };

	// Befehle: groß und klein gleich, sonst kehrte eine Feststelltaste sie um.
	const gross = text.toUpperCase();
	if (Object.hasOwn(BEFEHLE, gross)) {
		const b = BEFEHLE[gross as keyof typeof BEFEHLE];
		return 'faktor' in b ? { art: 'befehl', befehl: b.befehl, faktor: b.faktor } : { art: 'befehl', befehl: b.befehl };
	}
	if (HAUSCODE.test(gross)) return { art: 'produkt', gtin: gross, quelle: 'haus' };

	// EAN-13, EAN-8, UPC-A, GTIN-14 (auch ITF-14 vom Umkarton).
	if (/^\d+$/.test(text) && [8, 12, 13, 14].includes(text.length)) {
		const g = gtin14(text);
		if (!g) return { art: 'unlesbar' };
		return ist_waage(g) ? { art: 'waage' } : { art: 'produkt', gtin: g, quelle: 'ean' };
	}

	const gs1 = gs1_lesen(text);
	if (gs1?.art === 'gs1') {
		const { gtin, art, felder } = gs1.gs1;
		// Variables Maß mit Menge im Code (styr-intern #83): bucht wie jedes Produkt.
		const mit_menge = gtin.startsWith('9') && menge_aus_code(felder) !== null;
		return ist_waage(gtin) && !mit_menge ? { art: 'waage' } : { art: 'produkt', gtin, quelle: art };
	}
	if (gs1?.art === 'komprimiert') return { art: 'nicht_lesbar' };
	if (gs1?.art === 'kaputt') return { art: 'unlesbar' };

	// Eine Ziffernfolge anderer Länge ist eine Fehllesung, alles andere
	// (Werbe-QR, Gewinnspiel, Text) schlicht kein Produktcode.
	return /^\d+$/.test(text) ? { art: 'unlesbar' } : { art: 'kein_produkt' };
}

/* ------------------------------------------------------------------ */
/* Tastatur                                                            */
/* ------------------------------------------------------------------ */

/** Amerikanische Belegung: Taste → [ohne Umschalt, mit Umschalt]. */
const US: Record<string, [string, string]> = {
	Minus: ['-', '_'],
	Equal: ['=', '+'],
	BracketLeft: ['[', '{'],
	BracketRight: [']', '}'],
	Backslash: ['\\', '|'],
	Semicolon: [';', ':'],
	Quote: ["'", '"'],
	Backquote: ['`', '~'],
	Comma: [',', '<'],
	Period: ['.', '>'],
	Slash: ['/', '?'],
	Space: [' ', ' '],
	IntlBackslash: ['\\', '|'],
	NumpadDecimal: ['.', '.'],
	NumpadDivide: ['/', '/'],
	NumpadMultiply: ['*', '*'],
	NumpadSubtract: ['-', '-'],
	NumpadAdd: ['+', '+']
};
const ZIFFERN_UMSCHALT = ')!@#$%^&*(';
for (let i = 0; i < 10; i++) {
	US[`Digit${i}`] = [String(i), ZIFFERN_UMSCHALT[i]];
	US[`Numpad${i}`] = [String(i), String(i)];
}
for (const b of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') US[`Key${b}`] = [b.toLowerCase(), b];

export type Taste = {
	code: string;
	key: string;
	shiftKey: boolean;
	ctrlKey: boolean;
	altKey: boolean;
	metaKey: boolean;
};

/**
 * Das Zeichen einer Taste nach amerikanischer Belegung. `Strg+]` ist GS
 * (ASCII 29), so schicken es manche Scanner im Tastaturmodus. Tasten
 * ohne Zeichen (Umschalt, Pfeile) geben null.
 */
export function zeichen_von_taste(t: Taste): string | null {
	if (t.ctrlKey && t.code === 'BracketRight') return GS;
	if (t.ctrlKey || t.metaKey || t.altKey) return null;
	const paar = US[t.code];
	if (paar) return paar[t.shiftKey ? 1 : 0];
	// Unbekannte Taste (anderes Gerät, leerer `code`): dann eben das Zeichen.
	return t.key.length === 1 ? t.key : null;
}

/**
 * Sammelt Tasten zu Scans. `taste()` gibt beim Enter den fertigen Scan
 * zurück, sonst null. Die Zeit kommt von außen, damit sich das testen
 * lässt.
 */
export class ScanLeser {
	private puffer = '';
	private letzte = -Infinity;
	private abstaende: number[] = [];

	constructor(private readonly langsam_erlaubt = false) {}

	taste(t: Taste, zeit: number): string | null {
		const abstand = zeit - this.letzte;
		this.letzte = zeit;

		if (t.code === 'Enter' || t.code === 'NumpadEnter' || t.key === 'Enter') {
			const text = this.puffer;
			const schnell = this.abstaende.every((a) => a <= SCHNELL_MS) && abstand <= SCHNELL_MS * 2;
			this.zuruecksetzen();
			if (text.length < MIN_LAENGE && !(this.langsam_erlaubt && text.length > 0)) return null;
			return schnell || this.langsam_erlaubt ? text : null;
		}

		const z = zeichen_von_taste(t);
		if (z === null) return null;
		// Lange Pause: Hier beginnt etwas Neues.
		if (abstand > SCHNELL_MS && !this.langsam_erlaubt) {
			this.puffer = '';
			this.abstaende = [];
		} else if (this.puffer.length > 0) {
			this.abstaende.push(abstand);
		}
		// Ein Digital Link hat 50 bis 80 Zeichen; mehr ist kein Scan.
		if (this.puffer.length >= 400) this.zuruecksetzen();
		this.puffer += z;
		return null;
	}

	zuruecksetzen() {
		this.puffer = '';
		this.abstaende = [];
	}
}

/**
 * Schlüssel für die Doppelsperre: die GTIN, damit EAN und QR derselben
 * Packung einmal zählen. Bei Ware mit variablem Maß (styr-intern #83) der ganze Text –
 * zwei Stücke Käse von der Theke haben dieselbe GTIN, aber jedes sein
 * eigenes Gewicht.
 */
export function sperr_schluessel(g: Extract<Gelesen, { art: 'produkt' }>, text: string): string {
	return g.gtin.startsWith('9') && g.quelle !== 'ean' && g.quelle !== 'haus' ? text.trim() : g.gtin;
}

/**
 * Doppellesung (styr-intern #64, #82): Derselbe Code kurz hintereinander zählt
 * einmal. Verglichen wird die GTIN, nicht die gelesene Zeichenkette –
 * EAN und QR-Code derselben Packung sind zwei Texte, aber eine Ware.
 */
export class DoppelSperre {
	private zuletzt: { schluessel: string; quelle: string; zeit: number } | null = null;

	/**
	 * `mindestens`: kürzeste Lücke für einen neuen Scan desselben Codes. Die
	 * Kamera (styr-intern #76) sieht eine Packung, solange sie im Bild ist, viele
	 * Male in der Sekunde – erst wenn sie so lange weg war, zählt sie neu.
	 */
	constructor(private readonly mindestens = 0) {}

	/** true, wenn der Scan neu ist; false bei einer Doppellesung. */
	neu(schluessel: string, quelle: string, zeit: number): boolean {
		const z = this.zuletzt;
		this.zuletzt = { schluessel, quelle, zeit };
		if (!z || z.schluessel !== schluessel) return true;
		const fenster = Math.max(z.quelle === quelle ? DOPPEL_MS : ZWEI_CODES_MS, this.mindestens);
		return zeit - z.zeit > fenster;
	}
}
