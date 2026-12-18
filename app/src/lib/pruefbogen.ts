/**
 * Prüfbogen zum Ausdrucken (2026-12-06, styr-intern #85): Codes, mit denen sich
 * Scanner, Leser und Doppelsperre testen lassen, bevor es Packungen mit
 * QR-Code im Laden gibt.
 *
 * Hier steht nur, **was** in jedem Code steht und was die Station daraus
 * machen soll. Gezeichnet wird anderswo: 1D-Codes von lib/strichcode.ts,
 * QR und Data Matrix auf dem Server von lib/server/pruefbogen.ts.
 *
 * `gescannt` ist der Text, den ein Scanner im Tastaturmodus abliefert:
 * ohne Klammern, ohne führendes FNC1, mit GS hinter jedem Feld variabler
 * Länge, auf das noch etwas folgt. tests/pruefbogen.test.ts schickt
 * jeden davon durch `code_lesen()` und prüft die Erwartung – so bleibt
 * der Bogen ehrlich, wenn sich der Leser ändert.
 *
 * GTINs aus dem Beispielbereich von GS1 (Präfix 952), dieselben wie in
 * app/werkzeuge/testdaten.ts. Auf einer Anlage ohne Testdaten fragt die
 * Station bei ihnen nach dem Produkt, statt zu buchen.
 */
import { GS } from './gs1';
import { mit_pruefziffer } from './strichcode';

/** Tomaten, 1 Dose (Testdaten). */
export const PRUEF_GTIN = '0' + mit_pruefziffer('952012345678');
/** Ware mit variablem Maß: Indikator 9. In den Testdaten Hackfleisch von der Theke, in g (styr-intern #83). */
export const PRUEF_GTIN_GEWICHT = mit_pruefziffer('9952012345678');

export type Codeart = 'qr' | 'gs1_datamatrix' | 'gs1_128' | 'ean13' | 'code128';

export type Pruefcode = {
	art: Codeart;
	/** Was im Code steht: Adresse, Elementfolge mit Klammern, EAN-Ziffern, Text. */
	inhalt: string;
	/** Was der Scanner tippt. */
	gescannt: string;
};

export type Erwartung =
	| { art: 'produkt'; gtin: string }
	| { art: 'waage' }
	| { art: 'kein_produkt' };

export type Pruefzeile = {
	titel: string;
	/** Was an der Station zu sehen sein soll. */
	erwartet: string;
	erwartung: Erwartung;
	codes: Pruefcode[];
};

/** Felder variabler Länge, die auf dem Bogen vorkommen. */
const VARIABEL = new Set(['10', '21']);

type Feld = [ai: string, wert: string];

/** Felder → "(01)…(10)…" für den Erzeuger. */
export function in_klammern(felder: Feld[]): string {
	return felder.map(([ai, w]) => `(${ai})${w}`).join('');
}

/** Felder → Text vom Scanner: GS nur hinter variablen Feldern, auf die noch etwas folgt. */
export function wie_gescannt(felder: Feld[]): string {
	return felder.map(([ai, w], i) => ai + w + (VARIABEL.has(ai) && i < felder.length - 1 ? GS : '')).join('');
}

/** Dieselben Felder als QR (Digital Link), GS1 DataMatrix, GS1-128 und, wo es eine gibt, EAN-13. */
function familie(adresse: string, felder: Feld[]): Pruefcode[] {
	const gtin = felder[0][1];
	const codes: Pruefcode[] = [
		{ art: 'qr', inhalt: adresse, gescannt: adresse },
		{ art: 'gs1_datamatrix', inhalt: in_klammern(felder), gescannt: wie_gescannt(felder) },
		{ art: 'gs1_128', inhalt: in_klammern(felder), gescannt: wie_gescannt(felder) }
	];
	// Eine EAN-13 gibt es nur zu GTINs mit 0 vorn; Ware mit variablem Maß hat keine.
	if (gtin.startsWith('0')) codes.push({ art: 'ean13', inhalt: gtin.slice(1), gescannt: gtin.slice(1) });
	return codes;
}

const G = PRUEF_GTIN;
const TOMATEN: Erwartung = { art: 'produkt', gtin: G };
const BUCHT = 'bucht Tomaten, mit Datum, Los oder Seriennummer an der Packung';

/** Erster Teil: 1D-Codes, die jeder Scanner liest. */
export const PRUEF_1D: Pruefzeile[] = [
	{
		titel: 'EAN-13, bekanntes Produkt',
		erwartet: 'bucht Tomaten (Testdaten)',
		erwartung: TOMATEN,
		codes: [{ art: 'ean13', inhalt: G.slice(1), gescannt: G.slice(1) }]
	},
	{
		titel: 'EAN-13, unbekanntes Produkt',
		erwartet: 'öffnet „Neues Produkt“',
		erwartung: { art: 'produkt', gtin: '0' + mit_pruefziffer('952012345999') },
		codes: [{ art: 'ean13', inhalt: mit_pruefziffer('952012345999'), gescannt: mit_pruefziffer('952012345999') }]
	},
	{
		titel: 'Waage-Etikett',
		erwartet: '„Frischware“, bucht nichts',
		erwartung: { art: 'waage' },
		codes: [{ art: 'ean13', inhalt: mit_pruefziffer('212345601995'), gescannt: mit_pruefziffer('212345601995') }]
	},
	{
		titel: 'Digital Link als Code 128 (Test der Belegung)',
		erwartet: 'bucht Tomaten; kommt / als - an, stimmt die Belegung nicht',
		erwartung: TOMATEN,
		codes: [
			{
				art: 'code128',
				inhalt: `https://id.gs1.org/01/${G}/10/aB1?17=271231`,
				gescannt: `https://id.gs1.org/01/${G}/10/aB1?17=271231`
			}
		]
	},
	{
		titel: 'Hauscode (Ware ohne Strichcode)',
		erwartet: 'fragt nach dem Lebensmittel, solange STRH0000 keinem zugeordnet ist; fragt nie Open Food Facts',
		erwartung: { art: 'produkt', gtin: 'STRH0000' },
		codes: [{ art: 'code128', inhalt: 'STRH0000', gescannt: 'STRH0000' }]
	}
];

/** Zweiter Teil: GS1 in allen Schreibweisen, je Zeile derselbe Inhalt. */
export const PRUEF_GS1: Pruefzeile[] = [
	{
		titel: 'Mindestens haltbar bis 31.12.2027',
		erwartet: BUCHT,
		erwartung: TOMATEN,
		codes: familie(`https://id.gs1.org/01/${G}?15=271231`, [['01', G], ['15', '271231']])
	},
	{
		titel: 'Zu verbrauchen bis 31.12.2027',
		erwartet: BUCHT,
		erwartung: TOMATEN,
		codes: familie(`https://id.gs1.org/01/${G}?17=271231`, [['01', G], ['17', '271231']])
	},
	{
		titel: 'Los und Seriennummer',
		erwartet: BUCHT,
		erwartung: TOMATEN,
		codes: familie(`https://id.gs1.org/01/${G}/10/ABC1/21/S1`, [['01', G], ['10', 'ABC1'], ['21', 'S1']])
	},
	{
		titel: 'Datum mit Tag 00 (nur der Monat: Dezember 2027)',
		erwartet: BUCHT,
		erwartung: TOMATEN,
		codes: familie(`https://id.gs1.org/01/${G}?15=271200`, [['01', G], ['15', '271200']])
	},
	{
		titel: 'Gewicht im Code: 0,500 kg, Ware mit variablem Maß',
		erwartet: 'bucht 500 g Hackfleisch (Testdaten), das Gewicht aus dem Code',
		erwartung: { art: 'produkt', gtin: PRUEF_GTIN_GEWICHT },
		codes: familie(`https://id.gs1.org/01/${PRUEF_GTIN_GEWICHT}?3103=000500`, [
			['01', PRUEF_GTIN_GEWICHT],
			['3103', '000500']
		])
	},
	{
		titel: 'Variables Maß ohne Gewicht (Gegenprobe)',
		erwartet: '„Frischware“, bucht nichts',
		erwartung: { art: 'waage' },
		codes: [
			{
				art: 'qr',
				inhalt: `https://id.gs1.org/01/${PRUEF_GTIN_GEWICHT}?3922=0299`,
				gescannt: `https://id.gs1.org/01/${PRUEF_GTIN_GEWICHT}?3922=0299`
			}
		]
	},
	{
		titel: 'Eigene Domain mit Pfadteilen vor /01/',
		erwartet: 'bucht Tomaten',
		erwartung: TOMATEN,
		codes: [
			{
				art: 'qr',
				inhalt: `https://example.com/produkte/de/01/${G}/10/ABC1`,
				gescannt: `https://example.com/produkte/de/01/${G}/10/ABC1`
			}
		]
	},
	{
		titel: 'Werbe-Adresse (Gegenprobe)',
		erwartet: '„Kein Produktcode“',
		erwartung: { art: 'kein_produkt' },
		codes: [
			{ art: 'qr', inhalt: 'https://example.com/gewinnspiel', gescannt: 'https://example.com/gewinnspiel' },
			{ art: 'code128', inhalt: 'https://example.com/gewinnspiel', gescannt: 'https://example.com/gewinnspiel' }
		]
	}
];

export const CODEART_NAME: Record<Codeart, string> = {
	qr: 'QR (Digital Link)',
	gs1_datamatrix: 'GS1 DataMatrix',
	gs1_128: 'GS1-128',
	ean13: 'EAN-13',
	code128: 'Code 128'
};
