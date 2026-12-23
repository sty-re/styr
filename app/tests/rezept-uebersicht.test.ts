/** Rezepte: „Alles da“ und „Fast alles da“ (2026-12-13). */
import { beforeEach, describe, expect, it } from 'vitest';
import { abschnitte_bilden, plan_text, zu_lesen, zutaten_text } from '#lib/rezept_uebersicht';
import { leeren } from './hilfe';
import { load } from '../src/routes/rezepte/+page.server';
import { neues_dokument } from '#lib/rezept_dokument';
import { rezept_anlegen } from '#lib/server/rezept_dokument';

const HEUTE = '2026-12-13';
const rezept = (id: string, mehr = {}) => ({ id, zutaten: 3, hatBild: false, zuletzt: null, demnaechst: null, ...mehr });
const kochbar = (id: string, fehlt: string[], unklar: string[] = []) => ({
	rezeptId: id,
	titel: id,
	machbar: fehlt.length === 0,
	fehlt: fehlt.map((name) => ({ name })),
	unklar: unklar.map((name) => ({ name }))
});

describe('Abschnitte', () => {
	it('trennt, was sofort geht, von dem, wo höchstens zwei Zutaten fehlen', () => {
		const a = abschnitte_bilden(
			[kochbar('Rührei', []), kochbar('Frikadellen', ['Brot']), kochbar('Dal', ['Linsen', 'Zwiebeln']), kochbar('Lasagne', ['a', 'b', 'c'])],
			['Rührei', 'Frikadellen', 'Dal', 'Lasagne'].map((id) => rezept(id)),
			HEUTE
		);
		expect(a.map((x) => [x.titel, x.zeilen.map((z) => z.id)])).toEqual([
			['Alles da', ['Rührei']],
			['Fast alles da', ['Frikadellen', 'Dal']]
		]);
		expect(a[1].zeilen[1]).toMatchObject({ hinweis: 'fehlt: Linsen, Zwiebeln', fehlt: true });
	});

	it('sagt unter „Alles da“, was beim Aussuchen hilft', () => {
		const [a] = abschnitte_bilden(
			[kochbar('a', []), kochbar('b', []), kochbar('c', []), kochbar('d', [], ['Tomaten'])],
			[
				rezept('a', { zuletzt: '2026-11-15' }),
				rezept('b', { zuletzt: '2026-11-15', demnaechst: '2026-12-16' }),
				rezept('c', { hatBild: true }),
				rezept('d', { zuletzt: '2026-11-15' })
			],
			HEUTE
		);
		expect(a.zeilen.map((z) => z.hinweis)).toEqual([
			'vor 4 Wochen gekocht',
			'geplant am 16.12.',
			'3 Zutaten',
			'Mengen prüfen: Tomaten'
		]);
		expect(a.zeilen.map((z) => z.hatBild)).toEqual([false, false, true, false]);
		expect(a.zeilen.some((z) => z.fehlt)).toBe(false);
	});

	it('lässt leere Abschnitte weg', () => {
		expect(abschnitte_bilden([], [], HEUTE)).toEqual([]);
		expect(abschnitte_bilden([kochbar('a', ['x'])], [rezept('a')], HEUTE).map((a) => a.schluessel)).toEqual(['fast']);
	});
});

describe('Texte', () => {
	it('nennt Zutaten und Plan', () => {
		expect([0, 1, 2].map(zutaten_text)).toEqual(['noch keine Zutaten', '1 Zutat', '2 Zutaten']);
		expect(plan_text(rezept('a'), HEUTE)).toBeNull();
	});
});

describe('Eingeklappt je Gerät', () => {
	it.each([
		[undefined, []],
		['', []],
		['0', []],
		['1', ['da', 'fast']], // bis 2026-12-13 ein gemeinsamer Abschnitt
		['fast', ['fast']],
		['da,quatsch,,fast', ['da', 'fast']]
	])('%s', (cookie, erwartet) => {
		expect(zu_lesen(cookie)).toEqual(erwartet);
	});
});

describe('Seite', () => {
	beforeEach(leeren);
	it('liest das Cookie, kommt ohne Rezepte und Vorrat aus und zeigt Neues als Entwurf', async () => {
		const laden = async () => (await load({ cookies: { get: () => 'fast' } } as any)) as any;
		expect(await laden()).toMatchObject({ rezepte: [], abschnitte: [], zu: ['fast'] });
		await rezept_anlegen(neues_dokument('Reste'), { wer: null, entwurf: true });
		expect(await laden()).toMatchObject({ rezepte: [], entwuerfe: [{ titel: 'Reste' }], abschnitte: [] });
	});
});
