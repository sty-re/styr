/**
 * Lebenszeichen der Scanstation (2026-12-06, styr-intern #75): wann die
 * Station neu lädt, dass der Aufruf „zuletzt gesehen“ nachträgt und was
 * die Metriken daraus machen.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { isRedirect } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import { produkt, scanEingang, station } from '#lib/server/db/schema';
import { darf_neu_laden, entkoppelt, NEU_LADEN_SPERRE_MS, RUHE_MS, type Lage } from '#lib/lebenszeichen';
import { koppelcode_erzeugen, koppeln, STATION_COOKIE, station_anlegen, station_entfernen } from '#lib/server/station_geraet';
import { sammeln } from '#lib/server/metriken';
import { handle } from '../src/hooks.server';
import { GET } from '../src/routes/vorrat/station/lebenszeichen/+server';
import { leeren } from './hilfe';

beforeEach(leeren);

const JETZT = 1_800_000_000_000;
const ruhig: Lage = {
	hier: 'a',
	server: 'b',
	beschaeftigt: false,
	letzte_handlung: JETZT - RUHE_MS,
	jetzt: JETZT,
	versuch: null
};

describe('darf_neu_laden', () => {
	it('lädt nur bei einer anderen Fassung', () => {
		expect(darf_neu_laden(ruhig)).toBe(true);
		expect(darf_neu_laden({ ...ruhig, server: 'a' })).toBe(false);
		expect(darf_neu_laden({ ...ruhig, server: '' })).toBe(false);
	});

	it('nie mitten in einer Handlung oder kurz nach einem Scan', () => {
		expect(darf_neu_laden({ ...ruhig, beschaeftigt: true })).toBe(false);
		expect(darf_neu_laden({ ...ruhig, letzte_handlung: JETZT - RUHE_MS + 1 })).toBe(false);
	});

	it('versucht dieselbe Fassung erst nach der Sperre wieder', () => {
		const versuch = { fassung: 'b', zeit: JETZT - NEU_LADEN_SPERRE_MS + 1 };
		expect(darf_neu_laden({ ...ruhig, versuch })).toBe(false);
		expect(darf_neu_laden({ ...ruhig, versuch: { ...versuch, zeit: JETZT - NEU_LADEN_SPERRE_MS } })).toBe(true);
		// Eine noch neuere Fassung wartet nicht auf die Sperre der vorigen.
		expect(darf_neu_laden({ ...ruhig, server: 'c', versuch })).toBe(true);
	});
});

describe('entkoppelt', () => {
	it('erkennt die Umleitung zum Koppeln', () => {
		expect(entkoppelt({ redirected: true, url: 'https://styr.test/station/koppeln' })).toBe(true);
		expect(entkoppelt({ redirected: false, url: 'https://styr.test/station/koppeln' })).toBe(false);
		expect(entkoppelt({ redirected: true, url: 'https://styr.test/anmelden?weiter=%2F' })).toBe(false);
		expect(entkoppelt({ redirected: true, url: '' })).toBe(false);
	});
});

async function gekoppelt(name = 'HWR') {
	const s = await station_anlegen(name, 'hwr', null);
	const { code } = await koppelcode_erzeugen(s.id);
	const k = await koppeln(code);
	if (!k) throw new Error('Koppeln ging nicht');
	return { s, schluessel: k.schluessel };
}

/** Ruft den Hook mit dem Stations-Cookie auf und danach, falls er durchlässt, den Endpunkt. */
async function lebenszeichen_rufen(schluessel: string) {
	const pfad = '/vorrat/station/lebenszeichen';
	const locals = {} as App.Locals;
	const da: Record<string, string> = { [STATION_COOKIE]: schluessel };
	const event = {
		url: new URL(`https://styr.test${pfad}`),
		request: new Request(`https://styr.test${pfad}`),
		cookies: {
			get: (n: string) => da[n],
			set: (n: string, w: string) => (da[n] = w),
			delete: (n: string) => delete da[n]
		},
		locals
	};
	try {
		return await handle({ event: event as any, resolve: async (e: any) => GET(e) });
	} catch (f) {
		if (isRedirect(f)) return f.location;
		throw f;
	}
}

describe('Lebenszeichen am Server', () => {
	it('trägt „zuletzt gesehen“ nach und nennt Fassung und Station', async () => {
		const { s, schluessel } = await gekoppelt();
		const vorher = new Date(Date.now() - 10 * 60_000);
		await db.update(station).set({ zuletztGesehen: vorher }).where(eq(station.id, s.id));

		const antwort = await lebenszeichen_rufen(schluessel);
		expect(antwort).toBeInstanceOf(Response);
		const r = antwort as Response;
		expect(r.headers.get('cache-control')).toBe('no-store');
		const body = await r.json();
		expect(body.station).toBe('HWR');
		expect(typeof body.fassung).toBe('string');

		const [nach] = await db.select().from(station).where(eq(station.id, s.id));
		expect(nach.zuletztGesehen!.getTime()).toBeGreaterThan(vorher.getTime() + 9 * 60_000);
	});

	it('eine entfernte Station landet beim Koppeln', async () => {
		const { s, schluessel } = await gekoppelt();
		await station_entfernen(s.id);
		expect(await lebenszeichen_rufen(schluessel)).toBe('/station/koppeln');
	});
});

describe('Metriken der Station', () => {
	const reihen = (r: Awaited<ReturnType<typeof sammeln>>, name: string) => r.filter((x) => x.name === name);

	it('Sekunden seit dem Lebenszeichen je gekoppelter Station, Eingang wartend', async () => {
		const jetzt = new Date();
		const { s } = await gekoppelt('HWR');
		await db.update(station).set({ zuletztGesehen: new Date(jetzt.getTime() - 125_000) }).where(eq(station.id, s.id));
		// Angelegt, aber nie gekoppelt: kein Gerät, das schweigen könnte.
		await station_anlegen('Küche', 'kueche', null);

		const [p] = await db.insert(produkt).values({ code: '09520123456788' }).returning();
		await db.insert(scanEingang).values([
			{ produktId: p.id, richtung: 'ein' },
			{ produktId: p.id, richtung: 'aus' }
		]);

		const r = await sammeln(jetzt);
		expect(reihen(r, 'styr_stationen_gekoppelt')[0]?.wert).toBe(1);
		expect(reihen(r, 'styr_scan_eingang_wartend')[0]?.wert).toBe(2);
		const sek = reihen(r, 'styr_station_sekunden_seit_lebenszeichen');
		expect(sek).toHaveLength(1);
		expect(sek[0].labels).toEqual({ station: 'HWR' });
		expect(sek[0].wert).toBe(125);
	});

	it('ohne gekoppelte Station keine Reihe je Station', async () => {
		const r = await sammeln(new Date());
		expect(reihen(r, 'styr_stationen_gekoppelt')[0]?.wert).toBe(0);
		expect(reihen(r, 'styr_station_sekunden_seit_lebenszeichen')).toHaveLength(0);
	});
});
