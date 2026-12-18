/**
 * Fotos zu den Schritten (lib/server/schrittbilder.ts, Import in
 * lib/rezept_lesen.ts und lib/server/rezept_import.ts, 2026-12-06).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { rezept, rezeptSchrittBild } from '#lib/server/db/schema';
import { neue_stellen, schrittbild_speichern, schrittbilder_nachziehen, schrittbilder_von } from '#lib/server/schrittbilder';
import { rezept_aus_html } from '#lib/rezept_lesen';
import { rezept_uebernehmen } from '#lib/server/rezept_import';
import { leeren } from './hilfe';

beforeEach(leeren);

const bytes = new Uint8Array([1, 2, 3]);

describe('Wohin die Fotos nach dem Umschreiben gehören', () => {
	const bilder = [
		{ id: 'a', nr: 0, schrittText: 'Zwiebeln würfeln.' },
		{ id: 'b', nr: 1, schrittText: 'In Butter glasig dünsten, dann mit Brühe ablöschen.' }
	];

	it('gleicher Text wandert mit, wenn ein Schritt davor dazukommt', () => {
		expect(
			neue_stellen(bilder, 2, [
				'Butter schmelzen.',
				'Zwiebeln würfeln.',
				'In Butter glasig dünsten, dann mit Brühe ablöschen.'
			])
		).toEqual([
			{ id: 'a', nr: 1, schrittText: 'Zwiebeln würfeln.' },
			{ id: 'b', nr: 2, schrittText: 'In Butter glasig dünsten, dann mit Brühe ablöschen.' }
		]);
	});

	it('ein leicht umformulierter Schritt behält sein Foto', () => {
		const neu = neue_stellen(bilder, 2, [
			'Zwiebeln würfeln.',
			'Kartoffeln schälen.',
			'In Butter glasig dünsten und mit Brühe ablöschen.'
		]);
		expect(neu[1]).toEqual({ id: 'b', nr: 2, schrittText: 'In Butter glasig dünsten und mit Brühe ablöschen.' });
	});

	it('gleiche Zahl der Schritte: völlig neuer Text an derselben Stelle behält das Foto', () => {
		expect(neue_stellen(bilder, 2, ['Zwiebeln würfeln.', 'Alles anbraten.'])[1]).toEqual({
			id: 'b',
			nr: 1,
			schrittText: 'Alles anbraten.'
		});
	});

	it('ein gestrichener Schritt nimmt sein Foto mit', () => {
		expect(neue_stellen(bilder, 2, ['Zwiebeln würfeln.', 'Backen.', 'Servieren.'])[1]).toEqual({
			id: 'b',
			nr: null,
			schrittText: null
		});
	});
});

describe('Schrittfotos in der Datenbank', () => {
	async function rezept_mit(anleitung: string) {
		const [r] = await db.insert(rezept).values({ titel: 'Suppe', anleitung }).returning({ id: rezept.id });
		return r.id;
	}

	it('speichern, ersetzen, Schritt muss es geben', async () => {
		const id = await rezept_mit('1. Schneiden.\n\n2. Kochen.');
		const erst = await schrittbild_speichern(id, 1, bytes, 'image/jpeg');
		const zweit = await schrittbild_speichern(id, 1, bytes, 'image/webp');
		expect(erst).not.toBeNull();
		expect(zweit).not.toBe(erst);
		expect(await schrittbilder_von(id)).toEqual([{ id: zweit, nr: 1 }]);
		expect(await schrittbild_speichern(id, 2, bytes, 'image/jpeg')).toBeNull();
	});

	it('nachziehen schiebt und löscht', async () => {
		const id = await rezept_mit('1. Schneiden.\n\n2. Kochen.');
		const a = await schrittbild_speichern(id, 0, bytes, 'image/jpeg');
		const b = await schrittbild_speichern(id, 1, bytes, 'image/jpeg');
		const neu = '1. Waschen.\n\n2. Kochen.\n\n3. Würzen.';
		await schrittbilder_nachziehen(id, '1. Schneiden.\n\n2. Kochen.', neu);
		const stand = await db
			.select({ id: rezeptSchrittBild.id, nr: rezeptSchrittBild.nr, text: rezeptSchrittBild.schrittText })
			.from(rezeptSchrittBild)
			.orderBy(asc(rezeptSchrittBild.nr));
		// „Kochen.“ steht jetzt an zweiter Stelle; „Schneiden.“ gibt es nicht mehr.
		expect(stand).toEqual([{ id: b, nr: 1, text: 'Kochen.' }]);
		expect(stand.some((s) => s.id === a)).toBe(false);
	});

	it('löschen des Rezepts löscht die Fotos', async () => {
		const id = await rezept_mit('Kochen.');
		await schrittbild_speichern(id, 0, bytes, 'image/jpeg');
		await db.delete(rezept).where(eq(rezept.id, id));
		expect(await db.select().from(rezeptSchrittBild)).toHaveLength(0);
	});
});

describe('Schrittfotos beim Import', () => {
	const seite = (ld: unknown) =>
		`<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head></html>`;
	const ld = {
		'@context': 'https://schema.org',
		'@type': 'Recipe',
		name: 'Lasagne',
		recipeInstructions: [
			{
				'@type': 'HowToSection',
				name: 'Soße',
				itemListElement: [
					{ '@type': 'HowToStep', text: 'Zwiebeln würfeln.', image: '/bilder/1.jpg' },
					{ '@type': 'HowToStep', text: 'Hack anbraten.' }
				]
			},
			{
				'@type': 'HowToSection',
				name: 'Schichten',
				itemListElement: [
					{
						'@type': 'HowToStep',
						text: 'Abwechselnd schichten.',
						image: [{ '@type': 'ImageObject', url: 'https://bild.example/3.jpg' }]
					}
				]
			}
		]
	};

	it('liest die Fotos und zählt wie kochschritte()', () => {
		const r = rezept_aus_html(seite(ld), 'https://koch.example/lasagne')!;
		expect(r.anleitung).toBe('Soße:\n\n1. Zwiebeln würfeln.\n\n2. Hack anbraten.\n\nSchichten:\n\n3. Abwechselnd schichten.');
		expect(r.schrittbilder).toEqual([
			{ nr: 0, url: 'https://koch.example/bilder/1.jpg' },
			{ nr: 2, url: 'https://bild.example/3.jpg' }
		]);
	});

	it('legt sie mit an, ein gescheitertes Foto fehlt einfach', async () => {
		const url = new URL('https://koch.example/lasagne');
		const { id } = await rezept_uebernehmen(
			url,
			undefined,
			async () => rezept_aus_html(seite(ld), url.href)!,
			async (a) => (a.endsWith('3.jpg') ? null : { daten: bytes, typ: 'image/jpeg' })
		);
		const stand = await db
			.select({ nr: rezeptSchrittBild.nr, text: rezeptSchrittBild.schrittText })
			.from(rezeptSchrittBild)
			.where(eq(rezeptSchrittBild.rezeptId, id));
		expect(stand).toEqual([{ nr: 0, text: 'Zwiebeln würfeln.' }]);
	});
});
