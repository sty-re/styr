/**
 * Was bald abläuft (2026-12-18, styr-intern #86): Rechnung (lib/bald.ts),
 * Kochvorschläge (kochbar.ts, rezept_uebersicht.ts), Essensplan
 * (`ablauf_hinweise()`) und Morgenmitteilung (morgen.ts).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db';
import { benutzer, essensplan, lebensmittel, rezept, rezeptZutat, vorrat, vorratCharge } from '#lib/server/db/schema';
import { ablauf_vor, als_jetzt, bald_je_lebensmittel, bis_wann, morgen_bald, verbraucht_text, type Packung } from '#lib/bald';
import { kochbare_rezepte } from '#lib/server/kochbar';
import { ablauf_hinweise } from '#lib/server/essensplan';
import { mitteilung_bauen, morgen_pruefen } from '#lib/server/morgen';
import { abschnitte_bilden } from '#lib/rezept_uebersicht';
import type { Mitteilung } from '#lib/server/push';
import { leeren } from './hilfe';

// Freitag, 18.12.2026, wie im Entwurf.
const HEUTE = '2026-12-18';
const JETZT = als_jetzt(HEUTE);
const tag = (d: string) => new Date(`${d}T00:00:00Z`);

const packung = (name: string, bis: string, mehr: Partial<Packung> = {}): Packung => ({
	lebensmittelId: name,
	name,
	einheit: 'g',
	menge: 100,
	bis: tag(bis),
	art: null,
	nurMonat: false,
	...mehr
});

describe('Rechnung (rein)', () => {
	it('sagt, wann: heute, bis morgen, Wochentag, Datum, Monatsende', () => {
		expect(bis_wann(packung('a', '2026-12-18'), JETZT)).toBe('heute');
		expect(bis_wann(packung('a', '2026-12-19'), JETZT)).toBe('bis morgen');
		expect(bis_wann(packung('a', '2026-12-20'), JETZT)).toBe('bis So');
		expect(bis_wann(packung('a', '2026-12-28'), JETZT)).toBe('bis 28.12.');
		expect(bis_wann(packung('a', '2026-12-31', { nurMonat: true }), JETZT)).toBe('bis Ende Dezember');
	});

	it('bald heißt heute bis in drei Tagen, je Lebensmittel die früheste, nichts Abgelaufenes', () => {
		const je = bald_je_lebensmittel(
			[
				packung('Sahne', '2026-12-24'),
				packung('Quark', '2026-12-20'),
				packung('Quark', '2026-12-19'),
				packung('Brot', '2026-12-13'),
				packung('Lauch', '2026-12-18'),
				packung('Milch', '2026-12-21'),
				packung('Leer', '2026-12-18', { menge: 0 })
			],
			JETZT
		);
		expect([...je.keys()].sort()).toEqual(['Lauch', 'Milch', 'Quark']);
		expect(je.get('Quark')!.bis).toEqual(tag('2026-12-19'));
	});

	it('Text an der Rezeptzeile: früheste zuerst, höchstens zwei Namen', () => {
		expect(verbraucht_text([], JETZT)).toBeNull();
		expect(verbraucht_text([packung('Lauch', '2026-12-18')], JETZT)).toBe('verbraucht Lauch · heute');
		expect(verbraucht_text([packung('Sahne', '2026-12-20'), packung('Quark', '2026-12-19')], JETZT)).toBe(
			'verbraucht Quark und Sahne · bis morgen'
		);
		expect(
			verbraucht_text([packung('A', '2026-12-19'), packung('B', '2026-12-20'), packung('C', '2026-12-21')], JETZT)
		).toBe('verbraucht A, B und 1 mehr · bis morgen');
	});

	it('Morgenmitteilung: heute und morgen, Hand und Verbrauch, kein MHD aus dem Code, kein Monatsende', () => {
		expect(
			morgen_bald(
				[
					packung('Lauch', '2026-12-18'),
					packung('Quark', '2026-12-19', { art: 'verbrauch' }),
					packung('Joghurt', '2026-12-19', { art: 'mhd' }),
					packung('Mehl', '2026-12-19', { nurMonat: true }),
					packung('Sahne', '2026-12-20')
				],
				JETZT
			)
		).toEqual({ heute: ['Lauch'], morgen: ['Quark'] });
	});

	it('Essensplan: läuft vorher ab, aber nur wenn am Tag nicht genug Gültiges übrig ist', () => {
		const z = [{ lebensmittelId: 'Mozzarella', name: 'Mozzarella', menge: 250, einheit: 'g' }];
		const moz = packung('Mozzarella', '2026-12-20', { menge: 250 });
		expect(ablauf_vor(z, '2026-12-23', [moz], [], JETZT)).toBe('Mozzarella läuft vorher ab · bis So');
		// Am Ablauftag selbst gilt sie noch.
		expect(ablauf_vor(z, '2026-12-20', [moz], [], JETZT)).toBeNull();
		// Eine Packung ohne Datum reicht.
		expect(ablauf_vor(z, '2026-12-23', [moz], [{ lebensmittelId: 'Mozzarella', einheit: 'g', menge: 250 }], JETZT)).toBeNull();
		// Eine spätere reicht nicht ganz.
		expect(ablauf_vor(z, '2026-12-23', [moz, packung('Mozzarella', '2026-12-30', { menge: 125 })], [], JETZT)).not.toBeNull();
		// Andere Einheit zählt nicht (Styr rechnet nicht um).
		expect(ablauf_vor(z, '2026-12-23', [packung('Mozzarella', '2026-12-20', { einheit: 'Packung', menge: 2 })], [], JETZT)).toBeNull();
		// Vergangene Tage bekommen keinen Hinweis.
		expect(ablauf_vor(z, '2026-12-17', [moz], [], JETZT)).toBeNull();
	});

	it('Essensplan: schon Vorbeies im Wortlaut der Vorratsseite', () => {
		const z = [{ lebensmittelId: 'Paprika', name: 'Paprika', menge: 2, einheit: 'Stück' }];
		const p = packung('Paprika', '2026-12-16', { einheit: 'Stück', menge: 2 });
		expect(ablauf_vor(z, '2026-12-22', [p], [], JETZT)).toBe('Paprika: MHD seit 2 Tagen über');
	});

	it('Morgenmitteilung: Zeile unter dem Essen, ohne Essen eigener Titel', () => {
		expect(mitteilung_bauen(['Lasagne'], [], true, { heute: ['Lauch'], morgen: ['Quark'] })).toMatchObject({
			titel: 'Heute: Lasagne',
			text: 'Alles da.\nBald verbrauchen: Lauch (heute), Quark (morgen)',
			pfad: '/heute'
		});
		expect(mitteilung_bauen([], [], false, { heute: ['Fruchtzwerge', 'Mozzarella', 'Clementinen', 'Würstchen'], morgen: [] })).toEqual({
			titel: 'Heute verbrauchen: Fruchtzwerge, Mozzarella, Clementinen und 1 mehr',
			text: undefined,
			pfad: '/vorrat',
			marke: 'styr-morgen'
		});
		expect(mitteilung_bauen([], [], false, { heute: ['Lauch'], morgen: ['Quark'] })).toMatchObject({
			titel: 'Heute verbrauchen: Lauch',
			text: 'Morgen: Quark'
		});
		expect(mitteilung_bauen([], [], false, { heute: [], morgen: ['Quark'] })!.titel).toBe('Morgen verbrauchen: Quark');
		expect(mitteilung_bauen([], [], false, { heute: [], morgen: [] })).toBeNull();
	});
});

describe('Mit Datenbank', () => {
	beforeEach(leeren);

	async function ding(name: string, menge: number, einheit: string, bis: string | null) {
		const [l] = await db.insert(lebensmittel).values({ name, standardEinheit: einheit }).returning();
		const [v] = await db.insert(vorrat).values({ lebensmittelId: l.id, menge, einheit }).returning();
		await db.insert(vorratCharge).values({ vorratId: v.id, menge, haltbarBis: bis ? tag(bis) : null });
		return l;
	}
	async function rezept_mit(titel: string, zutaten: { id: string; menge: number; einheit: string }[]) {
		const [r] = await db.insert(rezept).values({ titel }).returning();
		for (const z of zutaten) await db.insert(rezeptZutat).values({ rezeptId: r.id, lebensmittelId: z.id, menge: z.menge, einheit: z.einheit });
		return r;
	}

	it('Kochvorschläge: wer bald Ablaufendes verbraucht, steht in seinem Abschnitt vorn', async () => {
		const kartoffeln = await ding('Kartoffeln', 1000, 'g', null);
		const lauch = await ding('Lauch', 1, 'Stück', '2026-12-18');
		const quark = await ding('Quark', 500, 'g', '2026-12-19');
		const sahne = await ding('Sahne', 400, 'ml', '2026-12-24');
		await rezept_mit('Apfel-Ofenkartoffeln', [{ id: kartoffeln.id, menge: 500, einheit: 'g' }]);
		await rezept_mit('Kartoffelsuppe', [
			{ id: kartoffeln.id, menge: 500, einheit: 'g' },
			{ id: lauch.id, menge: 1, einheit: 'Stück' },
			{ id: sahne.id, menge: 200, einheit: 'ml' }
		]);
		await rezept_mit('Ofenkartoffeln mit Kräuterquark', [
			{ id: kartoffeln.id, menge: 500, einheit: 'g' },
			{ id: quark.id, menge: 250, einheit: 'g' }
		]);
		const k = await kochbare_rezepte(JETZT);
		expect(k.map((x) => x.titel)).toEqual(['Kartoffelsuppe', 'Ofenkartoffeln mit Kräuterquark', 'Apfel-Ofenkartoffeln']);
		expect(k[0].bald.map((p) => p.name)).toEqual(['Lauch']); // Sahne erst am 24.

		const [alles_da] = abschnitte_bilden(k, [], HEUTE, JETZT);
		expect(alles_da.zeilen.map((z) => [z.bald, z.hinweis])).toEqual([
			['verbraucht Lauch · heute', ''],
			['verbraucht Quark · bis morgen', ''],
			[null, 'noch keine Zutaten']
		]);
	});

	it('Essensplan: Hinweis je Eintrag, nur wo es nicht reicht', async () => {
		const moz = await ding('Mozzarella', 250, 'g', '2026-12-20');
		const mehl = await ding('Mehl', 1000, 'g', null);
		const pizza = await rezept_mit('Pizza vom Blech', [
			{ id: moz.id, menge: 250, einheit: 'g' },
			{ id: mehl.id, menge: 500, einheit: 'g' }
		]);
		const [frueh] = await db.insert(essensplan).values({ datum: '2026-12-19', rezeptId: pizza.id }).returning();
		const [spaet] = await db.insert(essensplan).values({ datum: '2026-12-23', rezeptId: pizza.id }).returning();
		const [frei] = await db.insert(essensplan).values({ datum: '2026-12-23', freitext: 'Reste' }).returning();
		const h = await ablauf_hinweise([frueh, spaet, frei], JETZT);
		expect(h).toEqual({ [spaet.id]: 'Mozzarella läuft vorher ab · bis So' });
	});

	it('Morgenmitteilung kommt auch ohne Essen, wenn heute etwas abläuft', async () => {
		await ding('Lauch', 1, 'Stück', '2026-12-18');
		await db.insert(benutzer).values({ oidcSub: 'sub-ben', benutzername: 'ben', anzeigename: 'Ben', meldenMorgens: true, morgensUm: '07:00' });
		const gesendet: Mitteilung[] = [];
		await morgen_pruefen(new Date('2026-12-18T07:00:00+01:00'), async (_, m) => {
			gesendet.push(m);
			return 1;
		});
		expect(gesendet).toEqual([{ titel: 'Heute verbrauchen: Lauch', text: undefined, pfad: '/vorrat', marke: 'styr-morgen' }]);
	});

	it('ohne Essen und ohne Ablaufendes kommt weiter nichts', async () => {
		await ding('Sahne', 400, 'ml', '2026-12-24');
		await db.insert(benutzer).values({ oidcSub: 'sub-ben', benutzername: 'ben', anzeigename: 'Ben', meldenMorgens: true, morgensUm: '07:00' });
		expect(await morgen_pruefen(new Date('2026-12-18T07:00:00+01:00'), async () => 1)).toEqual([]);
	});
});

describe('Zeilen ohne passende Chargen', () => {
	beforeEach(leeren);

	it('zählen wie nach angleichen(): ganze Zeile mit ihrem Datum, Rest ohne Datum', async () => {
		const { packungen_lesen } = await import('#lib/server/bald');
		const [milch] = await db.insert(lebensmittel).values({ name: 'Milch' }).returning();
		await db.insert(vorrat).values({ lebensmittelId: milch.id, menge: 1, einheit: 'l', haltbarBis: tag('2026-12-19') });
		const [quark] = await db.insert(lebensmittel).values({ name: 'Quark' }).returning();
		const [v] = await db.insert(vorrat).values({ lebensmittelId: quark.id, menge: 750, einheit: 'g' }).returning();
		await db.insert(vorratCharge).values({ vorratId: v.id, menge: 500, haltbarBis: tag('2026-12-20') });
		const p = await packungen_lesen();
		expect(p.mit_datum.map((x) => [x.name, x.menge])).toEqual(
			expect.arrayContaining([
				['Milch', 1],
				['Quark', 500]
			])
		);
		expect(p.ohne_datum).toEqual([{ lebensmittelId: quark.id, einheit: 'g', menge: 250 }]);
	});
});
