import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, rezept } from '#lib/server/db/schema';
import { auf_die_liste, bedarf_fuer, fehlendes } from '#lib/server/essensplan';
import { woche_ab } from '#lib/termine';
import { aktion, leeren } from './hilfe';
import { rezepte_anlegen, vorrat_anlegen } from './daten';
import { actions as essen, load as essen_laden } from '../src/routes/essen/+page.server';

const MONTAG = '2026-11-16';
const woche = woche_ab(MONTAG);

async function planen(titel: string, datum: string) {
	const [r] = await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.titel, titel));
	await aktion(essen, 'planen', { datum, rezept_id: r.id });
}

beforeEach(async () => {
	await leeren();
	await vorrat_anlegen();
	await rezepte_anlegen();
});

describe('Essensplan gegen Vorrat', () => {
	it('summiert gleiche Zutaten über die Woche und stuft sie gegen den Vorrat ein', async () => {
		await planen('Pfannkuchen', woche[0]);
		await planen('Rührei', woche[1]);
		await planen('Spaghetti Bolognese', woche[2]);

		const bedarf = await bedarf_fuer(woche);
		const stand = (name: string) => bedarf.filter((b) => b.name === name);

		// Eier: 3 + 4 = 7, im Vorrat sind 10.
		expect(stand('Eier')).toMatchObject([{ menge: 7, vorhanden: 10, zustand: 'da' }]);
		expect(stand('Eier')[0].rezepte.sort()).toEqual(['Pfannkuchen', 'Rührei']);
		// Butter: 20 g + 10 g gegen 250 g.
		expect(stand('Butter')).toMatchObject([{ menge: 30, einheit: 'g', zustand: 'da' }]);
		// Milch: Rezept in ml, Vorrat in l → Styr rechnet nicht um.
		expect(stand('Milch').every((b) => b.zustand === 'unklar')).toBe(true);
		// Hackfleisch: genau so viel da wie gebraucht.
		expect(stand('Hackfleisch')[0].zustand).toBe('da');
		// Zucker "1 EL" gegen 1 kg → andere Einheit.
		expect(stand('Zucker')[0].zustand).toBe('unklar');
	});

	it('meldet fehlende und knappe Zutaten – und nur die gehen auf die Liste', async () => {
		await planen('Kartoffelauflauf', woche[3]); // Sahne fehlt, Käse 200 g da
		await planen('Linsensuppe', woche[4]); // Linsen, Karotten, Brühe fehlen

		const bedarf = await bedarf_fuer(woche);
		const fehlt = fehlendes(bedarf).map((b) => b.name).sort();
		// Zwiebeln: Auflauf 2 + Suppe 2 = 4, im Vorrat sind 3 → knapp.
		expect(fehlt).toEqual(['Gemüsebrühe', 'Karotten', 'Linsen', 'Sahne', 'Zwiebeln'].sort());

		const n = await auf_die_liste(bedarf);
		expect(n).toBe(5);

		const posten = await db
			.select({ name: lebensmittel.name, menge: einkaufsposten.menge, einheit: einkaufsposten.einheit })
			.from(einkaufsposten)
			.innerJoin(lebensmittel, eq(lebensmittel.id, einkaufsposten.lebensmittelId));
		expect(posten.find((p) => p.name === 'Linsen')).toMatchObject({ menge: 300, einheit: 'g' });
		// Bei "knapp" steht nur die Lücke auf der Liste, nicht die ganze Menge.
		expect(posten.find((p) => p.name === 'Zwiebeln')).toMatchObject({ menge: 1 });
	});

	it('trägt nichts doppelt ein, wenn man den Knopf zweimal drückt', async () => {
		await planen('Linsensuppe', woche[0]);
		const bedarf = await bedarf_fuer(woche);
		await auf_die_liste(bedarf);
		const nochmal = await auf_die_liste(await bedarf_fuer(woche));
		expect(nochmal).toBe(0);
		expect(await db.select().from(einkaufsposten)).toHaveLength(3);
	});

	it('trägt bei knappem Vorrat nur die Lücke ein', async () => {
		// 500 g Spaghetti da; zwei Gerichte brauchen zusammen 800 g.
		await planen('Spaghetti Bolognese', woche[0]);
		await planen('Spaghetti Bolognese', woche[2]);
		const bedarf = await bedarf_fuer(woche);
		const spaghetti = bedarf.find((b) => b.name === 'Spaghetti')!;
		expect(spaghetti).toMatchObject({ menge: 800, vorhanden: 500, zustand: 'knapp' });

		await auf_die_liste(bedarf);
		const [posten] = await db
			.select({ menge: einkaufsposten.menge })
			.from(einkaufsposten)
			.innerJoin(lebensmittel, eq(lebensmittel.id, einkaufsposten.lebensmittelId))
			.where(eq(lebensmittel.name, 'Spaghetti'));
		expect(posten.menge).toBe(300);
	});

	it('bucht nichts vom Vorrat ab', async () => {
		await planen('Pfannkuchen', woche[0]);
		await auf_die_liste(await bedarf_fuer(woche));
		const mehl = (await bedarf_fuer(woche)).find((b) => b.name === 'Mehl')!;
		expect(mehl.vorhanden).toBe(500);
	});

	it('ignoriert Einträge außerhalb der Woche und löscht mit dem Rezept den Plan', async () => {
		await planen('Rührei', '2026-12-24');
		expect(await bedarf_fuer(woche)).toEqual([]);

		await planen('Rührei', woche[0]);
		await db.delete(rezept).where(eq(rezept.titel, 'Rührei'));
		expect(await bedarf_fuer(woche)).toEqual([]);
	});
});

describe('Essen ab heute (2026-12-13)', () => {
	// Sonntag: gestern und vorgestern liegen in derselben Kalenderwoche.
	const HEUTE = '2026-12-13';
	const GESTERN = '2026-12-12';

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date(2026, 11, 13, 12, 0));
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	type Daten = {
		tage: string[];
		vorbei: boolean;
		fehlt: number;
		eintraege: { datum: string; titel: string | null; freitext: string | null }[];
		bedarf: Awaited<ReturnType<typeof bedarf_fuer>>;
	};
	const laden = async (frage = '') =>
		(await essen_laden({ url: new URL(`http://styr.test/essen${frage}`) } as any)) as Daten;
	const liste = async () =>
		(
			await db
				.select({ name: lebensmittel.name, menge: einkaufsposten.menge })
				.from(einkaufsposten)
				.innerJoin(lebensmittel, eq(lebensmittel.id, einkaufsposten.lebensmittelId))
		).sort((a, b) => a.name.localeCompare(b.name, 'de'));

	it('zeigt ohne Angabe heute und die nächsten sechs Tage', async () => {
		const { tage } = await laden();
		expect(tage[0]).toBe(HEUTE);
		expect(tage[6]).toBe('2026-12-19');
	});

	it('rechnet in der Anzeige keine vergangenen Tage mit', async () => {
		await planen('Linsensuppe', GESTERN);
		await planen('Rührei', HEUTE);

		const heute = await laden();
		expect(heute.bedarf.map((b) => b.name)).toContain('Eier');
		expect(heute.bedarf.map((b) => b.name)).not.toContain('Linsen');
		expect(heute.eintraege.map((e) => e.titel)).toEqual(['Rührei']);
	});

	it('zeigt einen verlinkten vergangenen Tag samt Essen, aber ohne Bedarf', async () => {
		await planen('Linsensuppe', GESTERN);
		await aktion(essen, 'planen', { datum: '2026-11-03', freitext: 'Reste' });

		const gestern = await laden(`?woche=${GESTERN}`);
		expect(gestern.tage).toContain(GESTERN);
		expect(gestern.eintraege.map((e) => e.titel)).toEqual(['Linsensuppe']);
		expect(gestern).toMatchObject({ vorbei: true, bedarf: [], fehlt: 0 });

		const lange_her = await laden('?woche=2026-11-03');
		expect(lange_her.tage).toContain('2026-11-03');
		expect(lange_her.eintraege.map((e) => e.freitext)).toEqual(['Reste']);
	});

	it('zeigt einen verlinkten kommenden Tag mit seinem Bedarf', async () => {
		await planen('Linsensuppe', '2026-12-24');
		const daten = await laden('?woche=2026-12-24');
		expect(daten.tage).toContain('2026-12-24');
		expect(daten.vorbei).toBe(false);
		expect(daten.fehlt).toBe(3);
	});

	it('schreibt mit dem Knopf nichts für vergangene Tage auf die Liste', async () => {
		await planen('Linsensuppe', GESTERN);
		expect(await aktion(essen, 'auf_die_liste', { ab: '2026-12-06' })).toMatchObject({ eingetragen: 0 });
		expect(await aktion(essen, 'auf_die_liste', {})).toMatchObject({ eingetragen: 0 });
		expect(await liste()).toEqual([]);
	});

	it('zählt am Knopf nur die Menge ab heute', async () => {
		// Gestern und heute je 400 g Spaghetti, 500 g sind da: Für heute reicht es.
		await planen('Spaghetti Bolognese', GESTERN);
		await planen('Spaghetti Bolognese', HEUTE);
		await aktion(essen, 'auf_die_liste', { ab: HEUTE });
		expect((await liste()).map((p) => p.name)).not.toContain('Spaghetti');
	});

	it('rechnet nach Mitternacht die Tage, die auf der Seite standen, ohne gestern', async () => {
		await planen('Linsensuppe', GESTERN);
		await planen('Kartoffelauflauf', '2026-12-18');
		// Die Seite wurde am 12. geladen, gedrückt wird am 13.
		await aktion(essen, 'auf_die_liste', { ab: GESTERN });
		const namen = (await liste()).map((p) => p.name);
		expect(namen).toContain('Sahne');
		expect(namen).not.toContain('Linsen');
	});

	it('trägt genau so viel ein, wie der Knopf verspricht', async () => {
		await planen('Linsensuppe', HEUTE);
		await planen('Kartoffelauflauf', '2026-12-16');
		const { fehlt, tage } = await laden();
		expect(await aktion(essen, 'auf_die_liste', { ab: tage[0] })).toMatchObject({ eingetragen: fehlt });
		expect((await laden()).fehlt).toBe(0);
	});
});
