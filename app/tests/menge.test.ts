import { describe, expect, it } from 'vitest';
import { einheit_grundform, gleiche_einheit, menge_zeigen } from '../src/lib/menge';
import { menge_zerlegen } from '../src/lib/eingabe';

describe('Mengenanzeige', () => {
	it('passt Gebinde der Zahl an', () => {
		expect(menge_zeigen(1, 'Kisten')).toBe('1 Kiste');
		expect(menge_zeigen(2, 'Kiste')).toBe('2 Kisten');
		expect(menge_zeigen(1, 'Gläser')).toBe('1 Glas');
		expect(menge_zeigen(1.5, 'Packung')).toBe('1,5 Packungen');
		expect(menge_zeigen(2, 'Dosen')).toBe('2 Dosen');
	});

	it('lässt Maße, Stück und fremde Einheiten stehen', () => {
		expect(menge_zeigen(500, 'g')).toBe('500 g');
		expect(menge_zeigen(1, 'Stück')).toBe('1 Stück');
		expect(menge_zeigen(1, 'Bund')).toBe('1 Bund');
		expect(menge_zeigen(1, 'Kanister')).toBe('1 Kanister');
	});

	it('rundet und zeigt Komma', () => {
		expect(menge_zeigen(0.1 + 0.2, 'kg')).toBe('0,3 kg');
		expect(menge_zeigen(3, null)).toBe('3');
		// Ohne Zahl sagt die Einheit allein nichts ("Hefe · Stück", styr-intern #10).
		expect(menge_zeigen(null, 'Dose')).toBe('');
		expect(menge_zeigen(null, 'Stück')).toBe('');
		expect(menge_zeigen(null, null)).toBe('');
	});

	it('liest die Mehrzahl beim Tippen und speichert die Einzahl', () => {
		expect(menge_zerlegen('3 kisten')).toEqual({ menge: 3, einheit: 'Kiste' });
		expect(menge_zerlegen('2 tüten')).toEqual({ menge: 2, einheit: 'Tüte' });
		expect(menge_zerlegen('2 Köpfe')).toEqual({ menge: 2, einheit: 'Kopf' });
		expect(menge_zerlegen('1 1/2 l')).toEqual({ menge: 1.5, einheit: 'l' });
		expect(menge_zerlegen('1.000 g')).toEqual({ menge: 1000, einheit: 'g' });
		expect(menge_zerlegen('½')).toEqual({ menge: 0.5, einheit: null });
	});

	it('vergleicht Einzahl und Mehrzahl als dieselbe Einheit (styr-intern #12)', () => {
		expect(einheit_grundform('Dosen')).toBe('Dose');
		expect(einheit_grundform('Köpfe')).toBe('Kopf');
		expect(einheit_grundform('g')).toBe('g');
		expect(einheit_grundform(null)).toBe(null);
		expect(gleiche_einheit('Dose', 'Dosen')).toBe(true);
		expect(gleiche_einheit('gläser', 'Glas')).toBe(true);
		expect(gleiche_einheit('Dose', 'Glas')).toBe(false);
		expect(gleiche_einheit(null, 'g')).toBe(false);
	});
});
