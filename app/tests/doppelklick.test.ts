import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Ein Knopf, mehr braucht es nicht. */
const knopf = (innen: object[] = []) => {
	const k = { closest: () => k, contains: (x: object) => x === k || innen.includes(x) };
	return k;
};

describe('Doppelklick', () => {
	let doppelklick: (e: MouseEvent) => void;
	beforeEach(async () => {
		vi.resetModules();
		({ doppelklick } = await import('#lib/doppelklick'));
	});
	/** Kommt der Klick an? */
	const klick = (target: object, timeStamp: number, clientX = 100, clientY = 100, detail = 1) => {
		const e = { target, timeStamp, clientX, clientY, detail, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
		doppelklick(e as unknown as MouseEvent);
		expect(e.preventDefault.mock.calls.length).toBe(e.stopImmediatePropagation.mock.calls.length);
		return e.preventDefault.mock.calls.length === 0;
	};

	it('zählt kein zweites Mal, wenn inzwischen etwas anderes darunter liegt', () => {
		const [loeschen, naechste] = [knopf(), knopf()];
		expect(klick(loeschen, 1000)).toBe(true);
		expect(klick(naechste, 1120, 103, 98)).toBe(false);
		// Auch beim dritten Mal nicht, und danach wieder.
		expect(klick(naechste, 1500)).toBe(false);
		expect(klick(naechste, 2100)).toBe(true);
	});
	it('zählt, wenn er dasselbe trifft, woanders liegt oder später kommt', () => {
		const [plus, anderer] = [knopf(), knopf()];
		expect([klick(plus, 1000), klick(plus, 1150), klick(plus, 1300)]).toEqual([true, true, true]);
		expect(klick(anderer, 1400, 160)).toBe(true);
		expect(klick(plus, 2000, 160)).toBe(true);
	});
	it('hält Beschriftung und Feld für einen Klick und Enter für keinen Zeiger', () => {
		const feld = knopf();
		const beschriftung = knopf([feld]);
		expect([klick(beschriftung, 1000), klick(feld, 1001), klick(feld, 1200)]).toEqual([true, true, true]);
		// Auch wenn das Feld nicht in der Beschriftung liegt (`for`).
		expect([klick(knopf(), 2000), klick(knopf(), 2001)]).toEqual([true, true]);
		expect(klick(knopf(), 1300, 100, 100, 0)).toBe(true);
	});
	it('merkt sich nichts, wenn der erste ins Leere ging', () => {
		expect(klick({ closest: () => null }, 1000)).toBe(true);
		expect(klick(knopf(), 1100)).toBe(true);
	});
});
