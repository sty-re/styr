/**
 * Abhaken mit Verzögerung (lib/abhaken.svelte.ts): Was geht wann hinaus?
 * Die Fälle aus der Prüfung vom 2026-12-05 (styr-intern #8, #9).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Abhaken, HALTEN_MS, RUHE_MS } from '#lib/abhaken.svelte';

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

	it('Wer eins nach dem anderen abhakt, dem rückt nichts unter dem Finger weg', async () => {
		const s = langsamer_server(50);
		const a = new Abhaken(s.senden);
		// Der Server, wie ihn die Seite kennt: Nach dem Senden hat sie neu geladen.
		const wagen = (id: string, i: number) => a.platz(id, s.gesendet.length > i);
		for (const [i, id] of ['x', 'y', 'z'].entries()) {
			a.tippen(id, false);
			await vi.advanceTimersByTimeAsync(1500);
			// Gesendet ist jeder nach seiner eigenen Zeit, aber alle stehen noch da.
			expect([s.gesendet.length, wagen('x', 0), wagen(id, i), a.gleitet]).toEqual([i + 1, false, false, false]);
		}
		await vi.advanceTimersByTimeAsync(RUHE_MS - 1500);
		expect(['x', 'y', 'z'].map(wagen)).toEqual([true, true, true]);
		// Solange sie aufrücken, trifft kein Tipp. Danach wieder.
		expect(a.gleitet).toBe(true);
		await vi.advanceTimersByTimeAsync(500);
		expect(a.gleitet).toBe(false);
	});

	it('Geht die App weg, während sie aufrücken, lässt sich danach trotzdem wieder etwas antippen', async () => {
		const a = new Abhaken(langsamer_server(50).senden);
		a.tippen('x', false);
		await vi.advanceTimersByTimeAsync(RUHE_MS + 100);
		expect(a.gleitet).toBe(true);
		a.alles_senden(() => true);
		await vi.advanceTimersByTimeAsync(500);
		expect(a.gleitet).toBe(false);
	});

	it('Was aus dem Wagen zurückkommt, bleibt so lange auch dort stehen', async () => {
		const a = new Abhaken(langsamer_server(50).senden);
		a.tippen('x', true);
		expect([a.ist('x', true), a.platz('x', true)]).toEqual([false, true]);
		await vi.advanceTimersByTimeAsync(RUHE_MS);
		expect(a.platz('x', false)).toBe(false);
	});

	it('schickt beim Verlassen sofort, statt zu warten', async () => {
		const s = langsamer_server(10);
		const a = new Abhaken(s.senden);
		a.tippen('x', false);
		a.alles_senden(() => false);
		await vi.advanceTimersByTimeAsync(20);
		expect(s.gesendet).toEqual([true]);
		expect(a.wartet('x')).toBe(false);
	});
});
