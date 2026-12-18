/**
 * Die erzeugte Symboltabelle (lib/symbole.ts, 2026-12-06). Fängt einen
 * Lauf von werkzeuge/symbole.ts ab, der leere oder kaputte Pfade schreibt.
 */
import { describe, expect, it } from 'vitest';
import { bereiche } from '#lib/navigation';
import { SYMBOLE, type Symbolpfad } from '#lib/symbole';

const d = (p: Symbolpfad) => (typeof p === 'string' ? p : p.d);
const eintraege = Object.entries(SYMBOLE) as [string, { strich: Symbolpfad; gefuellt?: Symbolpfad }][];

describe('Symbole', () => {
	it('jeder Pfad beginnt mit einem Zug und enthält nur Pfadzeichen', () => {
		for (const [name, e] of eintraege) {
			for (const p of [e.strich, e.gefuellt].filter((x) => x !== undefined)) {
				expect(d(p), name).toMatch(/^M[\d\s.,\-MLHVCSQTAZmlhvcsqtaz]+$/);
				expect(d(p).length, name).toBeGreaterThan(40);
			}
		}
	});

	it('jeder Bereich der Navigation hat sein Symbol', () => {
		for (const b of bereiche) expect(SYMBOLE[b.symbol], b.symbol).toBeDefined();
	});

	it('die gefüllte Fassung ist eine andere als die Strichfassung', () => {
		const mit = eintraege.filter(([, e]) => e.gefuellt !== undefined);
		expect(mit.length).toBeGreaterThan(5);
		for (const [name, e] of mit) {
			// Entweder ein anderer Pfad oder derselbe als Umriss gezeichnet (Keule).
			const umriss = typeof e.strich !== 'string' && e.strich.umriss !== undefined;
			if (umriss) expect(d(e.gefuellt!), name).toBe(d(e.strich));
			else expect(d(e.gefuellt!), name).not.toBe(d(e.strich));
		}
	});

	it('jeder Bereich der Navigation hat beide Fassungen', () => {
		for (const b of bereiche) expect((SYMBOLE[b.symbol] as { gefuellt?: Symbolpfad }).gefuellt, b.symbol).toBeDefined();
	});
});
