/**
 * Was die Seite aus der Leitung macht (`lib/live.ts`): nachladen, wenn es nötig
 * ist, auch nach einer Lücke, und nie mitten in einer Handlung.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

type Regeln = Parameters<(typeof import('#lib/leitung'))['leitung']>[0];
const h = vi.hoisted(() => ({ regeln: null as unknown, neu_laden: vi.fn(async () => true), data: { stand: 1000 } as Record<string, unknown> }));
vi.mock('../src/lib/leitung', () => ({ leitung: (r: unknown) => ((h.regeln = r), () => {}) }));
vi.mock('../src/lib/netz', () => ({ neu_laden: h.neu_laden }));
vi.mock('../src/lib/pfad', () => ({ pfad: (p: string) => p }));
vi.mock('$app/state', () => ({ page: { get data() { return h.data; } } }));

const fenster = new EventTarget();
const dokument = Object.assign(new EventTarget(), { querySelector: () => dialog as unknown });
let dialog: object | null;
let live: typeof import('#lib/live');
const server = () => h.regeln as Regeln;
const vor = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const finger = (art: string, n: number) => fenster.dispatchEvent(Object.assign(new Event(art), { touches: { length: n } }));
const zeiger_hoch = () => fenster.dispatchEvent(Object.assign(new Event('pointerup'), { pointerType: 'touch' }));

beforeEach(async () => {
	vi.useFakeTimers({ now: new Date('2026-12-27T12:00:00Z') });
	vi.resetModules();
	h.neu_laden.mockClear();
	h.data = { stand: 1000 };
	dialog = null;
	vi.stubGlobal('window', fenster);
	vi.stubGlobal('document', dokument);
	live = await import('#lib/live');
	live.live_starten(() => {});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

test('meldet der Server einen Bereich der Seite, lädt sie einmal nach, auch bei drei Meldungen kurz hintereinander', async () => {
	live.live_verbinden('liste');
	for (let i = 0; i < 3; i++) server().ereignis('liste');
	server().ereignis('vorrat');
	await vor(1000);
	expect(h.neu_laden).toHaveBeenCalledTimes(1);
});

test('nach einer Lücke lädt sie genau dann, wenn sich ihr Bereich geändert hat oder Styr neu gestartet ist', async () => {
	live.live_verbinden(['liste', 'kochen']);
	server().verbunden({ seit: 500, vorrat: 2000, liste: 900 });
	await vor(1000);
	expect(h.neu_laden).not.toHaveBeenCalled();
	server().verbunden({ seit: 500, liste: 1500 });
	await vor(1000);
	expect(h.neu_laden).toHaveBeenCalledTimes(1);
	server().verbunden({ seit: 1500 });
	await vor(1000);
	expect(h.neu_laden).toHaveBeenCalledTimes(2);
});

test('kam die Meldung, während die Seite noch lud, holt sie es nach dem Öffnen nach', async () => {
	server().ereignis('liste');
	await vor(2000);
	live.live_verbinden('liste');
	await vor(1000);
	expect(h.neu_laden).toHaveBeenCalledTimes(1);
});

test('solange ein Finger aufliegt oder ein Blatt offen ist, wartet das Nachladen', async () => {
	live.live_verbinden('liste');
	finger('touchstart', 1);
	server().ereignis('liste');
	await vor(3000);
	expect(h.neu_laden).not.toHaveBeenCalled();
	finger('touchend', 0);
	dialog = {};
	await vor(3000);
	expect(h.neu_laden).not.toHaveBeenCalled();
	dialog = null;
	await vor(1000);
	expect(h.neu_laden).toHaveBeenCalledTimes(1);
});

test('verschwindet die Zeile unter dem Finger, bleibt das Nachladen nicht für immer stehen', async () => {
	live.live_verbinden('liste');
	finger('touchstart', 1);
	// Ihr `touchend` kommt am Fenster nicht mehr an, `pointerup` schon.
	zeiger_hoch();
	server().ereignis('liste');
	await vor(1000);
	expect(h.neu_laden).toHaveBeenCalledTimes(1);
});

test('nach Mitternacht lädt eine offene Seite von selbst: „Heute“ ist ein anderer Tag', async () => {
	vi.setSystemTime(new Date('2026-12-27T22:59:50Z'));
	vi.resetModules();
	live = await import('#lib/live');
	live.live_starten(() => {});
	server().puls!();
	await vor(1000);
	expect(h.neu_laden).not.toHaveBeenCalled();
	vi.setSystemTime(new Date('2026-12-27T23:00:20Z'));
	server().puls!();
	await vor(1000);
	expect(h.neu_laden).toHaveBeenCalledTimes(1);
});

test('wer hört, erfährt auch, wenn die Leitung schon steht', async () => {
	server().verbunden({ seit: 1 });
	const verbunden = vi.fn();
	const waage = vi.fn();
	const weg = live.hoeren({ bereiche: { waage }, verbunden });
	await vor(0);
	server().ereignis('waage');
	expect([verbunden.mock.calls.length, waage.mock.calls.length]).toEqual([1, 1]);
	weg();
	server().ereignis('waage');
	expect(waage).toHaveBeenCalledTimes(1);
});
