/**
 * Umsortieren durch Ziehen (lib/sortieren.ts), auf einer Liste aus Pappe:
 * Was wandert, wenn sich die Liste währenddessen ändert oder ein zweiter
 * Finger dazukommt?
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sortierbar } from '#lib/sortieren';

vi.mock('#lib/haptik', () => ({ tick: () => {} }));

const BREIT = 56;
type Teil = { name: string; dataset: Record<string, string>; style: { transform: string } };
/** Schritte nebeneinander, je 56 px breit. */
function liste(...namen: string[]) {
	const hoerer = new Map<string, (e: any) => void>();
	const hier: any = {
		dataset: {},
		scrollLeft: 0,
		scrollBy: () => {},
		closest: () => null,
		getBoundingClientRect: () => ({ left: -1000, right: 1000 }),
		addEventListener: (art: string, f: (e: any) => void) => hoerer.set(art, f),
		removeEventListener: () => {},
		querySelectorAll: () => teile
	};
	const teil = (name: string): Teil => {
		const t: any = { name, dataset: {}, style: { transform: '' }, getBoundingClientRect: () => ({}) };
		return Object.defineProperties(t, { offsetLeft: { get: () => teile.indexOf(t) * BREIT }, offsetWidth: { value: BREIT }, closest: { value: () => t } });
	};
	let teile = namen.map(teil);
	const sortiert = vi.fn();
	const menue = vi.fn();
	sortierbar(hier, { senkrecht: () => false, onmenue: menue, onsortiert: (von, nach) => sortiert(teile[von].name, nach) });
	/** `art` wie im Browser. Der Finger liegt mitten auf dem Schritt `auf`, `dx` daneben. */
	const finger = (art: string, id: number, auf: number, dx = 0) => {
		const e = { pointerId: id, pointerType: 'touch', button: 0, clientX: auf * BREIT + BREIT / 2 + dx, clientY: 0 };
		if (art === 'pointerdown') hoerer.get(art)!({ ...e, target: teile[auf] });
		else fenster.dispatchEvent(Object.assign(new Event(art), e));
	};
	return { finger, sortiert, menue, vorn_dazu: (name: string) => (teile = [teil(name), ...teile]), weg: (i: number) => (teile = teile.toSpliced(i, 1)), haengt: () => teile.filter((t) => t.style.transform || 'zieht' in t.dataset).map((t) => t.name) };
}
let fenster: EventTarget;
beforeEach(() => {
	vi.useFakeTimers();
	fenster = new EventTarget();
	vi.stubGlobal('window', fenster);
	vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 16));
	vi.stubGlobal('cancelAnimationFrame', (n: number) => clearTimeout(n));
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
const druck = () => vi.advanceTimersByTime(400);
const bild = () => vi.advanceTimersByTime(20);

describe('Umsortieren', () => {
	it('verschiebt den gezogenen Schritt', () => {
		const l = liste('A', 'B', 'C', 'D');
		l.finger('pointerdown', 1, 3);
		druck();
		l.finger('pointermove', 1, 1, -5);
		bild();
		l.finger('pointerup', 1, 1, -5);
		expect(l.sortiert.mock.calls).toEqual([['D', 1]]);
	});
	it('verschiebt ihn auch, wenn währenddessen vorn einer dazukommt', () => {
		const l = liste('A', 'B', 'C', 'D');
		l.finger('pointerdown', 1, 3);
		druck();
		l.finger('pointermove', 1, 1, -5);
		bild();
		l.vorn_dazu('Neu');
		// Kein Bild mehr dazwischen: Auch beim Loslassen selbst zählt, was jetzt dasteht.
		l.finger('pointerup', 1, 1, -5);
		expect(l.sortiert.mock.calls).toEqual([['D', 1]]);
		expect(l.haengt()).toEqual([]);
	});
	it('lässt es, wenn es ihn beim Loslassen nicht mehr gibt', () => {
		const l = liste('A', 'B', 'C', 'D');
		l.finger('pointerdown', 1, 3);
		druck();
		l.finger('pointermove', 1, 1);
		bild();
		l.weg(3);
		l.finger('pointerup', 1, 1);
		expect(l.sortiert).not.toHaveBeenCalled();
	});
	it('bleibt alles, wie es war, wenn ein zweiter Finger dazukommt', () => {
		const l = liste('A', 'B', 'C', 'D');
		l.finger('pointerdown', 1, 0);
		druck();
		l.finger('pointermove', 1, 0, 10);
		bild();
		l.finger('pointerdown', 2, 2);
		druck();
		l.finger('pointermove', 1, 0, 12);
		bild();
		l.finger('pointerup', 1, 0, 12);
		l.finger('pointerup', 2, 2);
		expect(l.sortiert).not.toHaveBeenCalled();
		expect(l.menue).not.toHaveBeenCalled();
		expect(l.haengt()).toEqual([]);
	});
	it('folgt nicht einem Finger, der woanders auf dem Schirm liegt', () => {
		const l = liste('A', 'B', 'C', 'D');
		l.finger('pointerdown', 1, 0);
		druck();
		l.finger('pointermove', 1, 0, 10);
		l.finger('pointermove', 7, 3);
		bild();
		l.finger('pointerup', 7, 3);
		l.finger('pointerup', 1, 0, 10);
		expect(l.sortiert).not.toHaveBeenCalled();
	});
});
