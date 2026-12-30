/**
 * Der Kontakt für den Push-Dienst (`VAPID_SUBJECT`, lib/server/push.ts). `web-push` prüft
 * hier wirklich, nur verschickt wird nichts: An einem Kontakt, den es nicht nimmt,
 * scheiterte sonst jede Mitteilung mit einem Fehler 500.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { benutzer, pushAnmeldung } from '#lib/server/db/schema';
import { leeren } from './hilfe';

const { werte, umgebung, setVapidDetails, sendNotification } = vi.hoisted(() => {
	const werte = { VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: undefined as string | undefined };
	return {
		werte,
		umgebung: async (echt: <T>() => Promise<T>) => {
			const m = { ...(await echt<object>()) };
			for (const k of Object.keys(werte) as (keyof typeof werte)[]) Object.defineProperty(m, k, { get: () => werte[k], enumerable: true });
			return m;
		},
		setVapidDetails: vi.fn(),
		sendNotification: vi.fn(async () => ({ statusCode: 201 }))
	};
});
vi.mock('$app/env/private', umgebung);
vi.mock('$app/env/public', umgebung);
vi.mock('web-push', async (echt) => {
	const w = await echt<typeof import('web-push')>();
	setVapidDetails.mockImplementation(w.setVapidDetails);
	return { ...w, setVapidDetails, sendNotification };
});

let anna: string;
let gemeldet: string[];
beforeEach(async () => {
	await leeren();
	[{ id: anna }] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning({ id: benutzer.id });
	await db.insert(pushAnmeldung).values({ benutzerId: anna, endpunkt: 'https://push.example.org/anna', p256dh: 'p', auth: 'a' });
	const paar = (await vi.importActual<{ generateVAPIDKeys: () => { publicKey: string; privateKey: string } }>('web-push')).generateVAPIDKeys();
	Object.assign(werte, { VAPID_PUBLIC_KEY: paar.publicKey, VAPID_PRIVATE_KEY: paar.privateKey, VAPID_SUBJECT: undefined });
	gemeldet = [];
	for (const wie of ['warn', 'error'] as const) vi.spyOn(console, wie).mockImplementation((...t) => void gemeldet.push(t.join(' ')));
	vi.stubEnv('ORIGIN', undefined);
	setVapidDetails.mockClear();
	sendNotification.mockClear();
	// Styr merkt sich, dass es eingerichtet ist. Jeder Test beginnt wie nach einem Neustart.
	vi.resetModules();
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

/** Nach einem Start mit diesem Kontakt zweimal schicken: was ankam, und welcher Kontakt dabei galt. */
async function mit(kontakt: string | undefined) {
	werte.VAPID_SUBJECT = kontakt;
	const { an_benutzer, push_bereit } = await import('#lib/server/push');
	return { bereit: push_bereit(), kamen: [await an_benutzer(anna, { titel: 'x' }), await an_benutzer(anna, { titel: 'x' })], kontakt: setVapidDetails.mock.calls.at(-1)?.[0] };
}

it.each(['mailto:anna@example.net', 'https://styr.example.net'])('%s bleibt, wie es ist', async (kontakt) => {
	expect(await mit(kontakt)).toEqual({ bereit: true, kamen: [1, 1], kontakt });
	expect(gemeldet).toEqual([]);
});

it('eine reine E-Mail-Adresse bekommt mailto: davor', async () => {
	expect(await mit('anna@example.net')).toEqual({ bereit: true, kamen: [1, 1], kontakt: 'mailto:anna@example.net' });
	expect(gemeldet).toEqual([]);
});

it.each(['Anna', 'styr.example.net', 'http://styr.example.net', 'https://localhost', 'mailto:', 'mailto:Anna <anna@example.net>'])(
	'statt „%s“ gilt die Vorgabe, und das steht einmal im Log',
	async (kontakt) => {
		expect(await mit(kontakt)).toEqual({ bereit: true, kamen: [1, 1], kontakt: 'https://sty.re' });
		expect(gemeldet).toEqual([expect.stringMatching(/VAPID_SUBJECT.*https:\/\/sty\.re/)]);
	}
);

it('die eigene Adresse geht nie an den Push-Dienst: Apple lehnt Namen ab, die es nur zu Hause gibt', async () => {
	vi.stubEnv('ORIGIN', 'https://nas.local:3000');
	expect((await mit('Anna')).kontakt).toBe('https://sty.re');
	const start = readFileSync(new URL('../start.sh', import.meta.url), 'utf8');
	expect(start).toContain('export VAPID_SUBJECT=https://sty.re\n');
	expect(start).not.toMatch(/VAPID_SUBJECT=\S*ORIGIN/);
});

it('ohne Kontakt bleiben Mitteilungen aus, und mit unbrauchbaren Schlüsseln auch, ohne Fehler bei jedem Versuch', async () => {
	expect(await mit(undefined)).toMatchObject({ bereit: false, kamen: [null, null] });
	expect(gemeldet).toEqual([]);
	vi.resetModules();
	werte.VAPID_PRIVATE_KEY = 'kaputt';
	expect(await mit('mailto:anna@example.net')).toMatchObject({ bereit: false, kamen: [null, null] });
	expect(gemeldet).toEqual([expect.stringContaining('VAPID')]);
	expect(sendNotification).not.toHaveBeenCalled();
});
