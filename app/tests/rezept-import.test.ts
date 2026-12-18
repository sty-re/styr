/**
 * Rezept aus einer Webseite (lib/rezept_lesen.ts, lib/server/rezept_import.ts, 2026-12-04).
 * Ohne Netz: Die Seiten sind nachgebaut, das Holen wird ersetzt.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { lebensmittel, rezept, rezeptBild, rezeptZutat } from '#lib/server/db/schema';
import { dauer_lesen, portionen_lesen, rezept_aus_html, zutat_vorbereiten } from '#lib/rezept_lesen';
import { ist_adresse, rezept_uebernehmen } from '#lib/server/rezept_import';
import { leeren } from './hilfe';

beforeEach(leeren);

const seite = (ld: unknown) =>
	`<html><head><title>x</title><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body></body></html>`;

const pfannkuchen = {
	'@context': 'https://schema.org',
	'@graph': [
		{ '@type': 'WebSite', name: 'Kochseite' },
		{
			'@type': ['Recipe'],
			name: 'Pfannkuchen &amp; Apfelmus',
			recipeYield: ['4', '4 Portionen'],
			prepTime: 'PT10M',
			cookTime: 'PT20M',
			image: [{ '@type': 'ImageObject', url: '/bilder/pfannkuchen.jpg' }],
			recipeIngredient: [
				'250 g Mehl (Type 405)',
				'1 ½ TL Zucker',
				'2-3 Eier',
				'500 ml Milch',
				'1 Zwiebel, fein gewürfelt',
				'Salz und Pfeffer',
				'etwas Öl zum Braten'
			],
			recipeInstructions: [
				{ '@type': 'HowToStep', text: 'Mehl, Zucker und Eier verrühren.' },
				{ '@type': 'HowToStep', text: 'Milch nach und nach <b>einrühren</b>.' },
				{ '@type': 'HowToStep', text: 'In heißem Öl ausbacken.' }
			]
		}
	]
};

describe('Rezept aus HTML lesen', () => {
	it('liest Recipe aus @graph mit allem Drum und Dran', () => {
		const r = rezept_aus_html(seite(pfannkuchen), 'https://koch.example/rezept/1')!;
		expect(r.titel).toBe('Pfannkuchen & Apfelmus');
		expect(r.portionen).toBe(4);
		expect(r.dauerMinuten).toBe(30);
		expect(r.bildUrl).toBe('https://koch.example/bilder/pfannkuchen.jpg');
		expect(r.zutaten).toHaveLength(7);
		expect(r.anleitung).toBe(
			'1. Mehl, Zucker und Eier verrühren.\n\n2. Milch nach und nach einrühren.\n\n3. In heißem Öl ausbacken.'
		);
	});

	it('kennt Abschnitte und Text als einen Block', () => {
		const r = rezept_aus_html(
			seite({
				'@type': 'Recipe',
				name: 'Kuchen',
				recipeInstructions: [
					{ '@type': 'HowToSection', name: 'Teig', itemListElement: [{ '@type': 'HowToStep', text: 'Kneten.' }] },
					{ '@type': 'HowToSection', name: 'Belag', itemListElement: [{ '@type': 'HowToStep', text: 'Belegen.' }] }
				]
			}),
			'https://x.example/'
		)!;
		expect(r.anleitung).toBe('Teig:\n\n1. Kneten.\n\nBelag:\n\n2. Belegen.');

		const block = rezept_aus_html(
			seite([{ '@type': 'Recipe', name: 'Suppe', recipeInstructions: 'Schneiden.<br>Kochen.' }]),
			'https://x.example/'
		)!;
		expect(block.anleitung).toBe('1. Schneiden.\n\n2. Kochen.');
	});

	it('löst @id-Verweise auf, kürzt den Autor, lässt eine einzelne Überschrift weg', () => {
		const r = rezept_aus_html(
			seite({
				'@graph': [
					{
						'@type': 'Recipe',
						name: 'Pfannkuchen von zwergenmuomi',
						author: { '@id': 'https://x.example/#autor' },
						image: { '@id': 'https://x.example/#bild' },
						recipeInstructions: [
							{ '@type': 'HowToSection', name: 'Zubereitung', itemListElement: [{ '@type': 'HowToStep', text: 'Rühren.' }, { '@type': 'HowToStep', text: 'Backen.' }] }
						]
					},
					{ '@type': 'ImageObject', '@id': 'https://x.example/#bild', url: 'https://bild.example/p.jpg' },
					{ '@type': 'Person', '@id': 'https://x.example/#autor', name: 'zwergenmuomi' }
				]
			}),
			'https://x.example/'
		)!;
		expect(r.titel).toBe('Pfannkuchen');
		expect(r.bildUrl).toBe('https://bild.example/p.jpg');
		expect(r.anleitung).toBe('1. Rühren.\n\n2. Backen.');
	});

	it('gibt null ohne Recipe', () => {
		expect(rezept_aus_html(seite({ '@type': 'Article', name: 'Kein Rezept' }), 'https://x.example/')).toBeNull();
		expect(rezept_aus_html('<html>nichts</html>', 'https://x.example/')).toBeNull();
	});

	it('Portionen und Dauer', () => {
		expect(portionen_lesen('6 Stück')).toBe(6);
		expect(portionen_lesen(undefined)).toBeNull();
		expect(dauer_lesen('PT1H20M')).toBe(80);
		expect(dauer_lesen('P0DT0H45M')).toBe(45);
		expect(dauer_lesen('45 Minuten')).toBeNull();
	});
});

describe('Zutatenzeilen', () => {
	it.each([
		['250 g Mehl (Type 405)', '250 g Mehl', false],
		['1 ½ TL Zucker', '1,5 TL Zucker', false],
		['½ TL Salz', '0,5 TL Salz', false],
		['1/2 Zitrone', '0,5 Zitrone', false],
		['2-3 Eier', '3 Eier', false],
		['1,5 kg Kartoffeln', '1,5 kg Kartoffeln', false],
		['1 Zwiebel, fein gewürfelt', '1 Zwiebel', false],
		['ca. 200 g Sahne', '200 g Sahne', false],
		['Salz und Pfeffer', 'Salz und Pfeffer', true],
		['etwas Öl zum Braten', 'etwas Öl zum Braten', true],
		['Butter für die Form', 'Butter für die Form', true],
		['3 große Ei(er), Größe L', '3 Ei', false],
		['1 Prise(n) Salz', '1 Prise Salz', false],
		['Butter (zum Backen)', 'Butter', false]
	])('%s', (zeile, text, frei) => {
		expect(zutat_vorbereiten(zeile)).toEqual({ text, frei });
	});
});

describe('Adresse erkennen', () => {
	it.each([
		['https://www.chefkoch.de/rezepte/123/pfannkuchen.html', true],
		['chefkoch.de/rezepte/123', true],
		['Pfannkuchen', false],
		['Omas Apfelkuchen mit Streuseln', false],
		['ftp://x.example/rezept', false]
	])('%s', (eingabe, ja) => {
		expect(ist_adresse(eingabe) !== null).toBe(ja);
	});
});

describe('Rezept übernehmen', () => {
	const url = new URL('https://koch.example/rezept/1');
	const holer = async () => rezept_aus_html(seite(pfannkuchen), url.href)!;
	const bildholer = async () => ({ daten: new Uint8Array([1, 2, 3]), typ: 'image/webp' });

	it('legt Rezept, Zutaten und Bild an, Sätze als Freitext', async () => {
		const { id, neu } = await rezept_uebernehmen(url, undefined, holer, bildholer);
		expect(neu).toBe(true);

		const [r] = await db.select().from(rezept).where(eq(rezept.id, id));
		expect(r.titel).toBe('Pfannkuchen & Apfelmus');
		expect(r.quelle).toBe(url.href);
		expect(r.dauerMinuten).toBe(30);

		const zutaten = await db
			.select({ name: lebensmittel.name, freitext: rezeptZutat.freitext, menge: rezeptZutat.menge, einheit: rezeptZutat.einheit })
			.from(rezeptZutat)
			.leftJoin(lebensmittel, eq(rezeptZutat.lebensmittelId, lebensmittel.id))
			.where(eq(rezeptZutat.rezeptId, id))
			.orderBy(asc(rezeptZutat.position));
		expect(zutaten).toEqual([
			{ name: 'Mehl', freitext: null, menge: 250, einheit: 'g' },
			{ name: 'Zucker', freitext: null, menge: 1.5, einheit: 'TL' },
			{ name: 'Eier', freitext: null, menge: 3, einheit: 'Stück' },
			{ name: 'Milch', freitext: null, menge: 500, einheit: 'ml' },
			{ name: 'Zwiebel', freitext: null, menge: 1, einheit: 'Stück' },
			{ name: null, freitext: 'Salz und Pfeffer', menge: null, einheit: null },
			{ name: null, freitext: 'etwas Öl zum Braten', menge: null, einheit: null }
		]);

		const [bild] = await db.select().from(rezeptBild).where(eq(rezeptBild.rezeptId, id));
		expect(bild.typ).toBe('image/webp');
	});

	it('dieselbe Adresse ein zweites Mal führt zum vorhandenen Rezept', async () => {
		const erst = await rezept_uebernehmen(url, undefined, holer, bildholer);
		const zweit = await rezept_uebernehmen(url, undefined, async () => {
			throw new Error('darf nicht geholt werden');
		});
		expect(zweit).toEqual({ id: erst.id, neu: false });
	});

	it('ohne Bild geht es auch', async () => {
		const { id } = await rezept_uebernehmen(url, undefined, holer, async () => null);
		expect(await db.select().from(rezeptBild).where(eq(rezeptBild.rezeptId, id))).toHaveLength(0);
	});
});

describe('Einheiten aus Rezepten', () => {
	it('versteht Msp., Pck. und Päckchen', async () => {
		const { eingabe_zerlegen } = await import('#lib/eingabe');
		expect(eingabe_zerlegen('1 Msp. Backpulver')).toEqual({ menge: 1, einheit: 'Msp.', name: 'Backpulver' });
		expect(eingabe_zerlegen('1 Pck. Vanillezucker')).toEqual({ menge: 1, einheit: 'Packung', name: 'Vanillezucker' });
		expect(eingabe_zerlegen('2 Päckchen Hefe')).toEqual({ menge: 2, einheit: 'Packung', name: 'Hefe' });
	});
});
