/** Mitkochen (lib/server/kochen.ts, 2026-12-14). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db';
import { benutzer, rezept, rezeptSchritt } from '#lib/server/db/schema';
import type { Mitteilung } from '#lib/server/push';
import { alles_vergessen, nachricht, timer_melden, wird_gekocht } from '#lib/server/kochen';
import { zuhoeren } from '#lib/server/live';
import { leeren } from './hilfe';
import { POST } from '../src/routes/rezepte/[id]/kochen/+server';

const R = '11111111-1111-4111-8111-111111111111';
const MIN = 60_000;
const leer = { seite: 0, haken: [], timer: [] };
/** Zwei Schritte des Rezepts. */
const S1 = '22222222-2222-4222-8222-222222222221';
const S2 = '22222222-2222-4222-8222-222222222222';
const uhr10 = { id: `${S2}-0`, schritt: S2, sekunden: 600, laeuft: true, rest_ms: 600_000 };

async function lasagne(erster: string, zweiter: string) {
	await db.insert(rezept).values({ id: R, titel: 'Lasagne' });
	await db.insert(rezeptSchritt).values([
		{ id: S1, rezeptId: R, position: 0, text: erster },
		{ id: S2, rezeptId: R, position: 1, text: zweiter }
	]);
}

const BEN = { id: 'j', name: 'Ben', farbe: '#d13438', bildUrl: null };
const ANNA = { id: 'c', name: 'Anna', farbe: '#2f9e44', bildUrl: null };

const los = (geraet: string, wer: typeof BEN | typeof ANNA, mehr: object = {}, jetzt = 0) =>
	nachricht(R, wer, { art: 'abgleichen', geraet, sitzung: null, version: null, ...leer, ...mehr }, jetzt)!.stand!;

let gehoert: string[] = [];
let abmelden = () => {};
beforeEach(async () => {
	alles_vergessen();
	await leeren();
	gehoert = [];
	abmelden = zuhoeren((b) => gehoert.push(b));
});
afterEach(() => abmelden());

describe('Mitkochen', () => {
	it('das zweite Gerät übernimmt den Stand des ersten', () => {
		const a = los('a', BEN, { seite: 3, haken: ['x'] });
		const b = los('b', ANNA, { seite: 1 });
		expect(b).toMatchObject({ sitzung: a.sitzung, seite: 3, haken: ['x'], geraete: 2 });
	});

	it('zwei Handlungen zugleich gelten beide', () => {
		const { sitzung } = los('a', BEN);
		los('b', ANNA);
		nachricht(R, BEN, { art: 'seite', geraet: 'a', sitzung, seite: 2 }, 0);
		const s = nachricht(R, ANNA, { art: 'timer', geraet: 'b', sitzung, timer: uhr10 }, 0)!.stand!;
		expect(s.seite).toBe(2);
		expect(s.timer).toHaveLength(1);
	});

	it('der Timer läuft auf dem Server weiter', () => {
		const { sitzung } = los('a', BEN);
		nachricht(R, BEN, { art: 'timer', geraet: 'a', sitzung, timer: uhr10 }, 0);
		expect(los('b', ANNA, {}, 4 * MIN).timer[0]).toMatchObject({ laeuft: true, rest_ms: 6 * MIN });
		expect(los('c', ANNA, {}, 11 * MIN).timer[0].rest_ms).toBe(0);
	});

	it('nach einer Lücke gilt der eigene Stand nur, wenn sonst niemand etwas geändert hat', () => {
		const a = los('a', BEN);
		const zurueck = (version: number, seite: number) =>
			los('a', BEN, { sitzung: a.sitzung, version, geaendert: true, seite });
		expect(zurueck(a.version, 4).seite).toBe(4);
		nachricht(R, ANNA, { art: 'seite', geraet: 'b', sitzung: a.sitzung, seite: 6 }, 0);
		expect(zurueck(a.version + 1, 5).seite).toBe(6);
	});

	it('ein Abgleich ohne eigene Änderung ändert und meldet nichts', () => {
		const a = los('a', BEN, { seite: 2 });
		gehoert = [];
		expect(los('a', BEN, { sitzung: a.sitzung, version: a.version, seite: 0 })).toEqual(a);
		expect(gehoert).toEqual([]);
	});

	it('wer geht, lässt die anderen weiterkochen; der Letzte räumt ab', async () => {
		await lasagne('Schichten.', 'Backen.');
		const { sitzung } = los('a', BEN);
		los('b', ANNA);
		nachricht(R, BEN, { art: 'gehen', geraet: 'a', sitzung }, 0);
		expect((await wird_gekocht(0))[0].namen).toEqual(['Anna']);
		nachricht(R, ANNA, { art: 'gehen', geraet: 'b', sitzung }, 0);
		expect(await wird_gekocht(0)).toEqual([]);
	});

	it('mit laufendem Timer bleibt die Kachel, bis er eine Weile um ist', async () => {
		await lasagne('Schichten.', 'Backen.');
		const { sitzung } = los('a', BEN, { seite: 1 });
		nachricht(R, BEN, { art: 'timer', geraet: 'a', sitzung, timer: uhr10 }, 0);
		nachricht(R, BEN, { art: 'gehen', geraet: 'a', sitzung }, 0);
		expect(await wird_gekocht(MIN)).toMatchObject([
			{ titel: 'Lasagne', namen: [], schritt: 2, schritte: 2, text: 'Backen.', timer: [{ rest_ms: 9 * MIN }] }
		]);
		expect(await wird_gekocht(26 * MIN)).toEqual([]);
	});

	it('beendet für alle, auch für den, der gerade kein Netz hatte', () => {
		const { sitzung } = los('a', BEN);
		los('b', ANNA);
		nachricht(R, BEN, { art: 'beenden', geraet: 'a', sitzung }, 0);
		const b = { art: 'abgleichen', geraet: 'b', sitzung, version: 1, geaendert: true, ...leer };
		expect(nachricht(R, ANNA, b, MIN)).toEqual({ stand: null, beendet: 'Ben' });
		// Ein neues Kochen desselben Rezepts ist davon nicht betroffen.
		expect(los('c', ANNA).sitzung).not.toBe(sitzung);
	});

	it('kennt der Server die Sitzung nicht mehr, legt das Gerät sie wieder an', () => {
		const { sitzung } = los('a', BEN);
		alles_vergessen();
		expect(nachricht(R, BEN, { art: 'seite', geraet: 'a', sitzung, seite: 5 }, 0)).toEqual({ stand: null });
		expect(los('a', BEN, { sitzung, seite: 5, geaendert: true }).seite).toBe(5);
	});

	it('einen Schritt übernehmen, auch zu zweit, und wieder abgeben', () => {
		const { sitzung } = los('a', BEN);
		los('b', ANNA);
		const nimm = (wer: typeof BEN, geraet: string, an: boolean) =>
			nachricht(R, wer, { art: 'nehmen', geraet, sitzung, schritt: S2, an }, 0)!.stand!.uebernommen;
		nimm(BEN, 'a', true);
		nimm(BEN, 'a', true);
		expect(nimm(ANNA, 'b', true)).toEqual({ [S2]: [BEN, ANNA] });
		expect(nimm(BEN, 'a', false)).toEqual({ [S2]: [ANNA] });
		expect(nimm(ANNA, 'b', false)).toEqual({});
	});

	it('nach einer Lücke spricht ein Gerät nur für die eigene Person', () => {
		const a = los('a', BEN);
		nachricht(R, ANNA, { art: 'nehmen', geraet: 'b', sitzung: a.sitzung, schritt: S1, an: true }, 0);
		const s = los('a', BEN, {
			sitzung: a.sitzung,
			version: a.version + 1,
			geaendert: true,
			meine: [S2, '../x', 7]
		});
		expect(s.uebernommen).toEqual({ [S1]: [ANNA], [S2]: [BEN] });
	});

	it('die Portionen gelten für alle und ändern sich nur mit einer eigenen Handlung', () => {
		const { sitzung } = los('a', BEN, { portionen: 6 });
		expect(los('b', ANNA, { portionen: 4 }).portionen).toBe(6);
		expect(nachricht(R, ANNA, { art: 'portionen', geraet: 'b', sitzung, portionen: 2 }, 0)!.stand!.portionen).toBe(2);
		alles_vergessen();
		expect(los('a', BEN).portionen).toBeNull();
	});

	it('weist Unsinn ab', () => {
		const { sitzung } = los('a', BEN);
		for (const n of [
			{ art: 'seite', seite: -1 },
			{ art: 'seite', seite: '3' },
			{ art: 'timer', timer: { ...uhr10, sekunden: 0 } },
			{ art: 'timer', timer: null },
			{ art: 'timer', timer: { ...uhr10, schritt: '1-0' } },
			{ art: 'portionen', portionen: 0 },
			{ art: 'nehmen', schritt: '__proto__', an: true },
			{ art: 'quatsch' }
		])
			expect(nachricht(R, BEN, { geraet: 'a', sitzung, ...n }, 0)).toBeNull();
		expect(nachricht(R, BEN, { art: 'abgleichen' }, 0)).toBeNull();
	});
});

describe('Adresse', () => {
	const ruf = (id: string, koerper: unknown, benutzer: object | null = { id: R, anzeigename: 'Ben', farbe: '#d13438' }) =>
		(POST as any)({
			params: { id },
			locals: { benutzer },
			request: new Request('http://styr.test/', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(koerper)
			})
		});

	it('antwortet mit dem Stand, aber nur angemeldet und für echte Rezepte', async () => {
		const koerper = { art: 'abgleichen', geraet: 'a', sitzung: null, ...leer };
		await expect(ruf(R, koerper)).rejects.toMatchObject({ status: 404 });
		await db.insert(rezept).values({ id: R, titel: 'Lasagne' });
		await expect(ruf(R, koerper, null)).rejects.toMatchObject({ status: 401 });
		await expect(ruf(R, { art: 'abgleichen' })).rejects.toMatchObject({ status: 400 });
		expect((await (await ruf(R, koerper)).json()).stand.geraete).toBe(1);
	});
});

describe('Mitteilung bei Timerende', () => {
	let gesendet: { an: string; m: Mitteilung }[] = [];
	const senden = async (an: string, m: Mitteilung) => (gesendet.push({ an, m }), 1);
	beforeEach(() => void (gesendet = []));

	async function kueche() {
		await lasagne('Zwiebeln schneiden.', '10 Minuten anschwitzen.');
		const person = async (name: string, meldenTimer: boolean) => {
			const [b] = await db
				.insert(benutzer)
				.values({ oidcSub: name, benutzername: name, anzeigename: name, meldenTimer })
				.returning();
			return { id: b.id, name, farbe: '#d13438', bildUrl: null };
		};
		const ben = await person('Ben', true);
		const anna = await person('Anna', false);
		const { sitzung } = los('a', ben);
		los('b', anna);
		nachricht(R, anna, { art: 'timer', geraet: 'b', sitzung, timer: uhr10 }, 0);
		return { ben, anna, sitzung };
	}

	it('meldet einmal, erst zum Ende, und nur wer es eingeschaltet hat', async () => {
		const { ben } = await kueche();
		await timer_melden(9 * MIN, senden);
		expect(gesendet).toEqual([]);
		await timer_melden(10 * MIN, senden);
		await timer_melden(10 * MIN + 1, senden);
		expect(gesendet).toHaveLength(1);
		expect(gesendet[0]).toMatchObject({
			an: ben.id,
			m: { titel: 'Zeit ist um: Lasagne', text: 'Schritt 2: 10 Minuten anschwitzen.', pfad: `/rezepte/${R}?kochen=1` }
		});
	});

	it('auch, wenn das eigene Gerät die App inzwischen geschlossen hat', async () => {
		const { ben, sitzung } = await kueche();
		nachricht(R, ben, { art: 'gehen', geraet: 'a', sitzung }, MIN);
		await timer_melden(10 * MIN, senden);
		expect(gesendet.map((g) => g.an)).toEqual([ben.id]);
	});

	it('nicht bei Pause, nach dem Wegtippen und nach dem Beenden', async () => {
		const { anna, sitzung } = await kueche();
		nachricht(R, anna, { art: 'timer', geraet: 'b', sitzung, timer: { ...uhr10, laeuft: false } }, MIN);
		await timer_melden(20 * MIN, senden);
		nachricht(R, anna, { art: 'timer', geraet: 'b', sitzung, timer: uhr10 }, 20 * MIN);
		nachricht(R, anna, { art: 'timer_weg', geraet: 'b', sitzung, id: uhr10.id }, 21 * MIN);
		await timer_melden(40 * MIN, senden);
		nachricht(R, anna, { art: 'timer', geraet: 'b', sitzung, timer: uhr10 }, 40 * MIN);
		nachricht(R, anna, { art: 'beenden', geraet: 'b', sitzung }, 41 * MIN);
		await timer_melden(60 * MIN, senden);
		expect(gesendet).toEqual([]);
	});

	it('kein zweites Klingeln, wenn ein Gerät mit nachhängender Uhr zurückkommt, wohl aber nach einem Neustart des Timers', async () => {
		const { ben, sitzung } = await kueche();
		await timer_melden(10 * MIN, senden);
		const version = los('a', ben, {}, 10 * MIN).version;
		los('a', ben, { sitzung, version, geaendert: true, timer: [{ ...uhr10, rest_ms: 900 }] }, 10 * MIN);
		await timer_melden(11 * MIN, senden);
		expect(gesendet).toHaveLength(1);
		nachricht(R, ben, { art: 'timer', geraet: 'a', sitzung, timer: uhr10 }, 12 * MIN);
		await timer_melden(22 * MIN, senden);
		expect(gesendet).toHaveLength(2);
	});
});
