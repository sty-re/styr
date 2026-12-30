/**
 * Avatar und Name vom OIDC-Anbieter (lib/server/abgleich.ts, 2026-12-04).
 *
 * Der Anbieter spielt ein falsches `fetch` (das Bild) und ein falsches
 * openid-client (Refresh-Token und Userinfo).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, benutzerBild, sitzung } from '#lib/server/db/schema';
import {
	WIEDERHOLUNG_MS,
	abgleich_wenn_faellig,
	abgleichen,
	bild_adresse,
	bild_holen,
	sitzungen_aufraeumen
} from '#lib/server/abgleich';
import { leeren } from './hilfe';
import { eigenes_bild_entfernen, eigenes_bild_setzen } from '#lib/server/profil';

// auth.ts liest die OIDC-Zugangsdaten; die braucht hier niemand.
vi.mock('../src/lib/server/anbieter.ts', async (echt) => ({
	...(await echt<object>()),
	hole_konfiguration: async () => ({}),
	beim_anbieter: (fragen: (konfig: unknown) => unknown) => fragen({})
}));
vi.mock('../src/lib/server/auth.ts', () => ({
	ansprueche_lesen: (a: Record<string, unknown>) => ({
		sub: String(a.sub),
		benutzername: String(a.preferred_username),
		anzeigename: String(a.name),
		email: a.email ? String(a.email) : null,
		bild_url: a.picture ? String(a.picture) : null
	})
}));

const userinfo = vi.hoisted(() => ({ wert: {} as Record<string, unknown> }));
/** Was der falsche Anbieter beim Token-Tausch tut. */
const anbieter = vi.hoisted(() => ({
	abgelehnt: new Set<string>(),
	netz_weg: false,
	getauscht: [] as string[]
}));
vi.mock('openid-client', () => ({
	refreshTokenGrant: async (_k: unknown, alt: string) => {
		anbieter.getauscht.push(alt);
		if (anbieter.netz_weg) throw new TypeError('fetch failed');
		// So meldet openid-client die Ablehnung (ResponseBodyError).
		if (anbieter.abgelehnt.has(alt)) throw Object.assign(new Error('invalid_grant'), { error: 'invalid_grant' });
		return { access_token: 'zugang', refresh_token: `${alt}-neu` };
	},
	fetchUserInfo: async () => userinfo.wert
}));

beforeEach(async () => {
	await leeren();
	anbieter.abgelehnt.clear();
	anbieter.netz_weg = false;
	anbieter.getauscht = [];
	userinfo.wert = { sub: 'sub-ben', preferred_username: 'ben', name: 'Ben', email: null, picture: BILD };
});

const BILD = 'https://auth.test/media/ben.png';
const png = (n: number) => new Uint8Array([137, 80, 78, 71, n]);

/** Ein falscher Bildserver, der mitzählt, was gefragt wurde. */
function bildserver(antworten: Array<() => Response>) {
	const anfragen: RequestInit[] = [];
	const abruf = (async (_url: string, init: RequestInit) => {
		anfragen.push(init);
		return antworten[Math.min(anfragen.length - 1, antworten.length - 1)]();
	}) as unknown as typeof fetch;
	return { abruf, anfragen };
}

const als_bild = (daten: Uint8Array<ArrayBuffer>, kopf: Record<string, string> = {}) => () =>
	new Response(daten, { headers: { 'content-type': 'image/png', ...kopf } });

async function ben(bild_url: string | null = BILD) {
	const [b] = await db
		.insert(benutzer)
		.values({ oidcSub: 'sub-ben', benutzername: 'ben', anzeigename: 'Ben', bildUrl: bild_url })
		.returning();
	return b;
}

const gespeichert = async (id: string) =>
	(await db.select().from(benutzerBild).where(eq(benutzerBild.benutzerId, id)))[0];

describe('Bild holen', () => {
	it('legt das Bild ab und gibt eine eigene Adresse mit Zeitstempel', async () => {
		const b = await ben();
		const { abruf } = bildserver([als_bild(png(1))]);
		expect(await bild_holen(b.id, BILD, abruf)).toBe('neu');

		const bild = await gespeichert(b.id);
		expect(bild.mime).toBe('image/png');
		expect(Array.from(bild.daten)).toEqual(Array.from(png(1)));
		expect(bild_adresse(b.id, bild.geholtAm)).toBe(
			`/benutzerbild/${b.id}?v=${bild.geholtAm.getTime()}`
		);
		expect(bild_adresse(b.id, null)).toBeNull();
	});

	it('lässt die Adresse stehen, wenn dieselben Bytes wiederkommen', async () => {
		const b = await ben();
		const { abruf } = bildserver([als_bild(png(1))]);
		await bild_holen(b.id, BILD, abruf);
		const vorher = (await gespeichert(b.id)).geholtAm;

		expect(await bild_holen(b.id, BILD, abruf)).toBe('unveraendert');
		expect((await gespeichert(b.id)).geholtAm).toEqual(vorher);
	});

	it('fragt mit ETag nach und nimmt 304 als unverändert', async () => {
		const b = await ben();
		const { abruf, anfragen } = bildserver([
			als_bild(png(1), { etag: '"v1"' }),
			() => new Response(null, { status: 304 })
		]);
		await bild_holen(b.id, BILD, abruf);
		expect(await bild_holen(b.id, BILD, abruf)).toBe('unveraendert');
		expect(anfragen[1].headers).toEqual({ 'if-none-match': '"v1"' });
	});

	it('ersetzt ein geändertes Bild', async () => {
		const b = await ben();
		const { abruf } = bildserver([als_bild(png(1)), als_bild(png(2))]);
		await bild_holen(b.id, BILD, abruf);
		expect(await bild_holen(b.id, BILD, abruf)).toBe('neu');
		expect(Array.from((await gespeichert(b.id)).daten)).toEqual(Array.from(png(2)));
	});

	it('nimmt nichts an, was kein Bild ist, und behält das alte', async () => {
		const b = await ben();
		const { abruf } = bildserver([
			als_bild(png(1)),
			() => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
			() => new Response('weg', { status: 404 })
		]);
		await bild_holen(b.id, BILD, abruf);
		expect(await bild_holen(b.id, BILD, abruf)).toBe('fehler');
		expect(await bild_holen(b.id, BILD, abruf)).toBe('fehler');
		expect(Array.from((await gespeichert(b.id)).daten)).toEqual(Array.from(png(1)));
	});

	it('wirft nicht, wenn der Anbieter nicht erreichbar ist', async () => {
		const b = await ben();
		const abruf = (async () => {
			throw new TypeError('fetch failed');
		}) as unknown as typeof fetch;
		expect(await bild_holen(b.id, BILD, abruf)).toBe('fehler');
	});

	it('entfernt das Bild, wenn der Anbieter keins mehr hat', async () => {
		const b = await ben();
		await bild_holen(b.id, BILD, bildserver([als_bild(png(1))]).abruf);
		expect(await bild_holen(b.id, null)).toBe('entfernt');
		expect(await gespeichert(b.id)).toBeUndefined();
	});

	it('lässt ein eigenes Bild stehen, auch wenn der Anbieter eins hat oder keins mehr', async () => {
		const b = await ben();
		await eigenes_bild_setzen(b.id, 'image/png', png(9));
		const { abruf, anfragen } = bildserver([als_bild(png(1))]);
		expect(await bild_holen(b.id, BILD, abruf)).toBe('unveraendert');
		expect(anfragen).toHaveLength(0);
		expect(await bild_holen(b.id, null)).toBe('unveraendert');
		expect(Array.from((await gespeichert(b.id)).daten)).toEqual(Array.from(png(9)));

		// Weg damit: Das Bild vom Anbieter kommt wieder.
		await eigenes_bild_entfernen({ ...b, bildUrl: null });
		expect(await gespeichert(b.id)).toBeUndefined();
		expect(await bild_holen(b.id, BILD, abruf)).toBe('neu');
	});
});

describe('Täglicher Abgleich', () => {
	it('holt ohne Refresh-Token nur das Bild', async () => {
		const b = await ben();
		expect(await abgleichen(b, { abruf: bildserver([als_bild(png(1))]).abruf })).toBe(true);
		const [nachher] = await db.select().from(benutzer);
		expect(nachher.anzeigename).toBe('Ben');
		expect(nachher.abgeglichenAm).toBeInstanceOf(Date);
		expect(await gespeichert(b.id)).toBeDefined();
	});

	it('gleicht Name und Bild per Userinfo ab und speichert das neue Refresh-Token', async () => {
		const b = await ben();
		await db.insert(sitzung).values({
			id: 'sitzung-1',
			benutzerId: b.id,
			laeuftAbAm: new Date(Date.now() + 60_000),
			refreshToken: 'rt'
		});
		userinfo.wert = {
			sub: 'sub-ben',
			preferred_username: 'ben',
			name: 'Ben M.',
			email: 'ben@example.org',
			picture: 'https://auth.test/media/ben-neu.png'
		};
		const { abruf } = bildserver([als_bild(png(3))]);

		expect(await abgleichen(b, { abruf })).toBe(true);
		const [nachher] = await db.select().from(benutzer);
		expect(nachher).toMatchObject({
			anzeigename: 'Ben M.',
			email: 'ben@example.org',
			bildUrl: 'https://auth.test/media/ben-neu.png'
		});
		const [s] = await db.select().from(sitzung);
		expect(s.refreshToken).toBe('rt-neu');
		expect(Array.from((await gespeichert(b.id)).daten)).toEqual(Array.from(png(3)));
	});

	it('zählt einen gescheiterten Bildabruf nicht als abgeglichen', async () => {
		const b = await ben();
		const { abruf } = bildserver([() => new Response('weg', { status: 500 })]);
		expect(await abgleichen(b, { nur_bild: true, abruf })).toBe(false);
		const [nachher] = await db.select().from(benutzer);
		expect(nachher.abgeglichenAm).toBeNull();
	});
});

describe('Welches Refresh-Token (styr-intern #53)', () => {
	const TAG = 24 * 60 * 60 * 1000;
	async function sitzungen(b: { id: string }, zeilen: Array<[string, number, string | null]>) {
		for (const [id, in_ms, refreshToken] of zeilen) {
			await db.insert(sitzung).values({ id, benutzerId: b.id, laeuftAbAm: new Date(Date.now() + in_ms), refreshToken });
		}
	}
	const token_von = async (id: string) =>
		(await db.select().from(sitzung).where(eq(sitzung.id, id)))[0]?.refreshToken;

	it('nimmt das der jüngsten noch gültigen Sitzung', async () => {
		const b = await ben();
		await sitzungen(b, [
			['abgelaufen', -TAG, 'rt-tot'],
			['bald', 60_000, 'rt-bald'],
			['frisch', 90 * TAG, 'rt-frisch']
		]);
		expect(await abgleichen(b, { abruf: bildserver([als_bild(png(1))]).abruf })).toBe(true);
		expect(anbieter.getauscht).toEqual(['rt-frisch']);
		expect(await token_von('frisch')).toBe('rt-frisch-neu');
	});

	it('löscht ein abgelehntes Token und versucht das nächste', async () => {
		const b = await ben();
		await sitzungen(b, [
			['a', 90 * TAG, 'rt-a'],
			['b', 30 * TAG, 'rt-b']
		]);
		anbieter.abgelehnt.add('rt-a');
		expect(await abgleichen(b, { abruf: bildserver([als_bild(png(1))]).abruf })).toBe(true);
		expect(anbieter.getauscht).toEqual(['rt-a', 'rt-b']);
		expect(await token_von('a')).toBeNull();
		expect(await token_von('b')).toBe('rt-b-neu');
		// Die Sitzung selbst bleibt (styr-intern #54).
		expect(await db.select().from(sitzung)).toHaveLength(2);
	});

	it('zählt eine fehlende Userinfo als gescheitert, auch wenn das Bild kam', async () => {
		const b = await ben();
		await sitzungen(b, [['a', 90 * TAG, 'rt-a']]);
		anbieter.netz_weg = true;
		expect(await abgleichen(b, { abruf: bildserver([als_bild(png(1))]).abruf })).toBe(false);
		const [nachher] = await db.select().from(benutzer);
		expect(nachher.abgeglichenAm).toBeNull();
		expect(await token_von('a')).toBe('rt-a');
	});

	it('räumt abgelaufene Sitzungen weg, gültige bleiben', async () => {
		const b = await ben();
		await sitzungen(b, [
			['alt-1', -TAG, 'rt-1'],
			['alt-2', -1000, null],
			['gilt', TAG, 'rt-3']
		]);
		expect(await sitzungen_aufraeumen()).toBe(2);
		expect((await db.select().from(sitzung)).map((z) => z.id)).toEqual(['gilt']);
	});
});

describe('Nach einem Fehlschlag (styr-intern #52)', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('wartet eine Stunde, statt bei jeder Anfrage neu zu holen', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const b = await ben();
		const { abruf, anfragen } = bildserver([() => new Response('weg', { status: 404 })]);

		await abgleich_wenn_faellig(b, abruf);
		expect(anfragen).toHaveLength(1);
		expect(abgleich_wenn_faellig(b, abruf)).toBeUndefined();
		vi.setSystemTime(Date.now() + WIEDERHOLUNG_MS - 1000);
		expect(abgleich_wenn_faellig(b, abruf)).toBeUndefined();
		expect(anfragen).toHaveLength(1);

		vi.setSystemTime(Date.now() + 2000);
		await abgleich_wenn_faellig(b, abruf);
		expect(anfragen).toHaveLength(2);
	});
});
