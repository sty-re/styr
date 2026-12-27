/**
 * Menge und Einheit zum Anzeigen (2026-12-04).
 *
 * Bis dahin hatten Liste, Vorrat, Essen und Rezept je eine eigene Kopie,
 * zwei davon ohne Runden (aus 0,1 + 0,2 wurde "0,30000000000000004").
 * Und die Einheit stand, wie sie gespeichert war: "1 Kisten".
 *
 * Gebinde passen sich deshalb der Zahl an: genau 1 in der Einzahl, alles
 * andere in der Mehrzahl ("1 Kiste", "2 Kisten", "1,5 Packungen").
 * Einheiten ohne eigene Mehrzahl (g, Stück, Bund, Becher) und fremde
 * Einheiten bleiben, wie sie sind.
 *
 * Gespeichert wird seit 2026-12-06 (styr-intern #12, Migration 0011) immer die
 * Einzahl, die `einheit_grundform()` liefert: Vorher stand getippt
 * "Dosen" neben "Dose", und Vorrat, Essensplan und Rezept hielten das für
 * zwei Einheiten.
 */
const PAARE: [string, string][] = [
	['Packung', 'Packungen'],
	['Karton', 'Kartons'],
	['Kiste', 'Kisten'],
	['Dose', 'Dosen'],
	['Glas', 'Gläser'],
	['Flasche', 'Flaschen'],
	['Tüte', 'Tüten'],
	['Schale', 'Schalen'],
	['Tafel', 'Tafeln'],
	['Rolle', 'Rollen'],
	['Scheibe', 'Scheiben'],
	['Prise', 'Prisen'],
	['Zehe', 'Zehen'],
	['Kopf', 'Köpfe'],
	['Netz', 'Netze'],
	['Tasse', 'Tassen'],
	['Stange', 'Stangen'],
	['Zweig', 'Zweige'],
	['Stiel', 'Stiele'],
	['Knolle', 'Knollen'],
	['Kasten', 'Kästen']
];

const EINZAHL = new Map(PAARE.map(([eins, viele]) => [viele, eins]));
const MEHRZAHL = new Map(PAARE.map(([eins, viele]) => [eins, viele]));
const EINZAHL_KLEIN = new Map(PAARE.map(([eins, viele]) => [viele.toLowerCase(), eins.toLowerCase()]));

/** "Dosen" → "Dose", "g" → "g": die Form, in der Styr speichert und vergleicht. */
export function einheit_grundform(einheit: string): string;
export function einheit_grundform(einheit: string | null): string | null;
export function einheit_grundform(einheit: string | null): string | null {
	return einheit === null ? null : (EINZAHL.get(einheit) ?? einheit);
}

/** Dieselbe Einheit, gleich ob Einzahl, Mehrzahl oder anders geschrieben ("dosen"). */
export function gleiche_einheit(a: string | null, b: string | null): boolean {
	if (a === null || b === null) return a === b;
	const klein = (e: string) => EINZAHL_KLEIN.get(e.toLowerCase()) ?? e.toLowerCase();
	return klein(a) === klein(b);
}

/** "Kisten" bei 1 → "Kiste", "Dose" bei 3 → "Dosen". */
export function einheit_fuer(menge: number, einheit: string): string {
	return menge === 1 ? (EINZAHL.get(einheit) ?? einheit) : (MEHRZAHL.get(einheit) ?? einheit);
}

const mit_komma = (menge: number, stellen: number) => String(Number(menge.toFixed(stellen))).replace('.', ',');

/** 2 → "2", 1.5 → "1,5", 0.1 + 0.2 → "0,3". Was so auf 0 fiele, bekommt eine Stelle mehr: 0.004 → "0,004". */
export function zahl_zeigen(menge: number): string {
	return mit_komma(menge, Math.abs(menge) < 0.005 ? 3 : 2);
}

/** So genau, wie Styr speichert, für Eingabefelder: 0.195 → "0,195". Gerundet änderte „Sichern“ die Menge, ohne dass jemand sie angefasst hat. */
export const zahl_genau = (menge: number): string => mit_komma(menge, 3);

/**
 * "500 g", "1 Kiste", "3" – ohne Menge leer. Ein Posten ohne Zahl erbt
 * die Standardeinheit seines Lebensmittels (`einheit_waehlen`), allein
 * sagt die aber nichts: "Hefe · Stück" (styr-intern #10).
 */
export function menge_zeigen(menge: number | null, einheit: string | null): string {
	if (menge === null) return '';
	const zahl = zahl_zeigen(menge);
	return einheit ? `${zahl} ${einheit_fuer(menge, einheit)}` : zahl;
}

/** Dasselbe für ein Eingabefeld, ungerundet (`zahl_genau`). */
export const menge_genau = (menge: number | null, einheit: string | null): string =>
	menge === null ? '' : [zahl_genau(menge), einheit ? einheit_fuer(menge, einheit) : ''].filter(Boolean).join(' ');

/** Kilo und Liter in die kleine Einheit: nur das Komma verschiebt sich. */
const TAUSENDSTEL: Record<string, string> = { kg: 'g', l: 'ml' };

/**
 * Eine Menge aus einem Code in die Einheit des Produkts (2026-12-18, styr-intern #83).
 * Gewicht steht im Code immer in kg, Volumen in l; geführt wird oft in g
 * oder ml. **Die einzige Stelle, an der Styr umrechnet** (entschieden
 * am 2026-12-18): Vorrat, Essensplan und Rezepte halten g und kg weiter
 * für zwei Einheiten, siehe `gleiche_einheit()`.
 *
 * `in_einheit(0.195, 'kg', 'g')` → 195. Null, wenn die Einheiten nicht
 * zueinander passen (kg nach Packung).
 */
export function in_einheit(menge: number, von: string, nach: string): number | null {
	const runden = (x: number) => Number(x.toFixed(6));
	if (gleiche_einheit(von, nach)) return menge;
	if (TAUSENDSTEL[von] === nach) return runden(menge * 1000);
	if (TAUSENDSTEL[nach] === von) return runden(menge / 1000);
	return null;
}
