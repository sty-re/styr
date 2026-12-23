/**
 * Der Kern des Rezepteditors ohne Datenbank (2026-12-23): Dokument
 * prüfen, Portionen umrechnen, Zeitplan, Sätze bauen und lesen.
 */
import { describe, expect, it } from 'vitest';
import { DokumentFehler, dokument_pruefen, neue_zutat, neuer_schritt } from '#lib/rezept_dokument';
import { faktor_nach_zutat, menge_umrechnen, text_umrechnen, zutat_umrechnen } from '#lib/portionen';
import { zeitplan, type Planschritt } from '#lib/zeitplan';
import { satz_bauen, verb_finden } from '#lib/verben';
import { satz_lesen } from '#lib/satz_lesen';

const MIN = 60;

describe('Dokument prüfen', () => {
	const dok = (teil: object) => ({ titel: 'Lasagne', portionen: 4, schritte: [], zutaten: [], ...teil });

	it('nimmt ein leeres und ein volles Rezept', () => {
		expect(dokument_pruefen({}).titel).toBe('');
		const s = neuer_schritt({ text: ' Anbraten. ', zutaten: [neue_zutat({ name: 'Öl', menge: 2, einheit: 'EL' })] });
		expect(dokument_pruefen(dok({ schritte: [s] })).schritte[0].text).toBe('Anbraten.');
	});
	it('sagt, was nicht stimmt', () => {
		expect(() => dokument_pruefen(dok({ portionen: 0 }))).toThrow(DokumentFehler);
		expect(() => dokument_pruefen(dok({ schritte: [{ ...neuer_schritt(), dauer_s: 'lang' }] }))).toThrow('Schritt 1');
		expect(() => dokument_pruefen(dok({ zutaten: [neue_zutat({ name: 'Salz', menge: NaN })] }))).toThrow('„Salz“');
	});
	it('lehnt doppelte Ids und Schritte ab, die aufeinander warten', () => {
		const a = neuer_schritt();
		expect(() => dokument_pruefen(dok({ schritte: [a, a] }))).toThrow('dieselbe Id');
		const b = neuer_schritt();
		// b wartet ohne Angabe auf a.
		expect(() => dokument_pruefen(dok({ schritte: [{ ...a, nach: [b.id] }, b] }))).toThrow('warten aufeinander');
	});
	it('vergisst Verweise auf gelöschte Schritte', () => {
		const a = neuer_schritt({ nach: [neuer_schritt().id] });
		expect(dokument_pruefen(dok({ schritte: [a] })).schritte[0].nach).toEqual([]);
	});
});

describe('Portionen', () => {
	it('rundet auf das, was man abmessen kann', () => {
		expect(menge_umrechnen(500, 'g', 1.5)).toBe(750);
		expect(menge_umrechnen(7, 'g', 0.5)).toBe(3.5);
		expect(menge_umrechnen(3, 'Stück', 0.5)).toBe(1.5);
		expect(menge_umrechnen(1, 'Stück', 0.25)).toBe(0.25);
		expect(menge_umrechnen(0.75, 'l', 2)).toBe(1.5);
	});
	it('macht aus etwas nie nichts', () => {
		expect(menge_umrechnen(1, 'TL', 0.1)).toBeGreaterThan(0);
	});
	it('lässt stehen, was nicht mitrechnet', () => {
		const z = { menge: 1, einheit: 'Stück', skaliert: false };
		expect(zutat_umrechnen(z, 3)).toBe(z);
	});
	it('rechnet nach einer Zutat', () => {
		expect(faktor_nach_zutat(750, 500)).toBe(1.5);
		expect(faktor_nach_zutat(750, null)).toBeNull();
	});
	it('rechnet Mengen im Text mit, Zeiten, Temperaturen und Stückgrößen nicht', () => {
		expect(text_umrechnen('200 ml Wasser angießen, 45 Minuten bei 180 °C.', 2)).toBe('400 ml Wasser angießen, 45 Minuten bei 180 °C.');
		expect(text_umrechnen('Mit 1½ EL Öl und 200–250 g Mehl.', 2)).toBe('Mit 3 EL Öl und 400–500 g Mehl.');
		expect(text_umrechnen('1 Prise Salz dazu.', 2)).toBe('2 Prisen Salz dazu.');
		expect(text_umrechnen('Kugeln zu je 100 g formen.', 2)).toBe('Kugeln zu je 100 g formen.');
	});
});

describe('Zeitplan', () => {
	const s = (id: string, minuten: number | null, teil: Partial<Planschritt> = {}): Planschritt => ({
		id,
		dauer_s: minuten === null ? null : minuten * MIN,
		laeuft_allein: false,
		platz: null,
		nach: null,
		...teil
	});
	const allein = { laeuft_allein: true };
	const LASAGNE = [
		s('wuerfeln', 10),
		s('braten', 8, { platz: 'herd' }),
		s('koecheln', 45, { ...allein, platz: 'herd' }),
		s('bechamel', 15, { nach: [] }),
		s('vorheizen', 15, { ...allein, platz: 'ofen', nach: [] }),
		s('schichten', 10, { nach: ['koecheln', 'bechamel'] }),
		s('backen', 40, { ...allein, platz: 'ofen', nach: ['schichten', 'vorheizen'] }),
		s('ruhen', 10, allein)
	];

	it('legt Lasagne so, dass alles zusammen fertig ist', () => {
		const p = zeitplan(LASAGNE);
		const von = Object.fromEntries(p.zeilen.map((z) => [z.id, z.von_s / MIN]));
		expect(p.gesamt_s / MIN).toBe(123);
		expect(von).toEqual({ wuerfeln: 0, braten: 10, koecheln: 18, bechamel: 48, vorheizen: 58, schichten: 63, backen: 73, ruhen: 113 });
		expect(p.selbst_s / MIN).toBe(43);
	});
	it('gibt niemandem vier Hände und dem Ofen kein zweites Fach', () => {
		const p = zeitplan([s('a', 10, { nach: [] }), s('b', 10, { nach: [] })]);
		expect(p.gesamt_s / MIN).toBe(20);
		const o = zeitplan([s('a', 30, { ...allein, platz: 'ofen', nach: [] }), s('b', 20, { ...allein, platz: 'ofen', nach: [] })]);
		expect(o.gesamt_s / MIN).toBe(50);
	});
	it('schätzt fehlende Zeiten und kommt mit nichts zurecht', () => {
		expect(zeitplan([s('a', null)]).zeilen[0]).toEqual({ id: 'a', von_s: 0, bis_s: 300, geschaetzt: true });
		expect(zeitplan([])).toEqual({ zeilen: [], gesamt_s: 0, selbst_s: 0 });
	});
});

describe('Sätze', () => {
	it('baut aus Verb und Zutaten einen Satz', () => {
		expect(satz_bauen(verb_finden('anbraten')!, ['Zwiebel', 'Öl', 'Hackfleisch'])).toBe('Zwiebel, Öl und Hackfleisch anbraten.');
		expect(satz_bauen(verb_finden('Ruhen')!, ['Teig'])).toBe('Teig ruhen lassen.');
		expect(satz_bauen(verb_finden('Mischen')!, [])).toBe('Alles mischen.');
	});
	it('zieht Zutaten mit Menge und die Zeit heraus', () => {
		expect(satz_lesen('800 g Tomaten dazugeben, 45 Minuten bei kleiner Hitze köcheln.')).toEqual({
			text: 'Tomaten dazugeben, 45 Minuten bei kleiner Hitze köcheln.',
			zutaten: [{ name: 'Tomaten', menge: 800, einheit: 'g' }],
			dauer_s: 45 * MIN,
			grad: null,
			hitze: 'kleine Hitze'
		});
	});
	it('nimmt mehrere Zutaten, Gezähltes und Eigenschaften', () => {
		expect(satz_lesen('2 Zwiebeln und 250g rote Linsen in 2 EL Olivenöl anbraten').zutaten).toEqual([
			{ name: 'Zwiebeln', menge: 2, einheit: null },
			{ name: 'rote Linsen', menge: 250, einheit: 'g' },
			{ name: 'Olivenöl', menge: 2, einheit: 'EL' }
		]);
		// Auch die kürzesten Zutaten.
		expect(satz_lesen('1 Ei in 2 EL Öl braten')).toMatchObject({ text: 'Ei in Öl braten', zutaten: [{ name: 'Ei', menge: 1, einheit: null }, { name: 'Öl', menge: 2, einheit: 'EL' }] });
		expect(satz_lesen('1 Prise Salz und ½ Bund Petersilie dazu')).toMatchObject({
			text: 'Salz und Petersilie dazu',
			zutaten: [
				{ name: 'Salz', menge: 1, einheit: 'Prise' },
				{ name: 'Petersilie', menge: 0.5, einheit: 'Bund' }
			]
		});
	});
	it('hält Zeiten, Temperaturen und Teile nicht für Zutaten', () => {
		for (const t of ['In 4 Stücke teilen.', 'Kugeln zu je 100 g Teig formen.', '10 Minuten ruhen lassen.', 'Ofen auf 180 °C Umluft vorheizen.', 'Die 2 Hälften füllen.', '20 cm Springform fetten.', 'Auf 2 Bleche verteilen.'])
			expect(satz_lesen(t), t).toMatchObject({ text: t, zutaten: [] });
		expect(satz_lesen('Ofen auf 180 °C Umluft vorheizen.')).toMatchObject({ grad: 180, hitze: 'Umluft' });
	});
});
