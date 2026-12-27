/**
 * Abmelden (styr-intern #51): Die Push-Anmeldung dieses Geräts geht mit, das
 * Refresh-Token wird beim Anbieter widerrufen, wenn er einen
 * revocation_endpoint nennt, danach „Abgemeldet“.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { benutzer, pushAnmeldung, sitzung } from '#lib/server/db/schema';
import { leeren } from './hilfe';
import { konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzungs_hash } from '#lib/server/auth';
import { POST as abmelden } from '../src/routes/abmelden/+server';

const widerrufen = vi.hoisted(() => [] as string[]);
const anbieter = vi.hoisted(() => ({ widerruf: true as boolean, haengt: false as boolean }));
vi.mock('openid-client', () => ({
	None: () => undefined,
	allowInsecureRequests: Symbol(),
	discovery: async () => ({
		serverMetadata: () => (anbieter.widerruf ? { revocation_endpoint: 'https://sso.test/revoke' } : {})
	}),
	tokenRevocation: async (_k: unknown, token: string) => {
		widerrufen.push(token);
		if (anbieter.haengt) await new Promise(() => {});
	}
}));

beforeEach(async () => {
	await leeren();
	widerrufen.length = 0;
	anbieter.widerruf = true;
	anbieter.haengt = false;
	konfig_setzen(undefined);
});

async function person(name: string) {
	const [b] = await db
		.insert(benutzer)
		.values({ oidcSub: `sub-${name}`, benutzername: name, anzeigename: name })
		.returning();
	return b;
}

async function geraet(b: { id: string }, endpunkt: string) {
	await db.insert(pushAnmeldung).values({ benutzerId: b.id, endpunkt, p256dh: 'p', auth: 'a' });
}

/** Ruft /abmelden auf und gibt zurück, wohin es weiterleitet. */
async function abmelden_als(b: { id: string } | null, felder: Record<string, string>, sitzungs_id = 'sitzung-1') {
	const geloescht: string[] = [];
	const request = new Request('http://styr.test/abmelden', { method: 'POST', body: new URLSearchParams(felder) });
	const cookies = { get: () => sitzungs_id, delete: (name: string) => geloescht.push(name) };
	try {
		await abmelden({ request, cookies, locals: { benutzer: b } } as any);
	} catch (e) {
		return { ziel: (e as { location?: string }).location, geloescht };
	}
	return { ziel: undefined, geloescht };
}

describe('Abmelden (styr-intern #51)', () => {
	it('trägt dieses Gerät aus, widerruft das Token und führt auf „Abgemeldet“', async () => {
		const ben = await person('ben');
		const anna = await person('anna');
		await geraet(ben, 'https://push.test/ben-iphone');
		await geraet(ben, 'https://push.test/ben-mac');
		await geraet(anna, 'https://push.test/anna-ipad');
		await db.insert(sitzung).values({
			id: sitzungs_hash('sitzung-1'),
			benutzerId: ben.id,
			laeuftAbAm: new Date(Date.now() + 60_000),
			refreshToken: 'rt-ben'
		});

		const { ziel, geloescht } = await abmelden_als(ben, { endpunkt: 'https://push.test/ben-iphone' });

		expect(ziel).toBe('/abgemeldet');
		expect(geloescht).toHaveLength(1);
		expect((await db.select().from(pushAnmeldung)).map((z) => z.endpunkt).sort()).toEqual([
			'https://push.test/anna-ipad',
			'https://push.test/ben-mac'
		]);
		expect(await db.select().from(sitzung)).toHaveLength(0);
		expect(widerrufen).toEqual(['rt-ben']);
	});

	it('lässt fremde Geräte stehen, auch wenn ihr Endpunkt mitkommt', async () => {
		const ben = await person('ben');
		const anna = await person('anna');
		await geraet(anna, 'https://push.test/anna-ipad');
		await abmelden_als(ben, { endpunkt: 'https://push.test/anna-ipad' });
		expect(await db.select().from(pushAnmeldung)).toHaveLength(1);
	});

	it('geht auch ohne Endpunkt und ohne Refresh-Token', async () => {
		const ben = await person('ben');
		await db.insert(sitzung).values({ id: sitzungs_hash('sitzung-1'), benutzerId: ben.id, laeuftAbAm: new Date(Date.now() + 60_000) });
		expect((await abmelden_als(ben, {})).ziel).toBe('/abgemeldet');
		expect(await db.select().from(sitzung)).toHaveLength(0);
		expect(widerrufen).toEqual([]);
	});

	it('wartet nicht auf einen Anbieter, der hängt', async () => {
		const ben = await person('ben');
		await db.insert(sitzung).values({
			id: sitzungs_hash('sitzung-1'),
			benutzerId: ben.id,
			laeuftAbAm: new Date(Date.now() + 60_000),
			refreshToken: 'rt-ben'
		});
		anbieter.haengt = true;
		const beginn = performance.now();
		expect((await abmelden_als(ben, {})).ziel).toBe('/abgemeldet');
		// Nach drei Sekunden gäbe Styr von selbst auf. So lange soll niemand auf „Abgemeldet“ warten.
		expect(performance.now() - beginn).toBeLessThan(2000);
		expect(await db.select().from(sitzung)).toHaveLength(0);
		expect(widerrufen).toEqual(['rt-ben']);
	});

	it('widerruft nicht, wenn der Anbieter keinen Endpunkt dafür nennt', async () => {
		const ben = await person('ben');
		await db.insert(sitzung).values({
			id: sitzungs_hash('sitzung-1'),
			benutzerId: ben.id,
			laeuftAbAm: new Date(Date.now() + 60_000),
			refreshToken: 'rt-ben'
		});
		anbieter.widerruf = false;
		expect((await abmelden_als(ben, {})).ziel).toBe('/abgemeldet');
		expect(await db.select().from(sitzung)).toHaveLength(0);
		expect(widerrufen).toEqual([]);
	});
});
