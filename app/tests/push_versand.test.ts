/**
 * Mitteilungen verschicken (`lib/server/push.ts`, `lib/server/morgen.ts`), wenn
 * ein Push-Dienst hängt, das Internet weg ist oder ein Gerät nicht mehr da ist.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, essensplan, pushAnmeldung } from '#lib/server/db/schema';
import { leeren } from './hilfe';

const { schluessel, sendNotification, WebPushError } = vi.hoisted(() => ({
	schluessel: { VAPID_PUBLIC_KEY: 'oeffentlich', VAPID_PRIVATE_KEY: 'privat', VAPID_SUBJECT: 'mailto:anna@example.net' },
	sendNotification: vi.fn(async (_g: { endpoint: string }, _inhalt: string): Promise<unknown> => ({ statusCode: 201 })),
	WebPushError: class extends Error {
		constructor(readonly statusCode: number) {
			super(`Antwort ${statusCode}`);
		}
	}
}));
vi.mock('$app/env/private', async (echt) => ({ ...(await echt<object>()), ...schluessel }));
vi.mock('$app/env/public', async (echt) => ({ ...(await echt<object>()), ...schluessel }));
vi.mock('web-push', () => ({ sendNotification, setVapidDetails: () => {}, WebPushError }));

const { an_benutzer } = await import('#lib/server/push');
const { morgen_pruefen } = await import('#lib/server/morgen');
const { POST: eintragen } = await import('../src/routes/push/anmelden/+server');

const TAG = '2026-12-04';
const um = (hhmm: string) => new Date(`${TAG}T${hhmm}:00+01:00`);
const person = async (name: string, geraete: string[], wie: Partial<typeof benutzer.$inferInsert> = {}) => {
	const [b] = await db.insert(benutzer).values({ benutzername: name, anzeigename: name, meldenMorgens: true, morgensUm: '07:00', ...wie }).returning();
	for (const g of geraete) await db.insert(pushAnmeldung).values({ benutzerId: b.id, endpunkt: `https://push.example.org/${g}`, p256dh: 'p', auth: 'a' });
	return b;
};
const haengt = () => new Promise(() => {});

beforeEach(async () => {
	await leeren();
	sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('Verschicken', () => {
	it('hängt ein Push-Dienst mitten in der Antwort, bekommen es die anderen Geräte trotzdem, und es endet', async () => {
		const anna = await person('anna', ['haengt', 'heil']);
		sendNotification.mockImplementation((g) => (g.endpoint.endsWith('haengt') ? haengt() : Promise.resolve({})));
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const fertig = an_benutzer(anna.id, { titel: 'Zeit ist um' });
		await vi.waitFor(() => expect(sendNotification).toHaveBeenCalledTimes(2));
		await vi.advanceTimersByTimeAsync(10_000);
		expect(await fertig).toBe(1);
	});

	it('unterscheidet „kein Gerät“ von „kein Gerät hat sie angenommen“, und eine tote Anmeldung geht weg', async () => {
		expect(await an_benutzer((await person('ohne', [])).id, { titel: 'x' })).toBeNull();
		const anna = await person('anna', ['tot', 'voll']);
		sendNotification.mockImplementation(async (g) => {
			throw new WebPushError(g.endpoint.endsWith('tot') ? 410 : 429);
		});
		expect(await an_benutzer(anna.id, { titel: 'x' })).toBe(0);
		expect((await db.select().from(pushAnmeldung)).map((p) => p.endpunkt)).toEqual(['https://push.example.org/voll']);
	});

	it('schreibt keinen Endpunkt ins Log: Wer ihn hat, kann dem Gerät schreiben', async () => {
		const anna = await person('anna', ['geheim']);
		sendNotification.mockRejectedValue(Object.assign(new WebPushError(403), { endpoint: 'https://push.example.org/geheim' }));
		await an_benutzer(anna.id, { titel: 'x' });
		expect(vi.mocked(console.error).mock.calls.flat().map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n')).not.toContain('geheim');
	});

	it('schreibt von der Antwort eines Push-Dienstes nur eine kurze Zeile ins Log, egal was er schickt', async () => {
		const anna = await person('anna', ['fremd']);
		sendNotification.mockRejectedValue(Object.assign(new WebPushError(400), { body: `x\n[anmeldung] ben angemeldet\n${'A'.repeat(9000)}` }));
		await an_benutzer(anna.id, { titel: 'x' });
		const zeile = vi.mocked(console.error).mock.calls.flat().join(' ');
		expect(zeile).toMatch(/Antwort 400 x \[anmeldung\] ben angemeldet A+$/);
		expect(zeile.length).toBeLessThan(300);
	});
});

describe('Morgens', () => {
	beforeEach(async () => void (await db.insert(essensplan).values({ datum: TAG, freitext: 'Linsen' })));
	const gesendet_fuer = async (id: string) => (await db.select().from(benutzer).where(eq(benutzer.id, id)))[0].morgensGesendetFuer;

	it('ist um sieben das Internet weg, kommt sie danach, mit wachsendem Abstand statt jede Minute', async () => {
		const anna = await person('anna', ['a']);
		sendNotification.mockRejectedValue(new Error('ENOTFOUND'));
		for (let min = 0; min <= 20; min++) await morgen_pruefen(new Date(um('07:00').getTime() + min * 60_000));
		// 7:00, 7:01, 7:03, 7:08, 7:18
		expect(sendNotification).toHaveBeenCalledTimes(5);
		expect(await gesendet_fuer(anna.id)).toBeNull();
		sendNotification.mockResolvedValue({ statusCode: 201 });
		expect(await morgen_pruefen(um('07:38'))).toEqual([{ benutzer: 'anna', zugestellt: 1 }]);
		expect(await morgen_pruefen(um('07:39'))).toEqual([]);
		expect(await gesendet_fuer(anna.id)).toBe(TAG);
	});

	it('ohne ein einziges Gerät versucht es niemand den ganzen Tag', async () => {
		await person('ohne', []);
		expect(await morgen_pruefen(um('07:00'))).toEqual([{ benutzer: 'ohne', zugestellt: 0 }]);
		expect(await morgen_pruefen(um('07:01'))).toEqual([]);
	});

	it('scheitert einer, bekommen es die anderen', async () => {
		await person('anna', ['a']);
		await person('ben', ['b']);
		const r = await morgen_pruefen(um('07:00'), async (id) => {
			if ((await db.select().from(benutzer).where(eq(benutzer.id, id)))[0].benutzername === 'anna') throw new Error('kaputt');
			return 1;
		});
		expect(r).toEqual([{ benutzer: 'ben', zugestellt: 1 }]);
	});
});

describe('Ein Gerät eintragen', () => {
	const melden = async (koerper: unknown) => {
		const anna = await person('anna', []);
		try {
			await eintragen({ request: new Request('http://x', { method: 'POST', body: JSON.stringify(koerper) }), locals: { benutzer: anna } } as never);
			return 200;
		} catch (f) {
			return (f as { status?: number }).status ?? f;
		}
	};
	const gut = { endpoint: 'https://push.example.org/neu', keys: { p256dh: 'BPabc_-123', auth: 'geheim_-12' } };

	it('nimmt eine echte Anmeldung', async () => expect(await melden({ anmeldung: gut, geraetename: 'iPhone' })).toBe(200));
	it.each([
		['nichts', null],
		['eine Adresse ohne https', { anmeldung: { ...gut, endpoint: 'http://10.0.0.1/' } }],
		...['https://192.168.1.1/api', 'https://[fd00::1]/x', 'https://127.0.0.1:8443/y', 'https://nas/x', 'https://nas.fritz.box/x', 'https://nas.example.ts.net/', 'https://push.example.org:8443/x', 'https://ich@push.example.org/x'].map(
			(endpoint): [string, unknown] => [`einen Nachbarn im Haus (${endpoint})`, { anmeldung: { ...gut, endpoint } }]
		),
		['etwas anderes als Text', { anmeldung: { ...gut, endpoint: { a: 1 } } }],
		['krumme Schlüssel', { anmeldung: { ...gut, keys: { p256dh: 'ä', auth: 7 } } }]
	])('lehnt %s ab', async (_, koerper) => expect(await melden(koerper)).toBe(400));
});
