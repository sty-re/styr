/**
 * Die Leitung zum Server (`lib/leitung.ts`), mit nachgebauter `EventSource`,
 * nachgebautem `fetch` und gestellter Uhr. Kein Netz, kein Browser.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { leitung } from '#lib/leitung';

class Quelle {
	static readonly CONNECTING = 0;
	static readonly OPEN = 1;
	static readonly CLOSED = 2;
	static alle: Quelle[] = [];
	static offen = () => Quelle.alle.filter((q) => q.readyState !== 2);
	readyState = 0;
	onerror: (() => void) | null = null;
	#hoerer: Record<string, (e: { data: string }) => void> = {};
	constructor(readonly adresse: string) {
		Quelle.alle.push(this);
	}
	addEventListener(name: string, tun: (e: { data: string }) => void) {
		this.#hoerer[name] = tun;
	}
	close() {
		this.readyState = 2;
	}
	/* Was der Server oder das Netz tut: */
	auf(stand: Record<string, number> = { seit: 1 }) {
		if (this.readyState === 2) return;
		this.readyState = 1;
		this.sagt('stand', stand);
	}
	sagt(name: string, daten: object = {}) {
		if (this.readyState === 1) this.#hoerer[name]?.({ data: JSON.stringify(daten) });
	}
	/** Der Browser versucht es selbst wieder. */
	wackelt() {
		this.readyState = 0;
		this.onerror?.();
	}
	/** Nach einer 502 gibt der Browser auf. */
	gibt_auf() {
		this.readyState = 2;
		this.onerror?.();
	}
}
const letzte = () => Quelle.alle.at(-1)!;

const ereignis = vi.fn<(art: string) => void>();
const verbunden = vi.fn<(stand: Record<string, number>) => void>();
const abgemeldet = vi.fn<() => void>();
const puls = vi.fn<() => void>();
let schild: boolean;
let zu: () => void;
/** Jede Nachfrage wartet, bis der Test sie beantwortet. */
let fragen: { antworten: (a: number | 'umleitung') => Promise<void>; angehalten: () => boolean }[];
let sichtbar: 'visible' | 'hidden';
const dokument = new EventTarget();
const fenster = new EventTarget();
const sicht = (wie: typeof sichtbar) => {
	sichtbar = wie;
	dokument.dispatchEvent(new Event('visibilitychange'));
};
const vor = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const anfangen = () => (zu = leitung({ adresse: '/live', arten: ['liste', 'vorrat'], ereignis, verbunden, puls, abgemeldet, steht: (ja) => (schild = !ja) }));

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-12-27T12:00:00Z') });
	for (const f of [ereignis, verbunden, abgemeldet, puls]) f.mockClear();
	Quelle.alle = [];
	fragen = [];
	sichtbar = 'visible';
	schild = false;
	vi.stubGlobal('EventSource', Quelle);
	Object.defineProperty(dokument, 'visibilityState', { get: () => sichtbar, configurable: true });
	vi.stubGlobal('document', dokument);
	vi.stubGlobal('window', fenster);
	vi.stubGlobal(
		'fetch',
		(_: string, { signal, redirect }: { signal: AbortSignal; redirect: string }) =>
			new Promise((ja, nein) => {
				expect(redirect).toBe('manual');
				signal.addEventListener('abort', () => nein(new Error('abgebrochen')));
				fragen.push({
					antworten: async (a) => (a === 'umleitung' ? ja({ status: 0, type: 'opaqueredirect' }) : a ? ja({ status: a, type: 'basic' }) : nein(new TypeError('Kein Netz')), void (await vor(0))),
					angehalten: () => signal.aborted
				});
			})
	);
	anfangen();
});
afterEach(() => {
	zu();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('Verbinden', () => {
	test('gibt weiter, was der Server meldet, und wie weit er beim Verbinden war', () => {
		letzte().auf({ seit: 5, liste: 9 });
		letzte().sagt('liste');
		letzte().sagt('puls');
		expect(verbunden.mock.calls).toEqual([[{ seit: 5, liste: 9 }]]);
		expect(ereignis.mock.calls).toEqual([['liste']]);
		expect(puls).toHaveBeenCalledTimes(1);
	});

	test('eine ältere Fassung nennt keinen Stand: Dann genügt, dass die Leitung offen ist', async () => {
		// Eben lief noch die neue, dann wurde zurückgespielt.
		letzte().auf();
		letzte().gibt_auf();
		await vor(3000);
		await fragen.at(-1)!.antworten(200);
		letzte().readyState = 1;
		letzte().sagt('open');
		await vor(30_000);
		expect(schild).toBe(false);
		// Bricht sie gleich wieder ab, zählt es nicht.
		letzte().gibt_auf();
		await vor(3000);
		await fragen.at(-1)!.antworten(200);
		letzte().readyState = 1;
		letzte().sagt('open');
		letzte().gibt_auf();
		await vor(6000);
		expect(schild).toBe(true);
	});

	test('gibt der Browser nach einem 502 auf, fragt sie nach, bis der Server wieder da ist', async () => {
		letzte().auf();
		letzte().gibt_auf();
		for (const status of [502, 0, 503]) {
			await vor(3000);
			await fragen.at(-1)!.antworten(status);
		}
		expect([fragen.length, Quelle.alle.length]).toEqual([3, 1]);
		await vor(3000);
		await fragen.at(-1)!.antworten(200);
		expect(Quelle.alle).toHaveLength(2);
		letzte().auf({ seit: 9 });
		expect(verbunden).toHaveBeenLastCalledWith({ seit: 9 });
	});

	test.each([['umleitung' as const], [401 as const]])('ist die Sitzung vorbei (%s), sagt sie es einmal und fragt nicht im Kreis', async (antwort) => {
		letzte().auf();
		letzte().gibt_auf();
		await vor(3000);
		await fragen[0].antworten(antwort);
		await vor(30_000);
		expect([fragen.length, abgemeldet.mock.calls.length]).toEqual([1, 1]);
	});

	test('hängt eine Nachfrage, kommt nach zehn Sekunden die nächste', async () => {
		letzte().auf();
		letzte().gibt_auf();
		await vor(3000);
		await vor(10_000);
		expect(fragen[0].angehalten()).toBe(true);
		await vor(3000);
		expect(fragen).toHaveLength(2);
	});
});

describe('Nie zwei zugleich', () => {
	test('kommt die App nach vorn, während noch eine Nachfrage läuft, bleibt es bei der neuen Leitung', async () => {
		letzte().auf();
		letzte().gibt_auf();
		await vor(3000);
		sicht('hidden');
		await vor(6000);
		sicht('visible');
		const heil = letzte();
		heil.auf();
		expect(fragen[0].angehalten()).toBe(true);
		await vor(20_000);
		expect(fragen).toHaveLength(1);
		expect(Quelle.offen()).toEqual([heil]);
	});

	test('drei Netzwechsel während eines 502 hinterlassen eine Kette von Nachfragen, nicht drei', async () => {
		letzte().auf();
		letzte().gibt_auf();
		await vor(3000);
		for (let i = 0; i < 3; i++) {
			fenster.dispatchEvent(new Event('online'));
			letzte().gibt_auf();
			await vor(1000);
		}
		const vorher = fragen.length;
		for (let i = 0; i < 4; i++) {
			await vor(3000);
			for (const f of fragen) if (!f.angehalten()) await f.antworten(502);
		}
		expect(fragen.length - vorher).toBeLessThanOrEqual(4);
		expect(Quelle.offen()).toHaveLength(0);
	});

	test('steht die Leitung wieder, ersetzt sie eine alte Nachfrage nicht mehr: Was dabei geschähe, hörte niemand', async () => {
		letzte().auf();
		letzte().gibt_auf();
		await vor(3000);
		fenster.dispatchEvent(new Event('online'));
		const heil = letzte();
		heil.auf();
		await fragen[0].antworten(200);
		expect(Quelle.offen()).toEqual([heil]);
	});

	test('nach dem Aufräumen verbindet nichts mehr, auch keine laufende Nachfrage', async () => {
		letzte().auf();
		letzte().gibt_auf();
		await vor(3000);
		zu();
		await fragen[0].antworten(200);
		fenster.dispatchEvent(new Event('online'));
		sicht('hidden');
		await vor(120_000);
		sicht('visible');
		expect(Quelle.alle).toHaveLength(1);
		expect(Quelle.offen()).toHaveLength(0);
	});
});

describe('Still geworden', () => {
	test('bleibt das Lebenszeichen aus, verbindet sie sich neu; im Hintergrund ruht sie', async () => {
		letzte().auf();
		for (let i = 0; i < 4; i++) {
			await vor(25_000);
			letzte().sagt('puls');
		}
		expect(Quelle.alle).toHaveLength(1);
		sicht('hidden');
		await vor(300_000);
		expect(Quelle.offen()).toHaveLength(0);
		sicht('visible');
		expect(Quelle.alle).toHaveLength(2);
		letzte().auf();
		await vor(75_000);
		expect(Quelle.alle).toHaveLength(3);
		expect(Quelle.offen()).toHaveLength(1);
	});

	test('hängt sie, ohne einen Fehler zu melden, steht das nach fünf Sekunden da, nicht früher', async () => {
		letzte().auf();
		sicht('hidden');
		await vor(60_000);
		sicht('visible');
		await vor(4000);
		expect(schild).toBe(false);
		await vor(2000);
		expect(schild).toBe(true);
		letzte().auf();
		expect(schild).toBe(false);
	});

	test('nur kurz in die Mitteilungen gesehen: Die Leitung bleibt dieselbe', async () => {
		letzte().auf();
		sicht('hidden');
		await vor(1500);
		sicht('visible');
		await vor(5000);
		expect(Quelle.alle).toHaveLength(1);
	});

	test('beginnt sie im Hintergrund, etwa vorgeladen, wartet sie, bis jemand hinsieht', () => {
		zu();
		Quelle.alle = [];
		sichtbar = 'hidden';
		anfangen();
		expect(Quelle.alle).toHaveLength(0);
		sicht('visible');
		expect(Quelle.offen()).toHaveLength(1);
	});
});
