import { beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { lebensmittel, rezept, rezeptZutat, vorrat } from '#lib/server/db/schema';
import { anleitung_schreiben } from '#lib/anleitung';
import { dokument_lesen } from '#lib/server/rezept_dokument';
import { zutaten_lesen } from '#lib/rezept_lesen';
import { lebensmittel_finden } from '#lib/server/lebensmittel';
import { leeren } from './hilfe';
import { rezepte, rezepte_anlegen, vorrat_anlegen, vorratsliste } from './daten';

beforeEach(leeren);

describe('Lebensmittel – die gemeinsame Mitte', () => {
	it('findet unabhängig von Groß- und Kleinschreibung dasselbe Ding', async () => {
		const a = await lebensmittel_finden('Milch', 'l');
		const b = await lebensmittel_finden('milch');
		const c = await lebensmittel_finden('MILCH');
		expect(b.id).toBe(a.id);
		expect(c.id).toBe(a.id);
		expect(await db.select().from(lebensmittel)).toHaveLength(1);
	});

	it('behält die Standardeinheit des Erstanlegers', async () => {
		await lebensmittel_finden('Sahne', 'Becher');
		const nochmal = await lebensmittel_finden('Sahne', 'ml');
		expect(nochmal.standardEinheit).toBe('Becher');
	});

	it('legt Vorrat und Rezepte auf dieselben Lebensmittel', async () => {
		await vorrat_anlegen();
		await rezepte_anlegen();

		const doppelt = await db.execute(
			sql`select lower(name) as name from lebensmittel group by lower(name) having count(*) > 1`
		);
		expect((doppelt as unknown as { rows: unknown[] }).rows).toHaveLength(0);

		// "Milch" im Vorrat und in Pfannkuchen/Rührei ist ein einziger Datensatz.
		const milch = await db.select().from(lebensmittel).where(eq(lebensmittel.name, 'Milch'));
		expect(milch).toHaveLength(1);
		const imVorrat = await db.select().from(vorrat).where(eq(vorrat.lebensmittelId, milch[0].id));
		const inRezepten = await db
			.select()
			.from(rezeptZutat)
			.where(eq(rezeptZutat.lebensmittelId, milch[0].id));
		expect(imVorrat).toHaveLength(1);
		expect(inRezepten).toHaveLength(2);
	});
});

describe('Alle Items sinnvoll anlegen', () => {
	it('zerlegt jede Vorratseingabe in Menge, Einheit und Namen', async () => {
		await vorrat_anlegen();
		const zeilen = await db
			.select({ name: lebensmittel.name, menge: vorrat.menge, einheit: vorrat.einheit, ort: vorrat.ort })
			.from(vorrat)
			.innerJoin(lebensmittel, eq(lebensmittel.id, vorrat.lebensmittelId));

		expect(zeilen).toHaveLength(vorratsliste.length);
		const nach = Object.fromEntries(zeilen.map((z) => [z.name, z]));
		expect(nach['Milch']).toMatchObject({ menge: 1, einheit: 'l', ort: 'kueche' });
		expect(nach['Mehl']).toMatchObject({ menge: 500, einheit: 'g', ort: 'hwr' });
		expect(nach['Tomaten']).toMatchObject({ menge: 2, einheit: 'Dose' });
		expect(nach['Hackfleisch']).toMatchObject({ ort: 'tiefkuehler' });
		// Keine Menge oder Einheit im Namen hängen geblieben.
		for (const z of zeilen) expect(z.name).not.toMatch(/\d/);
	});

	it('legt jedes Rezept mit allen Zutaten und der Zubereitung an', async () => {
		await rezepte_anlegen();
		const alle = await db.select().from(rezept);
		expect(alle).toHaveLength(rezepte.length);

		for (const vorgabe of rezepte) {
			const r = alle.find((x) => x.titel === vorgabe.titel)!;
			expect(anleitung_schreiben((await dokument_lesen(r.id))!.dokument.schritte)).toBe(vorgabe.anleitung);
			const zutaten = await db
				.select({ name: lebensmittel.name, position: rezeptZutat.position })
				.from(rezeptZutat)
				.innerJoin(lebensmittel, eq(lebensmittel.id, rezeptZutat.lebensmittelId))
				.where(eq(rezeptZutat.rezeptId, r.id))
				.orderBy(rezeptZutat.position);
			expect(zutaten.map((z) => z.position)).toEqual(vorgabe.zutaten.map((_, i) => i));
			// Zuerst, was die Schritte nennen, dahinter der Rest.
			expect(zutaten.map((z) => z.name).sort()).toEqual(zutaten_lesen(vorgabe.zutaten).map((z) => z.name).sort());
		}
	});

	it('Kategorien werden geraten, nicht alles landet in Sonstiges', async () => {
		await vorrat_anlegen();
		await rezepte_anlegen();
		const alle = await db.select().from(lebensmittel);
		const sonstiges = alle.filter((l) => l.kategorie === 'sonstiges').map((l) => l.name);
		// Was Styr nicht kennt, ist erlaubt – aber Grundnahrungsmittel müssen sitzen.
		for (const bekannt of ['Milch', 'Eier', 'Butter', 'Käse', 'Kartoffeln', 'Zwiebeln', 'Hackfleisch']) {
			expect(sonstiges, `${bekannt} sollte eine Kategorie haben`).not.toContain(bekannt);
		}
	});
});
