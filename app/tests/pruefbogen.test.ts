/**
 * Prüfbogen (styr-intern #85): Jeder Code auf dem Bogen muss an der Station das
 * auslösen, was neben ihm steht. Geprüft wird der Text, den ein Scanner
 * abliefert, gegen `code_lesen()`; dazu, dass sich jeder Code zeichnen
 * lässt (bwip-js prüft dabei die GS1-Elementfolge nach dem Standard).
 */
import { describe, expect, it } from 'vitest';
import { PRUEF_1D, PRUEF_GS1, PRUEF_GTIN, PRUEF_GTIN_GEWICHT, wie_gescannt, in_klammern } from '#lib/pruefbogen';
import { code_lesen } from '#lib/scan';
import { gs1_lesen, GS } from '#lib/gs1';
import { code128, ean13 } from '#lib/strichcode';
import { zweid_zeichnen } from '#lib/server/pruefbogen';

const ALLE = [...PRUEF_1D, ...PRUEF_GS1];

describe('Prüfbogen', () => {
	it('Prüf-GTINs haben gültige Prüfziffern', () => {
		expect(PRUEF_GTIN).toBe('09520123456788');
		expect(code_lesen(PRUEF_GTIN)).toEqual({ art: 'produkt', gtin: PRUEF_GTIN, quelle: 'ean' });
		expect(code_lesen(PRUEF_GTIN_GEWICHT)).toEqual({ art: 'waage' });
	});

	for (const z of ALLE)
		for (const c of z.codes)
			it(`${z.titel} · ${c.art}: ${z.erwartung.art}`, () => {
				const g = code_lesen(c.gescannt);
				if (z.erwartung.art === 'produkt') expect(g).toMatchObject({ art: 'produkt', gtin: z.erwartung.gtin });
				else expect(g).toEqual({ art: z.erwartung.art });
			});

	it('GS1-Zeilen haben QR, GS1 DataMatrix und GS1-128, mit EAN-13 wo es eine gibt', () => {
		const familien = PRUEF_GS1.filter((z) => z.codes.some((c) => c.art === 'gs1_datamatrix'));
		expect(familien.length).toBe(5);
		for (const z of familien) {
			expect(z.codes.map((c) => c.art).slice(0, 3)).toEqual(['qr', 'gs1_datamatrix', 'gs1_128']);
			const gtin = (code_lesen(z.codes[0].gescannt) as { gtin?: string }).gtin ?? PRUEF_GTIN_GEWICHT;
			expect(z.codes.some((c) => c.art === 'ean13')).toBe(gtin.startsWith('0'));
		}
	});

	it('Digital Link und Elementfolge einer Zeile tragen dieselben Felder', () => {
		for (const z of PRUEF_GS1) {
			const qr = z.codes.find((c) => c.art === 'qr');
			const dm = z.codes.find((c) => c.art === 'gs1_datamatrix');
			if (!qr || !dm) continue;
			const a = gs1_lesen(qr.gescannt);
			const b = gs1_lesen(dm.gescannt);
			expect(a?.art).toBe('gs1');
			expect(b?.art).toBe('gs1');
			if (a?.art === 'gs1' && b?.art === 'gs1') expect(a.gs1.felder).toEqual(b.gs1.felder);
		}
	});

	it('GS steht nur hinter variablen Feldern, auf die etwas folgt', () => {
		expect(wie_gescannt([['01', PRUEF_GTIN], ['10', 'ABC1'], ['21', 'S1']])).toBe(`01${PRUEF_GTIN}10ABC1${GS}21S1`);
		expect(wie_gescannt([['01', PRUEF_GTIN], ['15', '271231']])).toBe(`01${PRUEF_GTIN}15271231`);
		expect(in_klammern([['01', PRUEF_GTIN], ['15', '271200']])).toBe(`(01)${PRUEF_GTIN}(15)271200`);
	});

	it('jeder Code lässt sich zeichnen', () => {
		for (const z of ALLE)
			for (const c of z.codes) {
				if (c.art === 'qr' || c.art === 'gs1_datamatrix') {
					const d = zweid_zeichnen(c.art, c.inhalt);
					expect(d.svg).toMatch(/^<svg /);
					// QR ab Version 1 (21 Module), Data Matrix ab 10.
					expect(Number.isInteger(d.module) && d.module >= 10 && d.module <= 60).toBe(true);
				} else if (c.art === 'ean13') expect(ean13(c.inhalt).module).toBe(113);
				else expect(code128(c.gescannt, c.art === 'gs1_128').module).toBeGreaterThan(50);
			}
	});

	it('bwip-js lehnt eine kaputte Elementfolge ab', () => {
		expect(() => zweid_zeichnen('gs1_datamatrix', '(01)09520123456789')).toThrow();
	});
});
