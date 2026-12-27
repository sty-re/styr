/** Mitteilungen antippen: was der Server sich merkt, und was die Seite anbietet, wenn iOS den Tipp verschluckt. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Gemeldet } from '#lib/angetippt';
import type { Hinweis } from '#lib/hinweis.svelte';
import { db } from '#lib/server/db';
import { benutzer, pushAnmeldung } from '#lib/server/db/schema';
import { leeren } from './hilfe';

const { schluessel, sendNotification } = vi.hoisted(() => ({
	schluessel: { VAPID_PUBLIC_KEY: 'oeffentlich', VAPID_PRIVATE_KEY: 'privat', VAPID_SUBJECT: 'mailto:anna@example.net' },
	sendNotification: vi.fn(async (_g: { endpoint: string }, _inhalt: string) => ({ statusCode: 201 }))
}));
vi.mock('$app/env/private', async (echt) => ({ ...(await echt<object>()), ...schluessel }));
vi.mock('$app/env/public', async (echt) => ({ ...(await echt<object>()), ...schluessel }));
vi.mock('web-push', () => ({ sendNotification, setVapidDetails: () => {}, WebPushError: class extends Error {} }));
vi.mock('../src/lib/pfad', () => ({ pfad: (p: string) => p }));
const hinweis_zeigen = vi.hoisted(() => vi.fn((_h: Hinweis) => undefined));
vi.mock('../src/lib/hinweis.svelte', () => ({ hinweis_zeigen }));

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	hinweis_zeigen.mockClear();
});

describe('Der Server', () => {
	const HIER = 'https://push.example.org/anna';
	let anna: typeof benutzer.$inferSelect;
	beforeEach(async () => {
		await leeren();
		[anna] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning();
		await db.insert(pushAnmeldung).values({ benutzerId: anna.id, endpunkt: HIER, p256dh: 'p', auth: 'a' });
	});
	const fragen = async (koerper: unknown, wer: unknown = anna) => {
		const { POST } = await import('../src/routes/push/zuletzt/+server');
		try {
			const r = (await POST({ request: new Request('http://x', { method: 'POST', body: JSON.stringify(koerper) }), locals: { benutzer: wer } } as never)) as Response;
			return (await r.json()) as Gemeldet[];
		} catch (f) {
			return (f as { status?: number }).status ?? f;
		}
	};

	it('weiß, was zuletzt an das Gerät ging, mit derselben Nummer wie in der Mitteilung', async () => {
		sendNotification.mockClear();
		const { an_benutzer } = await import('#lib/server/push');
		await an_benutzer(anna.id, { titel: 'Erste', marke: 'a' });
		await an_benutzer(anna.id, { titel: 'Zweite', pfad: '/heute?2', marke: 'b' });
		const alle = (await fragen({ endpunkt: HIER, seit_ms: 60_000 })) as Gemeldet[];
		expect(alle.slice(0, 2).map((m) => [m.titel, m.pfad, m.marke])).toEqual([['Zweite', '/heute?2', 'b'], ['Erste', '/heute', 'a']]);
		expect(JSON.parse(sendNotification.mock.calls[1][1]).nr).toBe(alle[0].nr);
	});

	it('nennt nichts, was vor dem Weggehen kam, ersetzt wurde oder älter als zwölf Stunden ist', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T08:00:00Z') });
		const { fertig, gemeldet, zuletzt_gemeldet } = await import('#lib/server/zuletzt');
		const kam = (titel: string, marke: string) => gemeldet('g', fertig({ titel, marke }));
		const seit = (min: number) => zuletzt_gemeldet('g', min * 60_000).map((m) => m.titel);
		kam('Früh', 'a');
		vi.setSystemTime(new Date('2027-01-10T08:10:00Z'));
		kam('Alt', 'b');
		kam('Neu', 'b');
		expect(seit(5)).toEqual(['Neu']);
		expect(seit(60)).toEqual(['Neu', 'Früh']);
		vi.setSystemTime(new Date('2027-01-10T20:05:00Z'));
		expect(seit(99 * 60)).toEqual(['Neu']);
		expect(zuletzt_gemeldet('anderes', 60_000)).toEqual([]);
	});

	it('sagt es nur dem, dem das Gerät gehört', async () => {
		const [ben] = await db.insert(benutzer).values({ benutzername: 'ben', anzeigename: 'Ben' }).returning();
		expect(await fragen({ endpunkt: HIER, seit_ms: 1 }, ben)).toBe(404);
		expect(await fragen({ endpunkt: HIER, seit_ms: 1 }, null)).toBe(401);
		for (const k of [null, {}, { endpunkt: HIER }, { endpunkt: HIER, seit_ms: -1 }, { endpunkt: 7, seit_ms: 1 }]) expect(await fragen(k)).toBe(400);
	});
});

describe('Die Seite', () => {
	const IPHONE = { standalone: true, maxTouchPoints: 5 };
	/** Was der Server nennt, und die Nummern, die noch in der Mitteilungszentrale liegen. */
	let kam: Gemeldet[], liegt: string[], sicht: () => void;
	const gefragt = vi.fn();
	const oeffnen = vi.fn();
	const dokument = { visibilityState: 'visible', addEventListener: (_: string, h: () => void) => (sicht = h), removeEventListener: () => {}, querySelector: (_: string): object | null => null };
	const M = (nr: string, titel: string): Gemeldet => ({ nr, titel, pfad: `/alarm/${nr}` });
	async function seite(geraet: object = IPHONE, pfad = '/regeln') {
		vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') });
		[kam, liegt, sicht] = [[], [], () => {}];
		gefragt.mockClear();
		oeffnen.mockClear();
		dokument.visibilityState = 'visible';
		const dienst = { pushManager: { getSubscription: async () => ({ endpoint: 'https://push.example.org/anna' }) }, getNotifications: async () => liegt.map((nr) => ({ data: { nr } })) };
		vi.stubGlobal('navigator', { ...geraet, serviceWorker: { getRegistration: async () => dienst } });
		vi.stubGlobal('document', dokument);
		vi.stubGlobal('location', { pathname: pfad, search: '' });
		vi.stubGlobal('fetch', async (_: string, o: { body: string }) => (gefragt(JSON.parse(o.body)), Response.json(kam)));
		const { nach_tipp_sehen } = await import('#lib/angetippt');
		return nach_tipp_sehen(oeffnen);
	}
	const weg_und_zurueck = async (minuten = 10) => {
		dokument.visibilityState = 'hidden';
		sicht();
		vi.setSystemTime(Date.now() + minuten * 60_000);
		dokument.visibilityState = 'visible';
		sicht();
		await vi.advanceTimersByTimeAsync(1500);
	};
	const angebot = () => hinweis_zeigen.mock.calls.map((c) => c[0].text);

	it('bietet an, was nicht mehr in der Mitteilungszentrale liegt, und der Knopf führt hin', async () => {
		await seite();
		[kam, liegt] = [[M('8', 'Batterien schwach'), M('7', 'Platte fast voll')], ['8']];
		await weg_und_zurueck();
		expect(gefragt).toHaveBeenCalledWith({ endpunkt: 'https://push.example.org/anna', seit_ms: 10 * 60_000 + 900 });
		expect(angebot()).toEqual(['Zuletzt gemeldet: „Platte fast voll“']);
		await hinweis_zeigen.mock.calls[0][0].ansehen!();
		expect(oeffnen).toHaveBeenCalledWith('/alarm/7');
	});

	it('schweigt, wenn noch alles daliegt, nichts kam oder man schon dort ist', async () => {
		await seite();
		await weg_und_zurueck();
		[kam, liegt] = [[M('7', 'Platte fast voll')], ['7']];
		await weg_und_zurueck();
		await seite(IPHONE, '/alarm/7');
		kam = [M('7', 'Platte fast voll')];
		await weg_und_zurueck();
		expect(angebot()).toEqual([]);
	});

	it('schweigt im Kochmodus über dessen eigenen Timer, dort steht er schon oben', async () => {
		const faelle = [
			{ auf: '/rezepte/7', offen: true, soll: 0 },
			{ auf: '/rezepte/7', offen: false, soll: 1 },
			{ auf: '/rezepte/8', offen: true, soll: 1 }
		];
		for (const { auf, offen, soll } of faelle) {
			hinweis_zeigen.mockClear();
			await seite(IPHONE, auf);
			dokument.querySelector = (was) => (offen && was === 'dialog.kochmodus[open]' ? {} : null);
			kam = [{ nr: '7', titel: 'Zeit ist um: Lasagne', pfad: '/rezepte/7?kochen=1' }];
			await weg_und_zurueck();
			expect(angebot(), `${auf}, Kochmodus ${offen ? 'offen' : 'zu'}`).toHaveLength(soll);
		}
		dokument.querySelector = () => null;
	});

	it('kommt iOS ihr zuvor oder geht man gleich wieder, fragt sie nicht', async () => {
		const ende = await seite();
		kam = [M('7', 'Platte fast voll')];
		dokument.visibilityState = 'hidden';
		sicht();
		dokument.visibilityState = 'visible';
		sicht();
		await vi.advanceTimersByTimeAsync(300);
		ende();
		await vi.advanceTimersByTimeAsync(3000);
		expect(gefragt).not.toHaveBeenCalled();
	});

	it('hält still ohne Netz und überall, wo der Tipp ankommt', async () => {
		await seite();
		vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('offline')));
		await weg_und_zurueck();
		for (const geraet of [{ standalone: false, maxTouchPoints: 5 }, { maxTouchPoints: 5 }, { standalone: true, maxTouchPoints: 0 }]) {
			await seite(geraet);
			kam = [M('7', 'Platte fast voll')];
			await weg_und_zurueck();
			expect(gefragt).not.toHaveBeenCalled();
		}
		expect(angebot()).toEqual([]);
	});
});
