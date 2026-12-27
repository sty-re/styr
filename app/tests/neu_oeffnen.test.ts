/** Von selbst neu laden (`lib/neu_oeffnen.ts`): gleich, aber nie im Kreis. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

let geladen = 0;
const speicher = new Map<string, string>();
/** Nach dem Laden weiß die Seite nur noch, was im Speicher liegt. */
const nach_dem_laden = async () => (vi.resetModules(), (await import('#lib/neu_oeffnen')).neu_oeffnen);

beforeEach(() => {
	geladen = 0;
	speicher.clear();
	vi.useFakeTimers();
	vi.stubGlobal('location', { reload: () => void geladen++ });
	vi.stubGlobal('sessionStorage', { getItem: (k: string) => speicher.get(k) ?? null, setItem: (k: string, v: string) => void speicher.set(k, v) });
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

test('gleich, dann in wachsenden Abständen, auch über das Laden hinweg', async () => {
	const wann: number[] = [];
	const ab = Date.now();
	for (let s = 0; s < 100; s++) {
		if ((await nach_dem_laden())()) wann.push(Math.round((Date.now() - ab) / 1000));
		vi.advanceTimersByTime(1000);
	}
	expect(wann).toEqual([0, 3, 13, 43, 73]);
	expect(geladen).toBe(5);
});

test('zwei Minuten später ist es eine neue Störung', async () => {
	for (let i = 0; i < 3; i++) {
		(await nach_dem_laden())();
		vi.advanceTimersByTime(30_000);
	}
	vi.advanceTimersByTime(120_000);
	expect((await nach_dem_laden())()).toBe(true);
	vi.advanceTimersByTime(3000);
	expect((await nach_dem_laden())()).toBe(true);
});

test('ohne Speicher gar nicht: Dann wüsste niemand, dass es eben erst geschah', async () => {
	vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('gesperrt'); }, setItem: () => {} });
	expect((await nach_dem_laden())()).toBe(false);
	expect(geladen).toBe(0);
});
