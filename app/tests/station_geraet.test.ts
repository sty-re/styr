/**
 * Scanstationen koppeln (2026-12-06, styr-intern #74): Codes, Geräteschlüssel,
 * was das Cookie öffnet (hooks.server.ts) und dass Buchungen den Namen
 * der Station tragen.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { isRedirect } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import { benutzer, lebensmittel, produkt, station, vorrat, vorratBuchung } from '#lib/server/db/schema';
import {
	KOPPEL_MS,
	KOPPEL_VORSATZ,
	STATION_COOKIE,
	koppelcode_erzeugen,
	koppelcode_lesen,
	koppelcode_zeigen,
	koppeln,
	station_anlegen,
	station_darf,
	station_entfernen,
	station_pruefen,
	StationsFehler,
	stationen_setzen
} from '#lib/server/station_geraet';
import { scan_verarbeiten, station_rueckgaengig } from '#lib/server/station';
import { handle } from '../src/hooks.server';
import { actions as stationen_seite, load as stationen_laden } from '../src/routes/einstellungen/stationen/+page.server';
import { actions as koppel_seite, load as koppel_laden } from '../src/routes/station/koppeln/+page.server';
import { load as station_laden } from '../src/routes/vorrat/station/+page.server';
import { load as einstellungen_laden } from '../src/routes/einstellungen/+page.server';
import { GET as lebenszeichen } from '../src/routes/vorrat/station/lebenszeichen/+server';
import { sammeln } from '#lib/server/metriken';
import { leeren } from './hilfe';

beforeEach(leeren);

const GTIN = '09520123456788';

async function person() {
	const [b] = await db
		.insert(benutzer)
		.values({ oidcSub: 'test:ben', benutzername: 'ben', anzeigename: 'Ben' })
		.returning();
	return b;
}

/** Legt eine Station an und koppelt sie; gibt den Geräteschlüssel zurück. */
async function gekoppelt(name = 'HWR', ort = 'hwr') {
	const s = await station_anlegen(name, ort, null);
	const { code } = await koppelcode_erzeugen(s.id);
	const k = await koppeln(code);
	if (!k) throw new Error('Koppeln ging nicht');
	return { s, schluessel: k.schluessel };
}

/** Cookie-Attrappe wie in SvelteKit, merkt sich, was gesetzt und gelöscht wurde. */
function kekse(anfang: Record<string, string> = {}) {
	const da = { ...anfang };
	const gesetzt: Record<string, { wert: string; optionen: any }> = {};
	const geloescht: string[] = [];
	return {
		da,
		gesetzt,
		geloescht,
		get: (n: string) => da[n],
		set: (n: string, wert: string, optionen: any) => {
			da[n] = wert;
			gesetzt[n] = { wert, optionen };
		},
		delete: (n: string) => {
			delete da[n];
			geloescht.push(n);
		}
	};
}

/** Ruft den Hook auf; gibt die Umleitung zurück oder 'durch' samt locals. */
async function hook(pfad: string, cookies = kekse()) {
	const locals: App.Locals = {} as App.Locals;
	const event = {
		url: new URL(`https://styr.test${pfad}`),
		request: new Request(`https://styr.test${pfad}`),
		cookies,
		locals
	};
	try {
		await handle({ event: event as any, resolve: async () => new Response('ok') });
		return { ziel: 'durch', locals };
	} catch (f) {
		if (isRedirect(f)) return { ziel: f.location, locals };
		throw f;
	}
}

describe('Koppelcode', () => {
	it('liest Tippfehler-freundlich und mit Vorsatz vom Scanner', () => {
		expect(koppelcode_lesen('abcde-fgh23')).toBe('ABCDEFGH23');
		expect(koppelcode_lesen(' ABCDE FGH23 ')).toBe('ABCDEFGH23');
		expect(koppelcode_lesen(`${KOPPEL_VORSATZ}ABCDEFGH23`)).toBe('ABCDEFGH23');
		expect(koppelcode_zeigen('ABCDEFGH23')).toBe('ABCDE-FGH23');
		// Zeichen, die nicht vorkommen (0, O, 1, I, Y, Z), und falsche Längen
		expect(koppelcode_lesen('ABCDEFGH20')).toBeNull();
		expect(koppelcode_lesen('ABCDEFGHZ2')).toBeNull();
		expect(koppelcode_lesen('ABCDEFGH2')).toBeNull();
		expect(koppelcode_lesen('ABCDEFGH234')).toBeNull();
		expect(koppelcode_lesen('')).toBeNull();
	});

	it('gilt genau einmal', async () => {
		const s = await station_anlegen('HWR', 'hwr', null);
		const { code } = await koppelcode_erzeugen(s.id);
		const k = await koppeln(koppelcode_zeigen(code).toLowerCase());
		expect(k?.station.id).toBe(s.id);
		expect(k?.schluessel).toMatch(/^[A-Za-z0-9_-]{32}$/);
		expect(await koppeln(code)).toBeNull();

		// In der Datenbank steht kein Klartext.
		const [z] = await db.select().from(station);
		expect(z.koppelHash).toBeNull();
		expect(z.schluesselHash).not.toContain(k!.schluessel);
		expect(z.gekoppeltAm).not.toBeNull();
	});

	it('verfällt nach zehn Minuten', async () => {
		const s = await station_anlegen('HWR', 'hwr', null);
		const jetzt = new Date();
		const { code, bis } = await koppelcode_erzeugen(s.id, jetzt);
		expect(bis.getTime() - jetzt.getTime()).toBe(KOPPEL_MS);
		expect(await koppeln(code, new Date(jetzt.getTime() + KOPPEL_MS + 1))).toBeNull();
		expect(await koppeln(code, new Date(jetzt.getTime() + KOPPEL_MS - 1000))).not.toBeNull();
	});

	it('ein neuer Code ersetzt den alten, ein falscher öffnet nichts', async () => {
		const s = await station_anlegen('HWR', 'hwr', null);
		const alt = await koppelcode_erzeugen(s.id);
		const neu = await koppelcode_erzeugen(s.id);
		expect(await koppeln('ABCDEFGH23')).toBeNull();
		expect(await koppeln(alt.code)).toBeNull();
		expect(await koppeln(neu.code)).not.toBeNull();
	});

	it('für eine entfernte Station gibt es keinen Code', async () => {
		const s = await station_anlegen('HWR', 'hwr', null);
		await station_entfernen(s.id);
		await expect(koppelcode_erzeugen(s.id)).rejects.toBeInstanceOf(StationsFehler);
	});

	it('Anlegen prüft Name und Ort', async () => {
		await expect(station_anlegen('  ', 'hwr', null)).rejects.toBeInstanceOf(StationsFehler);
		await expect(station_anlegen('x'.repeat(41), 'hwr', null)).rejects.toBeInstanceOf(StationsFehler);
		await expect(station_anlegen('HWR', 'dachboden', null)).rejects.toBeInstanceOf(StationsFehler);
		expect((await station_anlegen(' Keller ', 'sonstiges', null)).name).toBe('Keller');
	});
});

describe('Geräteschlüssel', () => {
	it('neu koppeln sperrt das alte Gerät aus', async () => {
		const { s, schluessel } = await gekoppelt();
		expect((await station_pruefen(schluessel))?.station.id).toBe(s.id);
		const { code } = await koppelcode_erzeugen(s.id);
		// Solange der neue Code nicht benutzt ist, bleibt das alte Gerät drin.
		expect(await station_pruefen(schluessel)).not.toBeNull();
		const neu = await koppeln(code);
		expect(await station_pruefen(schluessel)).toBeNull();
		expect(await station_pruefen(neu!.schluessel)).not.toBeNull();
	});

	it('Entfernen wirkt sofort', async () => {
		const { s, schluessel } = await gekoppelt();
		expect(await station_entfernen(s.id)).toBe(true);
		expect(await station_pruefen(schluessel)).toBeNull();
		expect(await station_entfernen(s.id)).toBe(false);
	});

	it('trägt „zuletzt gesehen“ höchstens einmal je Minute nach', async () => {
		const { schluessel } = await gekoppelt();
		const t0 = new Date(Date.now() + 2 * 60_000);
		const a = await station_pruefen(schluessel, t0);
		expect(a?.frisch).toBe(true);
		expect(a?.station.zuletztGesehen?.getTime()).toBe(t0.getTime());
		expect((await station_pruefen(schluessel, new Date(t0.getTime() + 30_000)))?.frisch).toBe(false);
		expect((await station_pruefen(schluessel, new Date(t0.getTime() + 61_000)))?.frisch).toBe(true);
	});

	it('ein Schlüssel in falscher Form kommt nicht bis zur Datenbank', async () => {
		expect(await station_pruefen('')).toBeNull();
		expect(await station_pruefen('kurz')).toBeNull();
		expect(await station_pruefen('a'.repeat(32))).toBeNull();
	});
});

describe('Was das Cookie öffnet', () => {
	it('station_darf: nur Station, ihre Unterseiten und der Live-Kanal', () => {
		for (const p of ['/vorrat/station', '/vorrat/station/karte', '/live']) expect(station_darf(p)).toBe(true);
		for (const p of ['/', '/vorrat', '/vorrat/stationen', '/einstellungen/stationen', '/live/x', '/api/liste'])
			expect(station_darf(p)).toBe(false);
	});

	it('der Hook lässt die Station durch und leitet alles andere dorthin', async () => {
		const { s, schluessel } = await gekoppelt();
		const c = () => kekse({ [STATION_COOKIE]: schluessel });

		const r = await hook('/vorrat/station', c());
		expect(r.ziel).toBe('durch');
		expect(r.locals.station?.id).toBe(s.id);
		expect(r.locals.benutzer).toBeUndefined();

		expect((await hook('/vorrat/station/karte', c())).ziel).toBe('durch');
		expect((await hook('/station/koppeln', c())).ziel).toBe('durch');
		for (const p of ['/', '/vorrat', '/einstellungen/stationen', '/rezepte'])
			expect((await hook(p, c())).ziel).toBe('/vorrat/station');
	});

	it('ohne Cookie geht es zur Anmeldung, mit ungültigem zurück zum Koppeln', async () => {
		expect((await hook('/vorrat/station')).ziel).toMatch(/^\/anmelden\?weiter=/);
		expect((await hook('/station/koppeln')).ziel).toBe('durch');

		const c = kekse({ [STATION_COOKIE]: 'x'.repeat(32) });
		expect((await hook('/vorrat/station', c)).ziel).toBe('/station/koppeln');
		expect(c.geloescht).toContain(STATION_COOKIE);
		// Anderswo mit totem Cookie: wie ohne, also zur Anmeldung.
		expect((await hook('/', kekse({ [STATION_COOKIE]: 'x'.repeat(32) }))).ziel).toMatch(/^\/anmelden/);
	});

	it('das Cookie öffnet die Schnittstelle nicht', async () => {
		const { schluessel } = await gekoppelt();
		const event = {
			url: new URL('https://styr.test/api/liste'),
			request: new Request('https://styr.test/api/liste'),
			cookies: kekse({ [STATION_COOKIE]: schluessel }),
			locals: {} as App.Locals
		};
		const antwort = await handle({ event: event as any, resolve: async () => new Response('ok') });
		expect(antwort.status).toBe(401);
	});

	it('erneuert das Cookie, wenn die Station sich meldet', async () => {
		const { s, schluessel } = await gekoppelt();
		// Frisch gekoppelt: gerade gesehen, also noch nicht neu setzen.
		const a = kekse({ [STATION_COOKIE]: schluessel });
		await hook('/vorrat/station', a);
		expect(a.gesetzt[STATION_COOKIE]).toBeUndefined();

		await db.update(station).set({ zuletztGesehen: new Date(Date.now() - 5 * 60_000) }).where(eq(station.id, s.id));
		const b = kekse({ [STATION_COOKIE]: schluessel });
		await hook('/vorrat/station', b);
		expect(b.gesetzt[STATION_COOKIE]?.wert).toBe(schluessel);
		expect(b.gesetzt[STATION_COOKIE]?.optionen).toMatchObject({ httpOnly: true, secure: true, path: '/' });
		expect(b.gesetzt[STATION_COOKIE]?.optionen.maxAge).toBe(400 * 24 * 60 * 60);
	});
});

describe('Buchen als Station', () => {
	it('Buchungen tragen Name und Ort der Station, Rückgängig nur die eigenen', async () => {
		const { s } = await gekoppelt('Keller', 'sonstiges');
		const [t] = await db.insert(lebensmittel).values({ name: 'Tomaten', standardEinheit: 'Stück' }).returning();
		await db.insert(produkt).values({ code: GTIN, lebensmittelId: t.id, menge: 1, einheit: 'Dose' });

		const keller = { name: s.name, ort: s.ort };
		const r = await scan_verarbeiten({ gtin: GTIN, schluessel: 'k-1', richtung: 'ein', station: keller });
		expect(r.art).toBe('gebucht');
		const [v] = await db.select().from(vorrat);
		expect(v.ort).toBe('sonstiges');
		const [b] = await db.select().from(vorratBuchung);
		expect(b.station).toBe('Keller');

		// Eine Buchung der Vorgabe-Station danach, dann „Rückgängig“ im Keller:
		await scan_verarbeiten({ gtin: GTIN, schluessel: 'h-1', richtung: 'ein' });
		const zurueck = await station_rueckgaengig(null, 'Keller');
		expect(zurueck?.zurueckgenommen).toBe(true);
		const offen = await db.select().from(vorratBuchung).where(eq(vorratBuchung.station, 'Station'));
		expect(offen[0].zurueckgenommenAm).toBeNull();
	});
});

describe('Seiten', () => {
	const formular = (felder: Record<string, string>) =>
		new Request('https://styr.test/', { method: 'POST', body: new URLSearchParams(felder) });

	it('Einstellungen: anlegen, koppeln, entfernen nur angemeldet', async () => {
		const b = await person();
		const url = new URL('https://styr.test/einstellungen/stationen');
		const ohne: any = await stationen_seite.anlegen({ request: formular({ name: 'HWR', ort: 'hwr' }), locals: {} } as any);
		expect(ohne.status).toBe(401);

		await stationen_seite.anlegen({ request: formular({ name: 'HWR', ort: 'hwr' }), locals: { benutzer: b } } as any);
		const [s] = await db.select().from(station);
		expect(s.angelegtVon).toBe(b.id);

		const falsch: any = await stationen_seite.anlegen({ request: formular({ name: '', ort: 'hwr' }), locals: { benutzer: b } } as any);
		expect(falsch.status).toBe(400);

		const k: any = await stationen_seite.koppeln({ request: formular({ id: s.id }), locals: { benutzer: b }, url } as any);
		expect(k.koppeln.code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
		expect(k.koppeln.strichcode).toBe(KOPPEL_VORSATZ + k.koppeln.code.replace('-', ''));
		expect(k.koppeln.adresse).toBe(`https://styr.test/station/koppeln?code=${k.koppeln.code.replace('-', '')}`);

		const daten: any = await stationen_laden({ url, locals: {} } as any);
		expect(daten.stationen[0]).toMatchObject({ name: 'HWR', gekoppelt: false, codeOffen: true });

		await stationen_seite.entfernen({ request: formular({ id: s.id }), locals: { benutzer: b } } as any);
		expect(await db.select().from(station)).toHaveLength(0);
	});

	it('Koppelseite: Code in der Adresse oder im Formular setzt das Cookie', async () => {
		const s = await station_anlegen('HWR', 'hwr', null);

		// Über die Adresse
		let { code } = await koppelcode_erzeugen(s.id);
		let c = kekse();
		await expect(
			koppel_laden({ url: new URL(`https://styr.test/station/koppeln?code=${code}`), cookies: c, locals: {} } as any)
		).rejects.toSatisfy((f: any) => isRedirect(f) && f.location === '/vorrat/station');
		expect(c.gesetzt[STATION_COOKIE]?.optionen.httpOnly).toBe(true);
		expect((await station_pruefen(c.gesetzt[STATION_COOKIE].wert))?.station.id).toBe(s.id);

		// Derselbe Code ein zweites Mal
		const nochmal: any = await koppel_laden({
			url: new URL(`https://styr.test/station/koppeln?code=${code}`),
			cookies: kekse(),
			locals: {}
		} as any);
		expect(nochmal.fehler).toMatch(/gilt nicht/);

		// Vom Scanner ins Formular
		({ code } = await koppelcode_erzeugen(s.id));
		c = kekse();
		await expect(
			koppel_seite.default({ request: formular({ code: KOPPEL_VORSATZ + code }), cookies: c, url: new URL('https://styr.test/station/koppeln') } as any)
		).rejects.toSatisfy((f: any) => isRedirect(f));
		expect(c.gesetzt[STATION_COOKIE]).toBeDefined();

		const falsch: any = await koppel_seite.default({ request: formular({ code: 'ABCDE-FGH23' }), cookies: kekse(), url: new URL('https://styr.test/station/koppeln') } as any);
		expect(falsch.status).toBe(400);
	});
});

describe('Ausgeschaltet (STATIONEN=aus)', () => {
	const formular = (felder: Record<string, string>) =>
		new Request('https://styr.test/', { method: 'POST', body: new URLSearchParams(felder) });
	beforeEach(() => stationen_setzen(false));
	afterEach(() => stationen_setzen(true));

	/** Fängt redirect() und error() von SvelteKit. */
	async function wurf(f: () => unknown) {
		try {
			await f();
			return null;
		} catch (w) {
			return w as { status: number; location?: string };
		}
	}

	it('gibt es weder Stationsseite noch Befehlskarte, Koppeln, Lebenszeichen oder Verwaltung', async () => {
		const b = await person();
		expect(await wurf(() => station_laden({ locals: { benutzer: b } } as any))).toMatchObject({ status: 303, location: '/vorrat' });
		expect(await wurf(() => stationen_laden({} as any))).toMatchObject({ status: 303, location: '/einstellungen' });
		expect(await wurf(() => koppel_laden({ url: new URL('https://styr.test/station/koppeln'), cookies: kekse(), locals: {} } as any))).toMatchObject({ status: 404 });
		expect(await wurf(() => lebenszeichen({ locals: {} } as any))).toMatchObject({ status: 404 });
		const anlegen: any = await stationen_seite.anlegen({ request: formular({ name: 'Keller', ort: 'hwr' }), locals: { benutzer: b } } as any);
		expect(anlegen.status).toBe(404);
		expect(await db.select().from(station)).toHaveLength(0);
	});

	it('zeigt in den Einstellungen keine Zeile und meldet keine Lebenszeichen', async () => {
		const b = await person();
		const { s } = await (async () => {
			stationen_setzen(true);
			try {
				return await gekoppelt('Keller');
			} finally {
				stationen_setzen(false);
			}
		})();
		const d: any = await einstellungen_laden({ locals: { benutzer: b } } as any);
		expect(d.stationen).toBeNull();
		const r = await sammeln(new Date());
		expect(r.filter((x) => x.name === 'styr_station_sekunden_seit_lebenszeichen')).toHaveLength(0);
		expect(s.name).toBe('Keller');
	});

	it('ein gekoppeltes Gerät kommt nicht mehr an der Anmeldung vorbei', async () => {
		stationen_setzen(true);
		const { schluessel } = await gekoppelt();
		stationen_setzen(false);
		const r = await hook('/vorrat/station', kekse({ [STATION_COOKIE]: schluessel }));
		expect(r.locals.station).toBeUndefined();
		expect(r.ziel).toMatch(/^\/anmelden\?weiter=/);
	});
});
