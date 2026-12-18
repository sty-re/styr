/** Welche Einheit ein Posten ohne getippte Einheit bekommt (2026-12-04). */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, rezept, rezeptZutat, vorrat } from '#lib/server/db/schema';
import { einheit_waehlen } from '#lib/eingabe';
import { aktion, leeren } from './hilfe';
import { actions as liste } from '../src/routes/liste/+page.server';
import { actions as vorrat_aktionen } from '../src/routes/vorrat/+page.server';
import { actions as zutat } from '../src/routes/rezepte/[id]/+page.server';

beforeEach(leeren);

describe('Einheit wählen', () => {
	it('folgt der Regel: getippt, sonst Maßeinheit erben, sonst Stück', () => {
		expect(einheit_waehlen(2, 'Becher', 'l')).toBe('Becher');
		expect(einheit_waehlen(2, null, 'l')).toBe('l');
		expect(einheit_waehlen(500, null, 'g')).toBe('g');
		expect(einheit_waehlen(4, null, 'Dose')).toBe('Stück');
		expect(einheit_waehlen(1, null, 'Packung')).toBe('Stück');
		expect(einheit_waehlen(null, null, 'Packung')).toBe('Packung');
		expect(einheit_waehlen(3, null, null)).toBe('Stück');
	});

	it('gilt für Vorrat, Liste und Rezept gleich', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '2 Dosen Tomaten', ort: 'hwr' });
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 l Milch', ort: 'kueche' });
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '3 Tomaten', ort: 'kueche' });

		await aktion(liste, 'hinzufuegen', { eingabe: '2 Milch' });
		await aktion(liste, 'hinzufuegen', { eingabe: '6 Tomaten' });
		await aktion(liste, 'hinzufuegen', { eingabe: 'Tomaten' });

		const [r] = await db.insert(rezept).values({ titel: 'Salat' }).returning();
		await aktion(zutat, 'zutat_hinzufuegen', { eingabe: '4 Tomaten' }, { id: r.id });

		const name_von = async (id: string | null) =>
			(await db.select().from(lebensmittel).where(eq(lebensmittel.id, id!)))[0].name;

		const v = await db.select().from(vorrat);
		const v_text = await Promise.all(v.map(async (z) => `${z.menge} ${z.einheit} ${await name_von(z.lebensmittelId)}`));
		expect(v_text.sort()).toEqual(['1 l Milch', '2 Dose Tomaten', '3 Stück Tomaten']);

		const l = await db.select().from(einkaufsposten);
		const l_text = await Promise.all(l.map(async (z) => `${z.menge} ${z.einheit} ${await name_von(z.lebensmittelId)}`));
		expect(l_text.sort()).toEqual(['2 l Milch', '6 Stück Tomaten', 'null Dose Tomaten']);

		const [z] = await db.select().from(rezeptZutat);
		expect(z).toMatchObject({ menge: 4, einheit: 'Stück' });
	});
});
