/**
 * „Bald wieder dran“ (lib/server/rhythmus.ts, 2026-12-04).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, einkaufsposten, kauf, lebensmittel } from '#lib/server/db/schema';
import { bald_dran, dran_ab, rhythmus, tag_nummer, vorschlag_pausieren } from '#lib/server/rhythmus';
import { posten_eintragen } from '#lib/server/liste';
import { actions } from '../src/routes/liste/+page.server';
import { leeren } from './hilfe';

beforeEach(leeren);

const JETZT = new Date('2026-12-04T10:00:00+01:00');
const vor = (tage: number, uhr = '10:00') =>
	new Date(new Date(`2026-12-04T${uhr}:00+01:00`).getTime() - tage * 86_400_000);

async function lm(name: string) {
	await posten_eintragen(name, undefined);
	const [l] = await db.select().from(lebensmittel).where(eq(lebensmittel.name, name));
	await db.delete(einkaufsposten).where(eq(einkaufsposten.lebensmittelId, l.id));
	return l;
}

async function gekauft(lebensmittelId: string, tage: number[], menge: number | null = null, einheit: string | null = null) {
	for (const t of tage) await db.insert(kauf).values({ lebensmittelId, gekauftAm: vor(t), menge, einheit });
}

describe('Rechnung', () => {
	it('zählt Kalendertage in Berlin', () => {
		// 23:30 Uhr und 00:30 Uhr in Berlin sind zwei Tage, auch wenn
		// dazwischen nur eine Stunde liegt.
		expect(tag_nummer(new Date('2026-12-04T00:30:00+01:00')) - tag_nummer(new Date('2026-12-03T23:30:00+01:00'))).toBe(1);
		expect(tag_nummer(new Date('2026-12-04T23:59:00+01:00'))).toBe(tag_nummer(new Date('2026-12-04T00:01:00+01:00')));
	});

	it('Rhythmus ist der Median, erst ab drei Einkaufstagen', () => {
		expect(rhythmus([0, 5])).toBeNull();
		expect(rhythmus([0, 0, 5, 5])).toBeNull(); // zwei Tage, nicht vier
		expect(rhythmus([0, 5, 10, 15])).toBe(5);
		// Ein Urlaub dazwischen verschiebt den Median nicht.
		expect(rhythmus([0, 5, 10, 30, 35])).toBe(5);
		// Täglich und selten sind kein Vorschlag wert.
		expect(rhythmus([0, 1, 2, 3])).toBeNull();
		expect(rhythmus([0, 60, 120])).toBeNull();
	});

	it('dran kurz vor Ablauf', () => {
		expect(dran_ab(5)).toBe(4);
		expect(dran_ab(14)).toBe(12);
		expect(dran_ab(2)).toBe(1);
	});
});

describe('bald_dran', () => {
	it('schlägt vor, was fällig ist, mit der Menge vom letzten Mal', async () => {
		const milch = await lm('Milch');
		const eier = await lm('Eier');
		const mehl = await lm('Mehl');
		const kaffee = await lm('Kaffee');
		await gekauft(milch.id, [20, 15, 10, 5], 2, 'l'); // alle 5 Tage, vor 5 → dran
		await gekauft(eier.id, [21, 14, 7, 1], 6, 'Stück'); // alle 7, vor 1 → nicht dran
		await gekauft(mehl.id, [40, 20]); // zu wenig
		await gekauft(kaffee.id, [70, 60, 50]); // alle 10, seit 50 Tagen nicht → aufgegeben

		const dran = await bald_dran(JETZT);
		expect(dran.map((d) => d.name)).toEqual(['Milch']);
		expect(dran[0]).toMatchObject({ rhythmus: 5, seit: 5, eingabe: '2 l Milch' });

		// Der Vorschlag trägt so ein, wie zuletzt gekauft.
		await posten_eintragen(dran[0].eingabe, undefined);
		const [p] = await db.select().from(einkaufsposten);
		expect(p).toMatchObject({ lebensmittelId: milch.id, menge: 2, einheit: 'l' });
		// Und steht damit offen auf der Liste – kein Vorschlag mehr.
		expect(await bald_dran(JETZT)).toEqual([]);
	});

	it('„Diesmal nicht“ hält einen Takt lang still', async () => {
		const milch = await lm('Milch');
		await gekauft(milch.id, [20, 15, 10, 5]);
		await vorschlag_pausieren(milch.id, JETZT);
		expect(await bald_dran(JETZT)).toEqual([]);
		expect(await bald_dran(new Date(JETZT.getTime() + 4 * 86_400_000))).toEqual([]);
		expect((await bald_dran(new Date(JETZT.getTime() + 6 * 86_400_000))).map((d) => d.name)).toEqual(['Milch']);
	});
});

describe('Abhaken schreibt die Kaufgeschichte', () => {
	const formular = (id: string) => {
		const daten = new FormData();
		daten.set('id', id);
		return new Request('http://styr.test/liste?/umschalten', { method: 'POST', body: daten });
	};

	it('ein Kauf je Haken, zurücknehmen nimmt ihn zurück, Aufräumen lässt ihn stehen', async () => {
		const [ben] = await db
			.insert(benutzer)
			.values({ oidcSub: 'test:ben', benutzername: 'ben', anzeigename: 'Ben' })
			.returning();
		await posten_eintragen('500 g Butter', ben.id);
		const [butter] = await db
			.select({ id: einkaufsposten.id })
			.from(einkaufsposten)
			.innerJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
			.where(eq(lebensmittel.name, 'Butter'));

		await actions.umschalten({ request: formular(butter.id), locals: { benutzer: ben } } as any);
		let kaeufe = await db.select().from(kauf);
		expect(kaeufe).toHaveLength(1);
		expect(kaeufe[0]).toMatchObject({ postenId: butter.id, menge: 500, einheit: 'g', gekauftVon: ben.id });

		await actions.umschalten({ request: formular(butter.id), locals: { benutzer: ben } } as any);
		expect(await db.select().from(kauf)).toHaveLength(0);

		await actions.umschalten({ request: formular(butter.id), locals: { benutzer: ben } } as any);
		await actions.aufraeumen({ request: formular(butter.id) } as any);
		expect(await db.select().from(einkaufsposten).where(eq(einkaufsposten.id, butter.id))).toHaveLength(0);
		kaeufe = await db.select().from(kauf);
		expect(kaeufe).toHaveLength(1);
	});
});
