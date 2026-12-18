/**
 * Abhaken mit Verzögerung (lib/abhaken.svelte.ts): Was geht wann hinaus?
 * Die Fälle aus der Prüfung vom 2026-12-05 (styr-intern #8, #9).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Abhaken, HALTEN_MS } from '#lib/abhaken.svelte';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Ein Server, der jede Anfrage erst nach `dauer` ms beantwortet. */
function langsamer_server(dauer: number) {
	const gesendet: boolean[] = [];
	let stand = false;
	const senden = vi.fn(async (_id: string, ziel: boolean) => {
		gesendet.push(ziel);
		await new Promise((r) => setTimeout(r, dauer));
		stand = ziel;
		return true;
	});
	return { senden, gesendet, stand: () => stand };
}

describe('Abhaken', () => {
	it('schickt nach der Wartezeit genau einmal', async () => {
		const s = langsamer_server(100);
		const a = new Abhaken(s.senden);
		a.tippen('x', false);
		expect(a.ist('x', false)).toBe(true);
		await vi.advanceTimersByTimeAsync(HALTEN_MS + 200);
		expect(s.gesendet).toEqual([true]);
	});

	it('zweimal getippt in der Wartezeit: nichts zu senden', async () => {
		const s = langsamer_server(100);
		const a = new Abhaken(s.senden);
		a.tippen('x', false);
		a.tippen('x', false);
		await vi.advanceTimersByTimeAsync(HALTEN_MS + 200);
		expect(s.gesendet).toEqual([]);
		expect(a.ist('x', false)).toBe(false);
	});

	it('nimmt einen Haken zurück, der noch unterwegs ist (styr-intern #8)', async () => {
		const s = langsamer_server(3000);
		const a = new Abhaken(s.senden);
		a.tippen('x', false);
		// Wartezeit vorbei, die Anfrage läuft noch.
		await vi.advanceTimersByTimeAsync(HALTEN_MS + 100);
		expect(s.gesendet).toEqual([true]);
		// Der Server ist noch nicht neu geladen: vom_server = false.
		a.tippen('x', false);
		expect(a.ist('x', false)).toBe(false);
		await vi.advanceTimersByTimeAsync(10_000);
		// Das Zurücknehmen geht hinaus – nach dem ersten, nicht daneben.
		expect(s.gesendet).toEqual([true, false]);
		expect(s.stand()).toBe(false);
		expect(a.ist('x', false)).toBe(false);
	});

	it('vergisst den wartenden Haken einer gelöschten Zeile (styr-intern #9)', async () => {
		const s = langsamer_server(100);
		const a = new Abhaken(s.senden);
		a.tippen('x', false);
		a.vergessen('x');
		await vi.advanceTimersByTimeAsync(HALTEN_MS + 200);
		expect(s.gesendet).toEqual([]);
		expect(a.wartet('x')).toBe(false);
	});

	it('schickt beim Verlassen sofort, statt zu warten', async () => {
		const s = langsamer_server(10);
		const a = new Abhaken(s.senden);
		a.tippen('x', false);
		a.alles_senden(() => false);
		await vi.advanceTimersByTimeAsync(20);
		expect(s.gesendet).toEqual([true]);
	});
});
