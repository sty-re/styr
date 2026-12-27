import { describe, expect, it } from 'vitest';
import { einkaufsstand, type Bedarf, type Zustand } from '#lib/server/essensplan';

const b = (zustand: Zustand, stehtAufDerListe = false): Bedarf => ({
	lebensmittelId: 'x',
	name: 'Mehl',
	menge: 1,
	einheit: null,
	aufDerListe: null,
	vorhanden: null,
	zustand,
	stehtAufDerListe,
	rezepte: []
});

describe('einkaufsstand', () => {
	it('sagt „fehlt“, solange etwas nicht auf der Liste steht', () => {
		expect(einkaufsstand([b('da'), b('fehlt', true), b('knapp')])).toBe('fehlt');
	});
	it('sagt „liste“, wenn der Rest schon auf der Liste steht', () => {
		expect(einkaufsstand([b('da'), b('fehlt', true)])).toBe('liste');
	});
	it('sagt „da“ nur, wenn wirklich alles da ist', () => {
		expect(einkaufsstand([b('da'), b('da', true)])).toBe('da');
		expect(einkaufsstand([b('da'), b('unklar')])).toBe('offen');
		expect(einkaufsstand([])).toBe('offen');
	});
});
