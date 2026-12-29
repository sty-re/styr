/**
 * Mitteilungen auf diesem Gerät (`lib/push.ts`), im Browser. In der Seitenleiste von Home
 * Assistant gehört der Service Worker Home Assistant: Styr lässt ihn und seine
 * Push-Anmeldung in Ruhe, auch beim Abmelden.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const wo = vi.hoisted(() => ({ basis: '' }));
vi.mock('../src/lib/pfad', () => ({ basis: () => wo.basis, pfad: (p: string) => wo.basis + p }));

const { abmelden, anmelden, vom_konto_abmelden, zustand_lesen } = await import('../src/lib/push');

/** Was dem Browser und Styr geschah, der Reihe nach. */
let geschah: string[];
let hier: { endpoint: string; toJSON: () => unknown; unsubscribe: () => Promise<boolean> } | null;
const anmeldung = (endpoint: string) => ({
	endpoint,
	toJSON: () => ({ endpoint }),
	unsubscribe: async () => (geschah.push(`gekündigt: ${endpoint}`), (hier = null), true)
});

beforeEach(() => {
	geschah = [];
	hier = anmeldung('https://push.example.org/alt');
	const pushManager = {
		getSubscription: async () => hier,
		subscribe: async () => (geschah.push('angemeldet'), (hier = anmeldung('https://push.example.org/neu')))
	};
	const dienst = { pushManager };
	vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => (geschah.push('gefragt'), 'granted') });
	vi.stubGlobal('window', { PushManager: {}, Notification: {} });
	vi.stubGlobal('navigator', {
		userAgent: 'Macintosh',
		maxTouchPoints: 0,
		serviceWorker: { ready: Promise.resolve(dienst), getRegistration: async () => dienst, register: async () => (geschah.push('Service Worker angemeldet'), dienst) }
	});
	vi.stubGlobal('fetch', async (weg: string, o: { body: BodyInit }) => (geschah.push(`${weg} ${o.body}`), { ok: true, status: 200 }));
});
afterEach(() => {
	wo.basis = '';
	vi.unstubAllGlobals();
});

describe('In der Seitenleiste von Home Assistant', () => {
	beforeEach(() => void (wo.basis = '/api/hassio_ingress/tok1'));

	it('meldet sich Styr an keinem Service Worker an und kündigt nichts', async () => {
		expect(await zustand_lesen(true, ['https://push.example.org/alt'])).toBe('unmoeglich');
		expect(await anmelden('BPx', [])).toBe('unmoeglich');
		expect(await abmelden()).toBe('aus');
		expect(geschah).toEqual([]);
	});

	it('beendet Abmelden nur die Sitzung in Styr', async () => {
		expect(await vom_konto_abmelden()).toBe(true);
		expect(geschah).toEqual(['/api/hassio_ingress/tok1/abmelden endpunkt=']);
	});
});

describe('Unter der eigenen Adresse', () => {
	it('meldet sich Styr an, und Abmelden nimmt das Gerät mit', async () => {
		expect(await anmelden('BPx', [])).toBe('an');
		expect(geschah.slice(0, 3)).toEqual(['gefragt', 'gekündigt: https://push.example.org/alt', 'angemeldet']);
		geschah = [];
		expect(await vom_konto_abmelden()).toBe(true);
		expect(geschah).toEqual([`/abmelden endpunkt=${encodeURIComponent('https://push.example.org/neu')}`, 'gekündigt: https://push.example.org/neu']);
	});
});
