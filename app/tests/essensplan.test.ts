import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, essensplan, lebensmittel, rezept, vorrat } from '#lib/server/db/schema';
import { auf_die_liste, bedarf_fuer, fehlendes } from '#lib/server/essensplan';
import { woche_ab } from '#lib/termine';
import { aktion, leeren } from './hilfe';
import { neue_zutat } from '#lib/rezept_dokument';
import { rezept_anlegen } from '#lib/server/rezept_dokument';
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

	it('trägt nichts doppelt ein, wenn zwei zugleich tippen', async () => {
		await planen('Linsensuppe', woche[0]);
		const bedarf = await bedarf_fuer(woche);
		const n = await Promise.all([auf_die_liste(bedarf), auf_die_liste(bedarf)]);
		expect(n.sort()).toEqual([0, 3]);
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

describe('Steht schon etwas auf der Liste, aber zu wenig', () => {
	const milch = async (titel: string, menge: number, datum: string) => {
		const id = await rezept_anlegen({ titel, portionen: 1, schritte: [], zutaten: [neue_zutat({ name: 'Buttermilch', menge, einheit: 'l' })] }, { wer: null });
		await aktion(essen, 'planen', { datum, rezept_id: id });
	};
	const posten = () =>
		db
			.select({ menge: einkaufsposten.menge, einheit: einkaufsposten.einheit })
			.from(einkaufsposten)
			.innerJoin(lebensmittel, eq(lebensmittel.id, einkaufsposten.lebensmittelId))
			.where(eq(lebensmittel.name, 'Buttermilch'));

	it('wächst der Posten auf die nötige Menge, ohne zweiten', async () => {
		await milch('Lasagne', 0.75, woche[0]);
		await auf_die_liste(await bedarf_fuer(woche));
		expect(fehlendes(await bedarf_fuer(woche))).toEqual([]);
		await milch('Pudding', 0.5, woche[2]);
		const bedarf = await bedarf_fuer(woche);
		expect(fehlendes(bedarf)).toMatchObject([{ name: 'Buttermilch', menge: 1.25, stehtAufDerListe: true, aufDerListe: 0.75 }]);
		expect(await auf_die_liste(bedarf)).toBe(1);
		expect(await posten()).toEqual([{ menge: 1.25, einheit: 'l' }]);
		expect(await auf_die_liste(await bedarf_fuer(woche))).toBe(0);
	});

	it('ohne Menge oder in einer anderen Einheit bleibt es dabei: steht drauf', async () => {
		await milch('Lasagne', 0.75, woche[0]);
		await auf_die_liste(await bedarf_fuer(woche));
		for (const wie of [{ menge: null, einheit: null }, { menge: 1, einheit: 'Packung' }]) {
			await db.update(einkaufsposten).set(wie);
			const bedarf = await bedarf_fuer(woche);
			expect(bedarf).toMatchObject([{ stehtAufDerListe: true, aufDerListe: null }]);
			expect(await auf_die_liste(bedarf)).toBe(0);
			expect(await posten()).toEqual([wie]);
		}
	});

	it('drei Milliliter zu wenig sind kein Einkauf', async () => {
		await milch('Lasagne', 0.75, woche[0]);
		const [l] = await db.select().from(lebensmittel).where(eq(lebensmittel.name, 'Buttermilch'));
		await db.insert(vorrat).values({ lebensmittelId: l.id, menge: 0.747, einheit: 'l' });
		expect(await bedarf_fuer(woche)).toMatchObject([{ zustand: 'da' }]);
		await db.update(vorrat).set({ menge: 0.7 }).where(eq(vorrat.lebensmittelId, l.id));
		await auf_die_liste(await bedarf_fuer(woche));
		expect(await posten()).toEqual([{ menge: 0.05, einheit: 'l' }]);
	});
});

describe('Einträge im Plan', () => {
	const eintraege = async () => (await db.select().from(essensplan)).map((e) => ({ id: e.id, datum: e.datum, freitext: e.freitext, portionen: e.portionen }));

	it('herausgenommen und zurückgeholt steht es wieder da, wie es war', async () => {
		await planen('Rührei', '2026-12-31');
		await db.update(essensplan).set({ portionen: 8 });
		const vorher = await eintraege();
		const r = (await aktion(essen, 'entfernen', { id: vorher[0].id })) as { geloescht: unknown[] };
		expect(await eintraege()).toEqual([]);
		// Ein zweiter Tipp auf dasselbe nimmt nichts weiter weg.
		expect(await aktion(essen, 'entfernen', { id: vorher[0].id })).toMatchObject({ erfolg: true, geloescht: [] });
		expect(await aktion(essen, 'wiederherstellen', { zeilen: JSON.stringify(r.geloescht) })).toEqual({ erfolg: true });
		expect(await eintraege()).toEqual(vorher);
		// Das Rezept ist inzwischen weg: ein Satz, kein Absturz.
		await aktion(essen, 'entfernen', { id: vorher[0].id });
		await db.delete(rezept).where(eq(rezept.titel, 'Rührei'));
		expect(await aktion(essen, 'wiederherstellen', { zeilen: JSON.stringify(r.geloescht) })).toMatchObject({ status: 400 });
		expect(await aktion(essen, 'wiederherstellen', { zeilen: 'quatsch' })).toMatchObject({ status: 400 });
	});

	it('„Einen Tag später“ gilt zweimal, wenn zwei zugleich tippen, auch über Silvester', async () => {
		await planen('Rührei', '2026-12-31');
		const [{ id }] = await eintraege();
		await Promise.all([aktion(essen, 'verschieben', { id, um: '1' }), aktion(essen, 'verschieben', { id, um: '1' })]);
		expect((await eintraege())[0].datum).toBe('2027-01-02');
	});

	it('eine krumme Id ist kein Serverfehler', async () => {
		expect(await aktion(essen, 'entfernen', { id: 'krumm' })).toMatchObject({ status: 400 });
		expect(await aktion(essen, 'verschieben', { id: 'krumm', um: '1' })).toMatchObject({ status: 404 });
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
