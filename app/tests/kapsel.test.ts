/** Tab-Kapsel am iPhone: wann sie schrumpft und wann sie wächst. */
import { describe, expect, it } from 'vitest';
import { kapsel_gross, kapsel_rollen, type Kapsel } from '#lib/kapsel';

const MAX = 1000;
const rollen = (k: Kapsel, ...stellen: number[]) =>
	stellen.reduce((z, y) => kapsel_rollen(z, y, MAX), k);

describe('kapsel_rollen', () => {
	it('schrumpft beim Runterscrollen und wächst beim Hochscrollen', () => {
		const unten = rollen(kapsel_gross(0), 10, 30, 60, 300);
		expect(unten.klein).toBe(true);
		expect(rollen(unten, 292).klein).toBe(true);
		expect(rollen(unten, 292, 280).klein).toBe(false);
	});

	it('zählt auch langsames Scrollen zusammen', () => {
		const langsam = Array.from({ length: 20 }, (_, i) => 101 + i);
		expect(rollen(kapsel_gross(100), ...langsam).klein).toBe(true);
	});

	it('zappelt nicht bei kleinen Bewegungen', () => {
		expect(rollen(kapsel_gross(200), 208, 201, 210, 203).klein).toBe(false);
		expect(rollen({ klein: true, wende: 200 }, 192, 199, 190, 198).klein).toBe(true);
	});

	it('ist oben immer groß, auch beim Überziehen', () => {
		expect(rollen({ klein: true, wende: 30 }, 20).klein).toBe(false);
		expect(rollen(kapsel_gross(0), -80, -20, 0).klein).toBe(false);
	});

	it('bleibt klein, wenn die Seite am Ende zurückfedert', () => {
		expect(rollen(kapsel_gross(900), 1000, 1080, 1030, 1000).klein).toBe(true);
	});

	it('bleibt groß, wenn eine Seite an ihrer alten Stelle wieder aufgeht', () => {
		expect(rollen(kapsel_gross(800), 800, 801, 800).klein).toBe(false);
	});
});
