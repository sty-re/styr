/**
 * Rückgängig, Kontextmenü und Mengen aus einem Feld (2026-12-04).
 *
 * Der Browser schickt die gelöschten Zeilen als JSON zurück – genau so
 * wird es hier gemacht: Rückgabe der Löschaktion durch JSON.stringify,
 * dann an `wiederherstellen`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, vorrat } from '#lib/server/db/schema';
import { menge_zerlegen } from '#lib/eingabe';
import { aktion, leeren } from './hilfe';
import { actions as liste } from '../src/routes/liste/+page.server';
import { actions as vorrat_aktionen } from '../src/routes/vorrat/+page.server';

beforeEach(leeren);

const posten = () =>
	db
		.select({
			id: einkaufsposten.id,
			name: lebensmittel.name,
			kategorie: lebensmittel.kategorie,
			menge: einkaufsposten.menge,
			einheit: einkaufsposten.einheit,
			erledigt: einkaufsposten.erledigt,
			am: einkaufsposten.hinzugefuegtAm
		})
		.from(einkaufsposten)
		.leftJoin(lebensmittel, eq(lebensmittel.id, einkaufsposten.lebensmittelId));

/** Wie der Browser: Rückgabe als JSON, zurück an `wiederherstellen`. */
const zurueck = (aktionen: Parameters<typeof aktion>[0], geloescht: unknown) =>
	aktion(aktionen, 'wiederherstellen', { zeilen: JSON.stringify(geloescht) });

describe('Mengen aus einem Feld', () => {
	it.each([
		['500 g', 500, 'g'],
		['500g', 500, 'g'],
		['2', 2, null],
		['2 Liter', 2, 'l'],
		['1,5 kg', 1.5, 'kg'],
		['ein Glas', 1, 'Glas'],
		['3 Kisten', 3, 'Kiste'],
		['', null, null],
		['etwas', null, 'etwas']
	])('„%s“', (eingabe, menge, einheit) => {
		expect(menge_zerlegen(eingabe)).toEqual({ menge, einheit });
	});
});

describe('Einkaufsliste', () => {
	it('legt eine gelöschte Zeile mit derselben ID und denselben Werten wieder an', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: '2 Liter Milch' });
		const [vorher] = await posten();

		const ergebnis = await aktion(liste, 'entfernen', { id: vorher.id });
		expect(ergebnis.geloescht).toHaveLength(1);
		expect(await posten()).toHaveLength(0);

		expect(await zurueck(liste, ergebnis.geloescht)).toMatchObject({ erfolg: true });
		const [nachher] = await posten();
		expect(nachher).toEqual(vorher);
	});

	it('überschreibt nichts, wenn die Zeile schon wieder da ist', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Brot' });
		const [p] = await posten();
		const { geloescht } = await aktion(liste, 'entfernen', { id: p.id });
		await zurueck(liste, geloescht);
		await zurueck(liste, geloescht);
		expect(await posten()).toHaveLength(1);
	});

	it('holt alles zurück, was „Aufräumen“ weggeräumt hat', async () => {
		for (const e of ['Milch', 'Brot', 'Eier']) await aktion(liste, 'hinzufuegen', { eingabe: e });
		const zeilen = await posten();
		await aktion(liste, 'umschalten', { id: zeilen[0].id });
		await aktion(liste, 'umschalten', { id: zeilen[1].id });

		const { geloescht } = await aktion(liste, 'aufraeumen');
		expect(geloescht).toHaveLength(2);
		expect(await posten()).toHaveLength(1);

		await zurueck(liste, geloescht);
		const wieder = await posten();
		expect(wieder).toHaveLength(3);
		expect(wieder.filter((z) => z.erledigt)).toHaveLength(2);
	});

	it('weist Unsinn beim Wiederherstellen ab', async () => {
		expect(await aktion(liste, 'wiederherstellen', { zeilen: 'kein json' })).toMatchObject({
			status: 400
		});
		expect(await aktion(liste, 'wiederherstellen', { zeilen: '[{"ohne":"id"}]' })).toMatchObject({
			status: 400
		});
	});

	it('ändert Menge und Einheit aus dem Kontextmenü', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Mineralwasser' });
		const [p] = await posten();

		await aktion(liste, 'menge', { id: p.id, menge: '2 Kisten' });
		expect((await posten())[0]).toMatchObject({ menge: 2, einheit: 'Kiste' });

		await aktion(liste, 'menge', { id: p.id, menge: '' });
		expect((await posten())[0]).toMatchObject({ menge: null, einheit: null });
	});

	it('hängt das Lebensmittel in eine andere Kategorie, nur bekannte Schlüssel', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Schmand' });
		const [p] = await posten();

		await aktion(liste, 'kategorie', { id: p.id, kategorie: 'molkerei' });
		expect((await posten())[0].kategorie).toBe('molkerei');

		expect(await aktion(liste, 'kategorie', { id: p.id, kategorie: 'erfunden' })).toMatchObject({
			status: 400
		});
		expect((await posten())[0].kategorie).toBe('molkerei');
	});
});

describe('Vorrat', () => {
	it('holt einen entfernten Vorratsposten zurück', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '500 g Mehl', ort: 'hwr' });
		const [vorher] = await db.select().from(vorrat);

		const { geloescht } = await aktion(vorrat_aktionen, 'entfernen', { id: vorher.id });
		expect(await db.select().from(vorrat)).toHaveLength(0);

		await zurueck(vorrat_aktionen, geloescht);
		const [nachher] = await db.select().from(vorrat);
		expect(nachher).toEqual(vorher);
	});
});
