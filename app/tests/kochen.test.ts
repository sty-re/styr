/** Mitkochen (lib/server/kochen.ts, 2026-12-14). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, kochsitzung, rezept, rezeptSchritt } from '#lib/server/db/schema';
import type { Mitteilung } from '#lib/server/push';
import { NOCHMAL, alles_vergessen, kochen_laden, kochen_sichern, laufende_sitzung, nachricht, neueste_sitzung, timer_melden, wird_gekocht } from '#lib/server/kochen';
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
afterEach(() => {
	abmelden();
	vi.restoreAllMocks();
});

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

	it('ein Timer darf so lang sein wie ein Schritt im Rezept', () => {
		const uhren = vi.spyOn(globalThis, 'setTimeout');
		const { sitzung } = los('a', BEN);
		const lang = { ...uhr10, sekunden: 30 * 86_400, rest_ms: 30 * 86_400_000 };
		expect(nachricht(R, BEN, { art: 'timer', geraet: 'a', sitzung, timer: lang }, 0)!.stand!.timer).toHaveLength(1);
		// Über gut 24 Tage wartet `setTimeout` nicht, es feuerte sofort und immer wieder.
		expect(Math.max(...uhren.mock.calls.map((c) => c[1] ?? 0))).toBeLessThan(2 ** 31);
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

describe('Das Rezept ändert sich währenddessen', () => {
	const ruf = async (geraet: string, n: object) =>
		(
			await (
				await (POST as any)({
					params: { id: R },
					locals: { benutzer: { id: R, anzeigename: 'Ben', farbe: '#d13438' } },
					request: new Request('http://styr.test/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ geraet, sitzung: null, ...leer, ...n }) })
				})
			).json()
		).stand;
	const NEU = '22222222-2222-4222-8222-222222222220';
	const vorn_dazu = async () => {
		await db.update(rezeptSchritt).set({ position: 5 }).where(eq(rezeptSchritt.id, S2));
		await db.update(rezeptSchritt).set({ position: 4 }).where(eq(rezeptSchritt.id, S1));
		await db.insert(rezeptSchritt).values({ id: NEU, rezeptId: R, position: 0, text: 'Hände waschen.' });
		await db.update(rezept).set({ version: 7 }).where(eq(rezept.id, R));
	};

	it('alle bleiben bei ihrem Schritt, auch wenn er jetzt woanders steht', async () => {
		await lasagne('Schichten.', 'Backen.');
		const vorher = await ruf('a', { art: 'abgleichen', seite: 1 });
		expect(vorher).toMatchObject({ seite: 1, schritt: S2 });
		await vorn_dazu();

		// Wer dazukommt, sieht das neue Rezept und denselben Schritt.
		const b = await ruf('b', { art: 'abgleichen' });
		expect(b).toMatchObject({ sitzung: vorher.sitzung, seite: 2, schritt: S2 });
		expect(b.fassung).not.toBe(vorher.fassung);
		expect(b.version).toBeGreaterThan(vorher.version);

		// Das erste Gerät hat noch das alte Rezept vor sich und meint mit Seite 0 den Schritt, der jetzt auf 1 steht.
		expect(await ruf('a', { art: 'seite', sitzung: vorher.sitzung, seite: 0, schritt: S1 })).toMatchObject({ seite: 1, schritt: S1 });
	});

	it('gibt es den Schritt nicht mehr, bleibt es bei der Stelle, höchstens beim letzten', async () => {
		await lasagne('Schichten.', 'Backen.');
		const { sitzung } = await ruf('a', { art: 'abgleichen', seite: 1 });
		await db.delete(rezeptSchritt).where(eq(rezeptSchritt.id, S2));
		await db.update(rezept).set({ version: 7 }).where(eq(rezept.id, R));
		expect(await ruf('a', { art: 'abgleichen', sitzung })).toMatchObject({ seite: 0, schritt: S1 });
	});

	it('auch ein Rezept im Rezept zählt zur Fassung', async () => {
		await lasagne('Schichten.', 'Backen.');
		const [bechamel] = await db.insert(rezept).values({ titel: 'Béchamel' }).returning();
		await db.update(rezeptSchritt).set({ unterrezeptId: bechamel.id }).where(eq(rezeptSchritt.id, S1));
		const vorher = (await ruf('a', { art: 'abgleichen' })).fassung;
		expect((await ruf('a', { art: 'abgleichen' })).fassung).toBe(vorher);
		await db.update(rezept).set({ version: 9 }).where(eq(rezept.id, bechamel.id));
		expect((await ruf('a', { art: 'abgleichen' })).fassung).not.toBe(vorher);
	});
});

describe('Über einen Neustart hinweg', () => {
	const neustart = async (jetzt: number) => {
		await kochen_sichern();
		alles_vergessen();
		await kochen_laden(jetzt);
	};
	const zeilen = () => db.select().from(kochsitzung);

	it('Seite, Haken, Timer, Portionen und Übernommenes sind danach noch da', async () => {
		await lasagne('Schichten.', 'Backen.');
		const { sitzung } = los('a', BEN, { portionen: 8, seite: 1, haken: ['mehl'] });
		nachricht(R, BEN, { art: 'timer', geraet: 'a', sitzung, timer: uhr10 }, 0);
		const vorher = nachricht(R, BEN, { art: 'nehmen', geraet: 'a', sitzung, schritt: S2, an: true }, 0)!.stand;
		await neustart(MIN);
		expect(laufende_sitzung(R, 0)).toEqual(vorher);
		expect(nachricht(R, BEN, { art: 'beenden', geraet: 'a', sitzung }, MIN)).toEqual({ stand: null });
	});

	it('ein Timer, der währenddessen ablief, meldet sich noch, nach zehn Minuten nicht mehr', async () => {
		await lasagne('Schichten.', 'Backen.');
		const [ben] = await db.insert(benutzer).values({ oidcSub: 'j', benutzername: 'ben', anzeigename: 'Ben', meldenTimer: true }).returning();
		const wer = { ...BEN, id: ben.id };
		const an: string[] = [];
		const senden = async (id: string) => (an.push(id), 1);
		const stellen = () => nachricht(R, wer, { art: 'timer', geraet: 'a', sitzung: los('a', wer).sitzung, timer: uhr10 }, 0);
		stellen();
		await neustart(19 * MIN);
		await timer_melden(19 * MIN, senden);
		expect(an).toEqual([ben.id]);
		// Und nach noch einem Neustart nicht ein zweites Mal.
		await neustart(19 * MIN);
		await timer_melden(19 * MIN, senden);
		expect(an).toHaveLength(1);
		stellen();
		await neustart(21 * MIN);
		await timer_melden(21 * MIN, senden);
		expect(an).toHaveLength(1);
	});

	it('nach dem Ende ist die Zeile weg, und mit dem Rezept geht sie auch', async () => {
		await lasagne('Schichten.', 'Backen.');
		const { sitzung } = los('a', BEN);
		await kochen_sichern();
		expect(await zeilen()).toHaveLength(1);
		nachricht(R, BEN, { art: 'beenden', geraet: 'a', sitzung }, 0);
		await kochen_sichern();
		expect(await zeilen()).toEqual([]);
		los('a', BEN);
		await kochen_sichern();
		await db.delete(rezept).where(eq(rezept.id, R));
		expect(await zeilen()).toEqual([]);
		// Die Sitzung kocht im Speicher weiter. Schreiben lässt sie sich nicht mehr, und das stört niemanden.
		los('b', ANNA);
		await expect(kochen_sichern()).resolves.toBeUndefined();
	});

	it('Unbrauchbares und lange Vergessenes hält den Start nicht auf', async () => {
		await lasagne('Schichten.', 'Backen.');
		vi.spyOn(console, 'error').mockImplementation(() => {});
		for (const stand of [null, 'quatsch', { id: 7 }, { id: 'x', timer: [null, { id: 'a' }], geraete: 'viele', uebernommen: [['__proto__', []]], zuletzt: 0 }]) {
			await db.delete(kochsitzung);
			await db.insert(kochsitzung).values({ rezeptId: R, stand: stand ?? {} });
			await kochen_laden(24 * 60 * MIN);
			expect(laufende_sitzung(R, 24 * 60 * MIN)).toBeNull();
			await kochen_sichern();
			expect(await zeilen()).toEqual([]);
			alles_vergessen();
		}
	});
});

describe('Wer noch dabei ist', () => {
	it('geht die einzige wache Person, bleibt der Stand für das Handy, das gesperrt daneben liegt', () => {
		const { sitzung } = los('ben', BEN);
		los('anna', ANNA);
		nachricht(R, ANNA, { art: 'seite', geraet: 'anna', sitzung, seite: 5 }, 5 * MIN);
		nachricht(R, ANNA, { art: 'gehen', geraet: 'anna', sitzung }, 6 * MIN);
		expect(laufende_sitzung(R, 6 * MIN)).toMatchObject({ sitzung, seite: 5 });
		nachricht(R, BEN, { art: 'gehen', geraet: 'ben', sitzung }, 7 * MIN);
		expect(laufende_sitzung(R, 7 * MIN)).toBeNull();
	});

	it('läuft nach „Fertig“ nur noch die Uhr, zeigt die Waage das Rezept nicht wieder', () => {
		const { sitzung } = los('ben', BEN);
		nachricht(R, BEN, { art: 'timer', geraet: 'ben', sitzung, timer: uhr10 }, 0);
		expect(neueste_sitzung(0)?.rezeptId).toBe(R);
		nachricht(R, BEN, { art: 'beenden', geraet: 'ben', sitzung }, MIN);
		expect([neueste_sitzung(MIN), laufende_sitzung(R, MIN)?.timer.length]).toEqual([null, 1]);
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

	it('nicht bei Pause und nach dem Wegtippen', async () => {
		const { anna, sitzung } = await kueche();
		nachricht(R, anna, { art: 'timer', geraet: 'b', sitzung, timer: { ...uhr10, laeuft: false } }, MIN);
		await timer_melden(20 * MIN, senden);
		nachricht(R, anna, { art: 'timer', geraet: 'b', sitzung, timer: uhr10 }, 20 * MIN);
		nachricht(R, anna, { art: 'timer_weg', geraet: 'b', sitzung, id: uhr10.id }, 21 * MIN);
		await timer_melden(40 * MIN, senden);
		expect(gesendet).toEqual([]);
	});

	it('auch nach „Fertig für alle“: Der Ofen weiß davon nichts', async () => {
		const { ben, anna, sitzung } = await kueche();
		nachricht(R, anna, { art: 'haken', geraet: 'b', sitzung, id: 'mehl', an: true }, 0);
		nachricht(R, anna, { art: 'seite', geraet: 'b', sitzung, seite: 1 }, 0);
		nachricht(R, anna, { art: 'beenden', geraet: 'b', sitzung }, MIN);

		// Unter Heute läuft die Uhr weiter, mit dem Schritt, zu dem sie gehört.
		expect(await wird_gekocht(MIN)).toMatchObject([{ namen: [], schritt: 2, text: '10 Minuten anschwitzen.', timer: [{ rest_ms: 9 * MIN }] }]);
		await timer_melden(10 * MIN, senden);
		expect(gesendet.map((g) => g.an)).toEqual([ben.id]);

		// Das alte Kochen ist trotzdem vorbei. Wer wieder hineinsieht, fängt vorn an.
		expect(nachricht(R, ben, { art: 'abgleichen', geraet: 'a', sitzung, ...leer }, 11 * MIN)).toEqual({ stand: null, beendet: 'Anna' });
		const neu = los('c', ben, { seite: 1 }, 11 * MIN);
		expect(neu.sitzung).not.toBe(sitzung);
		expect(neu).toMatchObject({ seite: 0, haken: [], timer: [{ id: uhr10.id }], geraete: 1 });
	});

	it('ohne laufenden Timer ist nach „Fertig für alle“ nichts mehr da', async () => {
		const { anna, sitzung } = await kueche();
		nachricht(R, anna, { art: 'timer', geraet: 'b', sitzung, timer: { ...uhr10, laeuft: false } }, MIN);
		nachricht(R, anna, { art: 'beenden', geraet: 'b', sitzung }, 2 * MIN);
		expect(await wird_gekocht(2 * MIN)).toEqual([]);
	});

	it('auch ohne das Rezept: Die Zeit ist trotzdem um', async () => {
		const { ben } = await kueche();
		await db.delete(rezept).where(eq(rezept.id, R));
		await timer_melden(10 * MIN, senden);
		expect(gesendet).toEqual([{ an: ben.id, m: { titel: 'Zeit ist um', text: undefined, pfad: '/heute', marke: `styr-timer-${R}-${uhr10.id}` } }]);
	});

	it('scheitert einer, klingeln die anderen trotzdem, und keiner wartet auf den anderen', async () => {
		const { ben, sitzung } = await kueche();
		nachricht(R, ben, { art: 'timer', geraet: 'a', sitzung, timer: { ...uhr10, id: 'zweiter' } }, 0);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const marken: string[] = [];
		let los_jetzt = () => {};
		const beide = new Promise<void>((r) => (los_jetzt = r));
		await timer_melden(10 * MIN, async (_, m) => {
			marken.push(m.marke!);
			if (marken.length === 2) los_jetzt();
			await beide;
			if (m.marke!.endsWith(uhr10.id)) throw new Error('Apple antwortet nicht');
			return null;
		});
		expect(marken).toHaveLength(2);
	});

	describe('Kommt sie nicht an', () => {
		const sonst = NOCHMAL.melden;
		beforeEach(() => {
			NOCHMAL.melden = [5, 5, 5];
			vi.spyOn(console, 'error').mockImplementation(() => {});
		});
		afterEach(() => void (NOCHMAL.melden = sonst));
		const weile = () => new Promise((r) => setTimeout(r, 80));

		it('klingelt es noch einmal, aber nur bei wem sie fehlt', async () => {
			const { ben, anna } = await kueche();
			await db.update(benutzer).set({ meldenTimer: true });
			const an: string[] = [];
			// Ben hat ein Gerät, das zweimal nichts annimmt, Anna gar keins.
			await timer_melden(10 * MIN, async (id) => (an.push(id), id === anna.id ? null : an.filter((x) => x === ben.id).length < 3 ? 0 : 1));
			await vi.waitFor(() => expect(an.filter((x) => x === ben.id)).toHaveLength(3));
			await weile();
			expect(an.filter((x) => x === ben.id)).toHaveLength(3);
			expect(an.filter((x) => x === anna.id)).toHaveLength(1);
			await timer_melden(10 * MIN, senden);
			expect(gesendet).toEqual([]);
		});

		it('gibt Styr irgendwann auf, und wer sie wegtippt, bekommt keine mehr', async () => {
			const { anna, sitzung } = await kueche();
			let n = 0;
			await timer_melden(10 * MIN, async () => (n++, 0));
			await vi.waitFor(() => expect(n).toBe(4));
			await weile();
			expect(n).toBe(4);
			nachricht(R, anna, { art: 'timer', geraet: 'b', sitzung, timer: uhr10 }, 20 * MIN);
			const weg = timer_melden(30 * MIN, async () => (n++, Promise.reject(new Error('Leitung weg'))));
			await weg;
			nachricht(R, anna, { art: 'timer_weg', geraet: 'b', sitzung, id: uhr10.id }, 30 * MIN);
			await weile();
			expect(n).toBe(5);
		});

		it('und jemand stellt ihn neu, klingelt es für den neuen einmal, auch wenn der schon wieder um ist', async () => {
			const { anna, sitzung } = await kueche();
			let n = 0;
			await timer_melden(10 * MIN, async () => (n++, 0));
			nachricht(R, anna, { art: 'timer', geraet: 'b', sitzung, timer: uhr10 }, 10 * MIN);
			await timer_melden(20 * MIN, senden);
			await weile();
			expect([n, gesendet.length]).toEqual([1, 1]);
		});

		it('und Styr startet genau dann neu, klingelt sie danach', async () => {
			const { ben } = await kueche();
			NOCHMAL.melden = [60_000];
			await timer_melden(10 * MIN, async () => 0);
			await kochen_sichern();
			const [vorher] = await db.select().from(kochsitzung);
			expect(vorher.stand).toMatchObject({ timer: [{ gemeldet: false }] });
			alles_vergessen();
			await kochen_laden(11 * MIN);
			await timer_melden(11 * MIN, senden);
			expect(gesendet.map((g) => g.an)).toEqual([ben.id]);
			// Jetzt ist sie angekommen, und das steht auch da.
			await kochen_sichern();
			const [danach] = await db.select().from(kochsitzung);
			expect(danach.stand).toMatchObject({ timer: [{ gemeldet: true }] });
		});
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
