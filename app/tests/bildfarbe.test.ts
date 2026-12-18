/** Farbton des Rezeptfotos für den Schein im Kochmodus (2026-12-14). */
import { describe, expect, it } from 'vitest';
import { farbton } from '#lib/bildfarbe';

const px = (...farben: [number, number, number][]) => farben.flatMap((f) => [...f, 255]);

describe('farbton', () => {
	it('findet die kräftige Farbe zwischen Weiß, Grau und Schwarz', () => {
		const f = farbton(px([255, 255, 255], [120, 120, 120], [10, 10, 10], [200, 60, 20]))!;
		expect(f.ton).toBe(13);
		expect(f.saettigung).toBe(60);
	});
	it('rechnet über die Null hinweg: zwei Rottöne ergeben Rot', () => {
		expect([0, 359]).toContain(farbton(px([200, 0, 20], [200, 20, 0]))!.ton);
	});
	it('bunt durcheinander ergibt kaum Farbe, ein graues Foto keine', () => {
		expect(farbton(px([255, 0, 0], [0, 255, 0], [0, 0, 255]))!.saettigung).toBe(0);
		expect(farbton(px([128, 128, 128]))).toBeNull();
	});
});
