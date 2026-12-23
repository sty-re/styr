/**
 * Mikrofon und Halten (lib/mikrofon.svelte.ts, lib/halten.ts), mit einem
 * nachgebauten Gerät: Wann es zuhört, wann es aufhört, und dass nie etwas
 * von selbst zum Abschicken herauskommt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HALTEN_MS, halten } from '#lib/halten';
import { HOECHSTENS_S, Mikrofon } from '#lib/mikrofon.svelte';

class Spur extends EventTarget {
	an = true;
	stop() {
		this.an = false;
	}
}
let spuren: Spur[];
let erlauben: () => void;
let ablehnen: (f: unknown) => void;
let recorder: Recorder[];
let kaputt = false;
/** Wie laut es ist. null: Der Browser misst nicht. */
let laut: number | null;

class Recorder {
	static isTypeSupported = () => true;
	state = 'inactive';
	mimeType = 'audio/webm';
	ondataavailable?: (e: { data: Blob }) => void;
	onstop?: () => void;
	onerror?: () => void;
	constructor() {
		if (kaputt) throw new DOMException('nein', 'NotSupportedError');
		recorder.push(this);
	}
	start() {
		this.state = 'recording';
	}
	stop() {
		this.state = 'inactive';
		setTimeout(() => {
			this.ondataavailable?.({ data: new Blob(['ton']) });
			this.onstop?.();
		}, 5);
	}
}
class Ton {
	state = laut === null ? 'suspended' : 'running';
	createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: (w: Float32Array) => w.fill(laut ?? 0) });
	createMediaStreamSource = () => ({ connect() {} });
	close = async () => {};
}
const seite = Object.assign(new EventTarget(), { visibilityState: 'visible' });
const zeigen = (wie: 'visible' | 'hidden') => {
	seite.visibilityState = wie;
	seite.dispatchEvent(new Event('visibilitychange'));
};

let m: Mikrofon;
let unterbrochen: ReturnType<typeof vi.fn<() => void>>;
beforeEach(() => {
	vi.useFakeTimers();
	spuren = [];
	recorder = [];
	kaputt = false;
	laut = 0.1;
	const getUserMedia = () =>
		new Promise((ja, nein) => {
			erlauben = () => {
				const spur = new Spur();
				spuren.push(spur);
				ja({ getTracks: () => [spur] });
			};
			ablehnen = nein;
		});
	vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
	vi.stubGlobal('MediaRecorder', Recorder);
	vi.stubGlobal('AudioContext', Ton);
	vi.stubGlobal('document', seite);
	vi.stubGlobal('window', new EventTarget());
	seite.visibilityState = 'visible';
	unterbrochen = vi.fn();
	m = new Mikrofon(unterbrochen);
});
afterEach(() => {
	m.abbrechen();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});
async function hoert(ms = 1000) {
	const los = m.beginnen();
	erlauben();
	expect(await los).toBeNull();
	await vi.advanceTimersByTimeAsync(ms);
}
async function holen() {
	const f = m.fertig();
	await vi.advanceTimersByTimeAsync(10);
	return f;
}
const frei_spur = () => spuren.every((s) => !s.an);
const frei = () => spuren.every((s) => !s.an) && recorder.every((r) => r.state === 'inactive');

describe('Mikrofon', () => {
	it('„Fertig“ gibt die Aufnahme und das Mikrofon sofort frei', async () => {
		await hoert();
		const f = m.fertig();
		expect(frei()).toBe(true);
		await vi.advanceTimersByTimeAsync(10);
		expect(await f).toBeInstanceOf(Blob);
		expect(m.zustand).toBe('aus');
	});

	it('ein kurzes Wort zählt, eine Berührung nicht, und beides macht das Mikrofon aus', async () => {
		await hoert(500);
		expect(m.loslassen()).toBe('da');
		expect(await holen()).toBeInstanceOf(Blob);
		await hoert(150);
		expect(m.loslassen()).toBe('zu_kurz');
		expect([m.zustand, frei()]).toEqual(['aus', true]);
		expect(await holen()).toBe('weg');
	});

	it('eine Erlaubnis nach dem Loslassen beginnt nichts mehr und sagt, wie es weitergeht', async () => {
		const los = m.beginnen();
		expect(m.loslassen()).toBe('nichts');
		erlauben();
		expect(await los).toMatch(/jetzt erlaubt/);
		expect([m.zustand, recorder.length, frei()]).toEqual(['aus', 0, true]);
	});

	it('eine verdeckte Seite, ein Seitenwechsel und ein weggenommenes Mikrofon beenden sie', async () => {
		for (const weg of [() => zeigen('hidden'), () => window.dispatchEvent(new Event('pagehide')), () => spuren.at(-1)!.dispatchEvent(new Event('ended'))]) {
			seite.visibilityState = 'visible';
			await hoert();
			unterbrochen.mockClear();
			weg();
			expect([m.zustand, frei(), unterbrochen.mock.calls.length]).toEqual(['aus', true, 1]);
			expect(await holen()).toBe('weg');
		}
		// Auch während der Browser noch fragt.
		seite.visibilityState = 'visible';
		const los = m.beginnen();
		zeigen('hidden');
		erlauben();
		expect(await los).toBeNull();
		expect([m.zustand, frei()]).toEqual(['aus', true]);
	});

	it('scheitert der Recorder unterwegs, ist das Mikrofon sofort frei, und niemand wartet ewig', async () => {
		await hoert();
		recorder.at(-1)!.onerror!();
		expect([m.zustand, frei_spur(), unterbrochen.mock.calls]).toEqual(['aus', true, [[expect.stringMatching(/brach ab/)]]]);
		// Er hört von selbst auf, ohne Fehler zu melden.
		await hoert();
		recorder.at(-1)!.onstop!();
		expect([m.zustand, frei_spur()]).toEqual(['aus', true]);
		// Aufhören wirft, und danach kommt nie ein Ende.
		for (const stop of [() => { throw new DOMException('x', 'InvalidStateError'); }, () => {}]) {
			await hoert();
			recorder.at(-1)!.stop = stop;
			const f = m.fertig();
			expect(frei_spur()).toBe(true);
			await vi.advanceTimersByTimeAsync(5000);
			expect(await f).toBe('stumm');
			expect(m.zustand).toBe('aus');
		}
		await hoert();
		recorder.at(-1)!.stop = () => { throw new DOMException('x', 'InvalidStateError'); };
		m.abbrechen();
		expect(frei_spur()).toBe(true);
	});

	it('in einer verdeckten Seite fragt es gar nicht erst', async () => {
		seite.visibilityState = 'hidden';
		expect(await m.beginnen()).toBeNull();
		expect(m.zustand).toBe('aus');
	});

	it('nach der Höchstdauer hört es nicht mehr zu und wartet auf „Fertig“', async () => {
		await hoert((HOECHSTENS_S + 1) * 1000);
		expect([m.zustand, frei()]).toEqual(['voll', true]);
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(m.zustand).toBe('voll');
		// Gesperrt darf es warten, das Mikrofon ist ja aus.
		zeigen('hidden');
		expect(await holen()).toBeInstanceOf(Blob);
	});

	it('ohne Ton ist nichts da. Ließ es sich nicht messen, zählt die Aufnahme', async () => {
		laut = 0;
		await hoert();
		expect(await holen()).toBe('stumm');
		laut = null;
		await hoert();
		expect(await holen()).toBeInstanceOf(Blob);
	});

	it('scheitert der Start, ist alles wieder frei. Abbrechen während des Aufhörens gibt nichts mehr heraus', async () => {
		kaputt = true;
		const los = m.beginnen();
		erlauben();
		expect(await los).toMatch(/gerade nicht/);
		expect([m.zustand, frei()]).toEqual(['aus', true]);
		kaputt = false;
		const nein = m.beginnen();
		ablehnen(new DOMException('x', 'NotAllowedError'));
		expect(await nein).toMatch(/darf das Mikrofon nicht/);
		expect(m.zustand).toBe('aus');
		await hoert();
		const f = m.fertig();
		m.abbrechen();
		await vi.advanceTimersByTimeAsync(10);
		expect(await f).toBe('weg');
	});
});

describe('Halten', () => {
	const druecken = (art: string, wo: EventTarget, o: object = {}) => {
		const e = Object.assign(new Event(art, { cancelable: true }), { button: 0, pointerId: 1 }, o);
		wo.dispatchEvent(e);
		return e;
	};
	let knopf: EventTarget;
	let getan: string[];
	let weg: () => void;
	beforeEach(() => {
		knopf = new EventTarget();
		getan = [];
		const am = halten({ beginnen: () => getan.push('an'), loslassen: () => getan.push('los'), abbrechen: () => getan.push('ab') });
		weg = am(knopf as HTMLElement).destroy;
		knopf.addEventListener('click', () => getan.push('klick'));
	});
	const klick = (detail = 1) => Object.defineProperty(new Event('click', { cancelable: true }), 'detail', { value: detail });

	it('nach dem Halten kommt immer genau ein Ende, auch gleich danach', () => {
		druecken('pointerdown', knopf);
		vi.advanceTimersByTime(HALTEN_MS + 1);
		druecken('pointerup', window);
		knopf.dispatchEvent(klick());
		druecken('pointerup', window);
		expect(getan).toEqual(['an', 'los']);
	});
	it('nimmt das System den Finger oder verschwindet der Knopf, ist es abgebrochen', () => {
		druecken('pointerdown', knopf);
		vi.advanceTimersByTime(2000);
		druecken('pointercancel', window);
		druecken('pointerdown', knopf);
		vi.advanceTimersByTime(2000);
		weg();
		expect(getan).toEqual(['an', 'ab', 'an', 'ab']);
	});
	it('wird die Seite vor Ablauf der Haltezeit ausgeblendet, beginnt nichts', () => {
		for (const weg of [() => zeigen('hidden'), () => window.dispatchEvent(new Event('pagehide'))]) {
			druecken('pointerdown', knopf);
			vi.advanceTimersByTime(HALTEN_MS / 2);
			weg();
			vi.advanceTimersByTime(2000);
			zeigen('visible');
		}
		expect(getan).toEqual([]);
		druecken('pointerdown', knopf);
		vi.advanceTimersByTime(2000);
		zeigen('hidden');
		expect(getan).toEqual(['an', 'ab']);
	});

	it('Antippen und Tastatur bleiben ein Klick, ein zweiter Finger beendet nichts', () => {
		druecken('pointerdown', knopf);
		druecken('pointerup', window);
		knopf.dispatchEvent(klick());
		vi.advanceTimersByTime(2000);
		knopf.dispatchEvent(klick(0));
		expect(getan).toEqual(['klick', 'klick']);
		druecken('pointerdown', knopf);
		vi.advanceTimersByTime(2000);
		druecken('pointerup', window, { pointerId: 2 });
		expect(getan).toEqual(['klick', 'klick', 'an']);
	});
});
