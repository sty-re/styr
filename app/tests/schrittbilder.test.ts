/**
 * Fotos zu den Schritten (lib/server/schrittbilder.ts, Import in
 * lib/rezept_lesen.ts und lib/server/rezept_import.ts, 2026-12-06).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { rezept, rezeptFassung, rezeptSchrittBild } from '#lib/server/db/schema';
import { fotos_aufraeumen, schrittbild_speichern } from '#lib/server/schrittbilder';
import { dokument_lesen, dokument_sichern, type Dokumentstand } from '#lib/server/rezept_dokument';
import { rezept_aus_html } from '#lib/rezept_lesen';
import { rezept_uebernehmen } from '#lib/server/rezept_import';
import { leeren, rezept_aus_text } from './hilfe';

beforeEach(leeren);

const bytes = new Uint8Array([1, 2, 3]);

describe('Schrittfotos in der Datenbank', () => {
	const TAG = 86_400_000;
	const da = async () => (await db.select({ id: rezeptSchrittBild.id }).from(rezeptSchrittBild)).map((b) => b.id);

	/** Ein Rezept mit einem Schritt und einem Foto daran. */
	async function mit_foto() {
		const id = await rezept_aus_text({ titel: 'Suppe', anleitung: 'Kochen.' });
		const foto = (await schrittbild_speichern(id, bytes, 'image/jpeg'))!;
		const stand = (await dokument_lesen(id))!;
		stand.dokument.schritte[0].bildId = foto;
		await dokument_sichern(id, stand.dokument, stand.version, null, 'bearbeitet');
		return { id, foto, stand: (await dokument_lesen(id))! };
	}
	const ohne_foto = (s: Dokumentstand) => ({ ...s.dokument, schritte: s.dokument.schritte.map((x) => ({ ...x, bildId: null })) });

	it('hängen am Schritt; ein Foto braucht ein Rezept', async () => {
		const { foto, stand } = await mit_foto();
		expect(stand.dokument.schritte[0].bildId).toBe(foto);
		expect(await schrittbild_speichern(crypto.randomUUID(), bytes, 'image/jpeg')).toBeNull();
	});

	it('gehen erst, wenn weder Schritt noch Fassung sie nennt, und frisch hochgeladene nie', async () => {
		const { id, foto, stand } = await mit_foto();
		const spaeter = Date.now() + 2 * TAG;
		expect(await fotos_aufraeumen(id, db, spaeter)).toBe(0);

		// Entfernt, aber der Stand davor ist eine Fassung und nennt es noch.
		await dokument_sichern(id, ohne_foto(stand), stand.version, null, 'bearbeitet', { jetzt: spaeter });
		expect(await da()).toEqual([foto]);
		await db.delete(rezeptFassung);
		const frisch = (await schrittbild_speichern(id, bytes, 'image/jpeg'))!;
		await db.update(rezeptSchrittBild).set({ angelegtAm: new Date(spaeter) }).where(eq(rezeptSchrittBild.id, frisch));
		expect(await fotos_aufraeumen(id, db, spaeter)).toBe(1);
		expect(await da()).toEqual([frisch]);
	});

	it('löschen des Rezepts löscht die Fotos', async () => {
		const { id } = await mit_foto();
		await db.delete(rezept).where(eq(rezept.id, id));
		expect(await da()).toHaveLength(0);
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
		const { schritte } = (await dokument_lesen(id))!.dokument;
		expect(schritte.map((x) => [x.abschnitt, x.text, x.bildId !== null])).toEqual([
			['Soße', 'Zwiebeln würfeln.', true],
			[null, 'Hack anbraten.', false],
			['Schichten', 'Abwechselnd schichten.', false]
		]);
		expect(await db.select().from(rezeptSchrittBild)).toHaveLength(1);
	});
});
