/** Heute: Namen unter den Zahlen und das Foto des Rezepts (2026-12-13). */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { rezept, vorrat } from '#lib/server/db/schema';
import { aufzaehlen } from '#lib/aufzaehlen';
import { zaehler, zaehler_namen } from '#lib/server/zaehler';
import { heute_als_text, tag_verschieben } from '#lib/termine';
import { aktion, leeren, titelbild_geben } from './hilfe';
import { rezepte_anlegen, vorrat_anlegen } from './daten';
import { load } from '../src/routes/heute/+page.server';
import { actions as essen } from '../src/routes/essen/+page.server';
import { actions as liste } from '../src/routes/liste/+page.server';
import { actions as vorrat_aktionen } from '../src/routes/vorrat/+page.server';

beforeEach(leeren);

const heute = heute_als_text();
const laden = async () => (await load({} as any)) as any;

describe('Aufzählung', () => {
	it.each([
		[[], ''],
		[['Milch'], 'Milch'],
		[['a', 'b', 'c', 'd'], 'a, b, c, d'],
		[['a', 'b', 'c', 'd', 'e'], 'a, b, c, d und 1 mehr'],
		[['a', 'b', 'c', 'd', 'e', 'f'], 'a, b, c, d und 2 mehr']
	])('%j', (namen, text) => {
		expect(aufzaehlen(namen, 4)).toBe(text);
	});
});

describe('Namen zu den Zahlen', () => {
	it('nennt, was offen auf der Liste steht, geordnet wie die Liste', async () => {
		for (const eingabe of ['Spülmittel', '2 l Milch', 'Zwiebeln']) await aktion(liste, 'hinzufuegen', { eingabe });
		const { liste: namen } = await zaehler_namen();
		expect(namen).toEqual(['Zwiebeln', 'Milch', 'Spülmittel']);
		expect((await zaehler()).liste).toBe(3);
	});

	it('nennt Knappes mit derselben Regel wie die Zahl, Leeres zuerst, jedes einmal', async () => {
		const anlegen = async (eingabe: string, ort: string, menge: number, mindestmenge: number | null) => {
			const vorher = new Set((await db.select({ id: vorrat.id }).from(vorrat)).map((v) => v.id));
			await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe, ort });
			const neu = (await db.select({ id: vorrat.id }).from(vorrat)).find((v) => !vorher.has(v.id))!;
			await db.update(vorrat).set({ menge, mindestmenge }).where(eq(vorrat.id, neu.id));
		};
		await anlegen('6 Eier', 'kueche', 1, 4);
		await anlegen('6 Eier', 'hwr', 1, 4);
		await anlegen('2 Toast', 'kueche', 0, null);
		await anlegen('3 Joghurt', 'kueche', 3, 2);

		expect((await zaehler_namen()).vorrat).toEqual(['Toast', 'Eier']);
		expect((await zaehler()).vorrat).toBe(3);
	});

	it('bleibt ohne alles leer', async () => {
		expect(await laden()).toMatchObject({
			essen: [],
			foto: null,
			bald_dran: [],
			namen: { liste: [], vorrat: [] }
		});
	});
});

describe('Was für heute fehlt', () => {
	it('„da“ heißt es nur, wenn Styr es von jeder Zutat weiß', async () => {
		await vorrat_anlegen();
		await rezepte_anlegen();
		const [r] = await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.titel, 'Pfannkuchen'));
		await aktion(essen, 'planen', { datum: heute, rezept_id: r.id });
		// Mehl und Eier reichen, die Milch steht in Litern im Vorrat und in ml im Rezept.
		expect(await laden()).toMatchObject({ fehlt: [], einkaufsstand: 'offen' });
	});
});

describe('Foto des Rezepts', () => {
	const planen = async (titel: string, datum: string) => {
		const [r] = await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.titel, titel));
		await aktion(essen, 'planen', { datum, rezept_id: r.id });
		return r.id;
	};
	const bild = (rezeptId: string) => titelbild_geben(rezeptId);

	it('nimmt das erste von heute mit Bild, nie das von morgen', async () => {
		await rezepte_anlegen();
		await bild(await planen('Pfannkuchen', tag_verschieben(heute, 1)));
		await planen('Rührei', heute);
		expect(await laden()).toMatchObject({ essen: ['Rührei'], foto: null });

		const suppe = await planen('Linsensuppe', heute);
		await bild(suppe);
		expect(await laden()).toMatchObject({ essen: ['Rührei', 'Linsensuppe'], foto: suppe });
	});

	it('kommt ohne Rezept aus', async () => {
		await aktion(essen, 'planen', { datum: heute, freitext: 'Reste' });
		expect(await laden()).toMatchObject({ essen: ['Reste'], foto: null });
	});
});
