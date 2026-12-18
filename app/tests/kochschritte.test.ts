/**
 * Zubereitung in Schritte (lib/kochschritte.ts, 2026-12-04).
 */
import { describe, expect, it } from 'vitest';
import { kochschritte, teilschritte } from '#lib/kochschritte';

describe('Kochschritte', () => {
	it('leer ist leer', () => {
		expect(kochschritte(null)).toEqual([]);
		expect(kochschritte('  \n ')).toEqual([]);
	});

	it('Leerzeilen trennen, Nummern fallen weg (Rezeptimport)', () => {
		expect(kochschritte('1. Rühren.\n\n2. Backen.')).toEqual([
			{ abschnitt: null, text: 'Rühren.' },
			{ abschnitt: null, text: 'Backen.' }
		]);
	});

	it('ohne Leerzeilen trennt jede Zeile', () => {
		expect(kochschritte('Zwiebeln schneiden\nAnbraten\r\nAblöschen').map((s) => s.text)).toEqual([
			'Zwiebeln schneiden',
			'Anbraten',
			'Ablöschen'
		]);
	});

	it('Zeilen eines Absatzes bleiben ein Schritt', () => {
		expect(kochschritte('Teig rühren,\ndann ruhen lassen.\n\nBacken.')).toEqual([
			{ abschnitt: null, text: 'Teig rühren, dann ruhen lassen.' },
			{ abschnitt: null, text: 'Backen.' }
		]);
	});

	it('Abschnittsüberschriften hängen am nächsten Schritt', () => {
		expect(kochschritte('Teig:\n\n1. Kneten.\n\n2. Ruhen.\n\nBelag:\nBelegen.')).toEqual([
			{ abschnitt: 'Teig', text: 'Kneten.' },
			{ abschnitt: null, text: 'Ruhen.' },
			{ abschnitt: 'Belag', text: 'Belegen.' }
		]);
	});

	it('ein Satz mit Doppelpunkt ist keine Überschrift', () => {
		expect(kochschritte('Dazu passt: Reis. Oder Brot:')[0].abschnitt).toBeNull();
	});
});

describe('Teilschritte: je Bildschirm ein Satz', () => {
	it('trennt Sätze', () => {
		expect(
			teilschritte('Hackfleisch dazugeben und 8 Minuten anbraten. Tomaten dazu, salzen und 20 Minuten köcheln lassen.')
		).toEqual(['Hackfleisch dazugeben und 8 Minuten anbraten.', 'Tomaten dazu, salzen und 20 Minuten köcheln lassen.']);
		expect(teilschritte('Abschmecken! Dann servieren.')).toEqual(['Abschmecken!', 'Dann servieren.']);
	});
	it('ein Satz bleibt ein Satz, auch ohne Punkt', () => {
		expect(teilschritte('Zwiebeln schneiden')).toEqual(['Zwiebeln schneiden']);
		expect(teilschritte('45 Minuten backen, danach 10 Minuten ruhen lassen.')).toHaveLength(1);
	});
	it('ein Satz darf mit einer Zahl beginnen', () => {
		expect(teilschritte('Butter schmelzen. 3 Minuten rühren.')).toEqual(['Butter schmelzen.', '3 Minuten rühren.']);
	});
	it('nicht nach Abkürzungen', () => {
		expect(teilschritte('Ca. 20 Minuten köcheln.')).toHaveLength(1);
		expect(teilschritte('Mit Käse, z. B. Gouda, bestreuen.')).toHaveLength(1);
		expect(teilschritte('Etwa 10 Min. Ruhen lassen. Servieren.')).toEqual(['Etwa 10 Min. Ruhen lassen.', 'Servieren.']);
	});
	it('nicht nach einer Zahl mit Punkt', () => {
		expect(teilschritte('Die 2. Hälfte der Soße darübergeben.')).toHaveLength(1);
	});
	it('Kommazahlen und Temperaturen bleiben ganz', () => {
		expect(teilschritte('1.5 l Milch erwärmen. Bei 180 °C backen.')).toEqual(['1.5 l Milch erwärmen.', 'Bei 180 °C backen.']);
	});
});
