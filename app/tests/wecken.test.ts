/** Warten, bis der Server wieder antwortet (lib/wecken.ts). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { klaeren, server_abwarten } from '../src/lib/wecken';

vi.mock('../src/lib/pfad', () => ({ pfad: (weg: string) => weg }));

let da = false;
beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('fetch', async () => (da ? new Response('ok') : Promise.reject(new TypeError('Failed to fetch'))));
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
const bald = <T>(p: Promise<T>) => {
	const x: { ist?: T } = {};
	void p.then((r) => (x.ist = r));
	return x;
};

it('wartet einen Augenblick, dann sagt es, dass der Server weg ist', async () => {
	da = false;
	const x = bald(server_abwarten());
	await vi.advanceTimersByTimeAsync(4000);
	expect(x.ist).toBeUndefined();
	await vi.advanceTimersByTimeAsync(2000);
	expect(x.ist).toBe(false);
});

it('klärt, was unklar blieb, so lange es dauert: erst der Server, dann die Liste', async () => {
	da = false;
	let kommt = false;
	const laden = vi.fn(async () => kommt);
	const noch = { hier: true, dort: true };
	const [hier, dort] = [bald(klaeren(laden, () => noch.hier).then(() => 'klar')), bald(klaeren(laden, () => noch.dort).then(() => 'egal'))];
	await vi.advanceTimersByTimeAsync(60_000);
	expect([hier.ist, dort.ist, laden.mock.calls.length]).toEqual([undefined, undefined, 0]);
	noch.dort = false;
	await vi.advanceTimersByTimeAsync(12_000);
	expect([hier.ist, dort.ist]).toEqual([undefined, 'egal']);
	// Der Server ist da, die Liste kommt trotzdem nicht. Dann fragt es in Ruhe weiter.
	da = true;
	await vi.advanceTimersByTimeAsync(30_000);
	expect(hier.ist).toBeUndefined();
	expect(laden.mock.calls.length).toBeLessThan(12);
	kommt = true;
	await vi.advanceTimersByTimeAsync(3100);
	expect(hier.ist).toBe('klar');
});
