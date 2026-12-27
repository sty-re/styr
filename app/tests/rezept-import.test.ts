/**
 * Rezept aus einer Webseite (lib/rezept_lesen.ts, lib/server/rezept_import.ts, 2026-12-04).
 * Ohne Netz: Die Seiten sind nachgebaut, das Holen wird ersetzt.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { rezeptbild_lesen } from '#lib/server/rezepte';
import { lebensmittel, rezept, rezeptZutat } from '#lib/server/db/schema';
import { dauer_lesen, portionen_lesen, rezept_aus_html, zutat_vorbereiten } from '#lib/rezept_lesen';
import { html_lesen, ist_adresse, rezept_uebernehmen } from '#lib/server/rezept_import';
import { dokument_lesen } from '#lib/server/rezept_dokument';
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
		['Butter (zum Backen)', 'Butter', false],
		['1 bis 2 EL Öl', '2 EL Öl', false],
		['2 Zehe/n Knoblauch', '2 Zehe Knoblauch', false],
		['1 Dose/n Kidneybohnen', '1 Dose Kidneybohnen', false],
		['1 kl. Dose/n Mais', '1 Dose Mais', false],
		['2 m.-große Zwiebel(n)', '2 Zwiebel', false],
		['200 gr. Mehl', '200 gr. Mehl', false],
		['Salz/Pfeffer', 'Salz/Pfeffer', true]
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

		const bild = await rezeptbild_lesen(id);
		expect(bild?.typ).toBe('image/webp');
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
		expect(await rezeptbild_lesen(id)).toBeNull();
	});
});

describe('Seiten, mit denen etwas nicht stimmt', () => {
	const url = new URL('https://koch.example/rezept/2');
	const uebernehmen = async (r: Record<string, unknown>) => {
		const e = await rezept_uebernehmen(url, undefined, async () => rezept_aus_html(seite({ '@type': 'Recipe', name: 'Kuchen', ...r }), url.href)!, async () => null);
		return { ...e, d: (await dokument_lesen(e.id))!.dokument };
	};
	it('übernimmt, was geht, wenn ein Eintrag kaputt ist', async () => {
		const lang = 'Butter und Zucker schaumig rühren, '.repeat(62);
		const { d, fehlt } = await uebernehmen({
			name: 'Kuchen &#99999999;&#0; &constructor; gut\u0000',
			recipeIngredient: ['99999999 g Mehl', '1/0 TL Salz', '3 Eier'],
			recipeInstructions: [{ text: `${lang}fertig.` }, { text: 'Bei <180 Grad 40 Minuten backen.' }, { text: Array(20).fill('47 Stunden ruhen').join(', ') }]
		});
		expect(d.titel).toBe('Kuchen &constructor; gut');
		expect([...d.schritte.flatMap((s) => s.zutaten), ...d.zutaten].map((z) => [z.menge, z.name])).toEqual([[null, 'Mehl'], [null, '1/0 TL Salz'], [3, 'Eier']]);
		// Der zu lange Satz geht in zweien weiter, und kein Wort fehlt.
		expect(d.schritte).toHaveLength(4);
		expect(d.schritte.every((s) => s.text.length <= 2000)).toBe(true);
		expect(`${d.schritte[0].text} ${d.schritte[1].text}`).toBe(`${lang}fertig.`);
		expect(d.schritte[2].text).toBe('Bei <180 Grad 40 Minuten backen.');
		expect(fehlt).toBeUndefined();
	});
	it('sagt, was nicht mehr hineinpasst', async () => {
		const { d, fehlt } = await uebernehmen({
			recipeIngredient: Array.from({ length: 320 }, (_, i) => `${i + 1} g Gewürz${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`),
			recipeInstructions: Array.from({ length: 230 }, (_, i) => ({ text: `Handgriff ${i} machen.` }))
		});
		expect([d.zutaten.length, d.schritte.length]).toEqual([300, 200]);
		expect(fehlt).toBe('Übernommen sind 300 von 320 Zutaten. Übernommen sind die ersten 200 Schritte.');
	});
	it('legt ein Rezept an, wenn zwei denselben Link zugleich einfügen', async () => {
		let los = () => {};
		const beide = new Promise<void>((r) => (los = r));
		let da = 0;
		const holer = async () => {
			if (++da === 2) los();
			await beide;
			return rezept_aus_html(seite(pfannkuchen), url.href)!;
		};
		const e = await Promise.all([1, 2].map(() => rezept_uebernehmen(url, undefined, holer, async () => null)));
		expect(await db.select().from(rezept)).toHaveLength(1);
		expect(e[0].id).toBe(e[1].id);
		expect(e.map((x) => x.neu).sort()).toEqual([false, true]);
	});
	it('liest auch Seiten, die kein UTF-8 sind', () => {
		const alt = Buffer.from('Käsespätzle', 'latin1');
		expect(html_lesen(alt, 'text/html; charset=ISO-8859-1')).toBe('Käsespätzle');
		expect(html_lesen(Buffer.from('<meta charset="iso-8859-1">Käse', 'latin1'), 'text/html')).toContain('Käse');
		expect(html_lesen(alt, 'text/html')).toBe('Käsespätzle');
		// Der Server nennt den falschen, oder einen, den es nicht gibt.
		expect(html_lesen(Buffer.from('Käsespätzle 🧀'), 'text/html; charset=ISO-8859-1')).toBe('Käsespätzle 🧀');
		expect(html_lesen(alt, 'text/html; charset=unsinn')).toBe('Käsespätzle');
	});
	it('findet das Rezept auch hinter einem Skript in einem Kommentar', () => {
		const ld = '<script type="application/ld+json">{"@type":"Recipe","name":"Käsekuchen"}</script>';
		for (const davor of ['<!-->', '<!-- <script> -->', '<!--[if IE]><script src="a.js"><![endif]-->', '<!-- ohne Ende ', '<script>var a = "<!--";</script>', ''])
			expect(rezept_aus_html(`<html>${davor}${ld}</html>`, url.href)?.titel).toBe('Käsekuchen');
	});
	const MB4 = 4 * 1024 * 1024;
	const viel = (t: string, davor = '', danach = '') => `${davor}${t.repeat(Math.floor((MB4 - davor.length - danach.length) / t.length))}${danach}`;
	const im_titel = (t: string) => viel(t, '<script type="application/ld+json">{"@type":"Recipe","name":"a', '"}</script>');
	const im_text = (t: string) => viel(t, '<script type="application/ld+json">{"@type":"Recipe","name":"a","recipeIngredient":["1 Ei"],"recipeInstructions":"', '"}</script>');
	it.each([
		['„<script“ ohne Ende', viel('<script')],
		['lauter Anfänge ohne Schluss', viel('<script type="application/ld+json">')],
		['„type“ ohne Wert', viel('type ', '<script ')],
		['„<“ im Titel', im_titel('<')],
		['„<!--“ im Titel', im_titel('<!--')],
		['Entitäten im Titel', im_titel('&#x')],
		['Ziffern in einer Zutat', viel('1', '<script type="application/ld+json">{"@type":"Recipe","name":"a","recipeIngredient":["', '"]}</script>')],
		['ein Satz ohne Ende', im_text('Rühren ')],
		['lauter Punkte', im_text('1. ')],
		['Punkte am Stück', im_text('.')],
		['lauter Temperaturen', im_text('180 Grad Umluft, ')],
		['Kommentare ohne Ende', viel('<!--')],
		['Skripte in Kommentaren', viel('<!-- <script> -->')],
		['lauter Absätze', im_text('a\\n')],
		['tief verschachtelt', viel('[', '<script type="application/ld+json">{"@type":"Recipe","name":"a","recipeInstructions":')]
	])('hält den Server nicht auf, auch nicht bei 4 MB: %s', async (_, html) => {
		const beginn = performance.now();
		const g = rezept_aus_html(html, url.href);
		if (g) await rezept_uebernehmen(url, undefined, async () => g, async () => null);
		// Es sind unter 100 ms, mit einem ungünstigen Muster Minuten. Dazwischen ist Platz für einen Rechner, der nebenher anderes tut.
		expect(performance.now() - beginn).toBeLessThan(3000);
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
