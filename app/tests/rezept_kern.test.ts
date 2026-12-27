/**
 * Der Kern des Rezepteditors ohne Datenbank (2026-12-23): Dokument
 * prüfen, Portionen umrechnen, Zeitplan, Sätze bauen und lesen.
 */
import { describe, expect, it } from 'vitest';
import { DokumentFehler, dokument_pruefen, neue_zutat, neuer_schritt } from '#lib/rezept_dokument';
import { naechste_uhrzeit } from '#lib/essenszeit';
import { faktor_nach_zutat, menge_umrechnen, satz_umrechnen, satz_zurueckrechnen, text_umrechnen, zutat_umrechnen } from '#lib/portionen';
import { zeitplan, type Planschritt } from '#lib/zeitplan';
import { satz_bauen, verb_finden } from '#lib/verben';
import { endet_in_zutat, satz_lesen } from '#lib/satz_lesen';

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
	it.each([
		'Je 100 g Teig abwiegen.',
		'Aus dem Teig 12 Kugeln zu 80 g formen.',
		'Kugeln von etwa 60 g abstechen.',
		'Teigkugeln zu 30 g formen.',
		'Hackbällchen von 40 g rollen.',
		'Förmchen von 150 ml füllen.',
		'Zu Pizzen von 250 g formen.',
		'In Teigstücke zu 60 g teilen.',
		'4 Steaks zu 200 g braten.',
		'Gläser zu 200 ml füllen.',
		'125 g Nudeln pro Person kochen.',
		'Alles in einem 5 l Topf erhitzen.',
		'Den 1 l-Messbecher füllen.'
	])('lässt eine Größe stehen: %s', (satz) => expect(text_umrechnen(satz, 2)).toBe(satz));
	it.each([
		['Die Butter zu 200 g Mehl geben.', 'Die Butter zu 400 g Mehl geben.'],
		['Bis zu 200 ml Wasser angießen.', 'Bis zu 400 ml Wasser angießen.'],
		['200 g Mehl je nach Bedarf.', '400 g Mehl je nach Bedarf.'],
		['Die Brühe von 500 ml auf 250 ml einkochen.', 'Die Brühe von 1000 ml auf 500 ml einkochen.'],
		['Mit Brühe zu 1 l auffüllen.', 'Mit Brühe zu 2 l auffüllen.'],
		['200 ml Brühe zu 1 l auffüllen.', '400 ml Brühe zu 2 l auffüllen.'],
		['Einen Braten von 1,5 kg salzen.', 'Einen Braten von 3 kg salzen.'],
		['Die Soße von 1 l bis auf 500 ml einkochen.', 'Die Soße von 2 l bis auf 1000 ml einkochen.'],
		['Den Zucker zu 100 g und 50 g aufteilen.', 'Den Zucker zu 200 g und 100 g aufteilen.'],
		['1 Soße von 1 l auf etwa 500 ml reduzieren.', '1 Soße von 2 l auf etwa 1000 ml reduzieren.'],
		['200 ml Kochsahne in die Form.', '400 ml Kochsahne in die Form.']
	])('hält eine Menge nicht für eine Größe: %s', (satz, soll) => expect(text_umrechnen(satz, 2)).toBe(soll));
	it('rechnet Gezähltes mit, wenn die Zutaten des Schritts genau das sagen', () => {
		const eier = [{ name: 'Eier', menge: 3, einheit: 'Stück' }];
		expect(text_umrechnen('3 Eier und 1 Prise Salz.', 2, [], eier)).toBe('6 Eier und 2 Prisen Salz.');
		expect(text_umrechnen('2 Eier trennen, 3 Minuten rühren.', 2, [], eier)).toBe('2 Eier trennen, 3 Minuten rühren.');
		expect(text_umrechnen('3 Eier.', 2)).toBe('3 Eier.');
		expect(text_umrechnen('2 Eier trennen, 1 Ei verquirlen.', 2, [], eier)).toBe('4 Eier trennen, 2 Eier verquirlen.');
		expect(text_umrechnen('1 Ei trennen.', 3, [], [{ name: 'Eier', menge: 1, einheit: null }])).toBe('3 Eier trennen.');
	});
	it('rechnet den Satz eines Schritts passend zu seinen Zeilen um, hin und zurück', () => {
		const zeile = (name: string, menge: number, einheit: string | null = null, skaliert = true) => neue_zutat({ name, menge, einheit, skaliert });
		const rechnen = (text: string, faktor: number, ...zutaten: ReturnType<typeof zeile>[]) => satz_umrechnen({ text, zutaten }, faktor, zutaten);
		expect(rechnen('2 Eier trennen, 1 Ei verquirlen', 2, zeile('Eier', 3))).toBe('4 Eier trennen, 2 Eier verquirlen');
		// Rechnet die Zutat nicht mit, bleibt jede Menge davon stehen, auch ein Teil.
		const fest = '100 g Zucker schlagen, 50 g Zucker darüberstreuen, davon 20 g Zucker aufheben';
		expect(rechnen(fest, 2, zeile('Zucker', 150, 'g', false))).toBe(fest);
		expect(rechnen('500 g Mehl kneten, mit 20 g Mehl bestäuben', 2, zeile('Mehl', 500, 'g'), zeile('Mehl', 20, 'g', false))).toBe('1000 g Mehl kneten, mit 20 g Mehl bestäuben');
		// Was nur an einem anderen Schritt fest ist, gilt hier nicht.
		expect(satz_umrechnen({ text: '50 g Zucker aufstreuen', zutaten: [zeile('Zucker', 50, 'g')] }, 2, [zeile('Zucker', 50, 'g'), zeile('Zucker', 50, 'g', false)])).toBe('100 g Zucker aufstreuen');
	});
	it.each<[string, number, string, string, string, [string, number, string | null]]>([
		// Satz im Rezept, Faktor, gekocht nach, daraus gemacht, zurück im Rezept, die Zeile beim Kochen.
		['3 Eier trennen', 0.75, '2,5 Eier trennen', '2,5 Eier trennen und salzen', '3 Eier trennen und salzen', ['Eier', 2.5, null]],
		['1,5 l Milch erwärmen', 0.75, '1,13 l Milch erwärmen', '1,13 l Milch langsam erwärmen', '1,5 l Milch langsam erwärmen', ['Milch', 1.125, 'l']],
		['4 Eier aufschlagen, davon 1 Ei aufheben', 0.25, '1 Eier aufschlagen, davon 1 Ei aufheben', '1 Eier aufschlagen, davon 1 Ei kalt stellen', '4 Eier aufschlagen, davon 1 Ei kalt stellen', ['Eier', 1, null]],
		// Neues wird gerechnet, der Rest bleibt.
		['100 g Zucker schlagen, 50 g Zucker darüber', 2, '200 g Zucker schlagen, 100 g Zucker darüber', '240 g Zucker schlagen, 100 g Zucker darüber', '120 g Zucker schlagen, 50 g Zucker darüber', ['Zucker', 340, 'g']],
		['2 Eier trennen, 1 Ei verquirlen', 2, '4 Eier trennen, 2 Eier verquirlen', '6 Eier trennen, 2 Eier verquirlen', '3 Eier trennen, 1 Ei verquirlen', ['Eier', 8, null]],
		// Auch das Hauptwort hinter der Eigenschaft, und zwei vertauschte Teile.
		['3 rote Zwiebeln würfeln, 1 rote Zwiebel in Ringe', 2, '6 rote Zwiebeln würfeln, 2 rote Zwiebeln in Ringe', '6 rote Zwiebeln fein würfeln, 2 rote Zwiebeln in Ringe', '3 rote Zwiebeln fein würfeln, 1 rote Zwiebel in Ringe', ['rote Zwiebeln', 8, null]],
		['3 rote Zwiebeln würfeln, 1 rote Zwiebel in Ringe', 2, '6 rote Zwiebeln würfeln, 2 rote Zwiebeln in Ringe', '6 rote Zwiebeln würfeln, 2 rote Paprika in Ringe', '3 rote Zwiebeln würfeln, 1 rote Paprika in Ringe', ['rote Zwiebeln', 6, null]],
		['1,5 l Milch aufkochen, 3 l Milch kühlen', 0.75, '1,13 l Milch aufkochen, 2,25 l Milch kühlen', '2,25 l Milch kühlen, 1,13 l Milch aufkochen', '3 l Milch kühlen, 1,5 l Milch aufkochen', ['Milch', 3.375, 'l']]
	])('rechnet zurück, ohne zu runden: %s × %d', (damals, faktor, gerechnet, geaendert, soll, [name, menge, einheit]) => {
		const eins = neue_zutat({ name, menge: menge / faktor, einheit });
		const gekocht = neue_zutat({ name, menge, einheit });
		expect(satz_umrechnen({ text: damals, zutaten: [{ ...eins, menge: [...damals.matchAll(/\d+(?:,\d+)?/g)].slice(0, damals.includes('davon') ? 1 : 9).reduce((s, [z]) => s + Number(z.replace(',', '.')), 0) }] }, faktor, [])).toBe(gerechnet);
		expect(satz_zurueckrechnen({ text: geaendert, zutaten: [gekocht] }, 1 / faktor, [], gerechnet, damals)).toBe(soll);
	});
});

describe('Essenszeit', () => {
	const um = (d: string) => new Date(d).getTime();
	it('ist die nächste Gelegenheit, knapp vorbei zählt noch als heute', () => {
		expect(naechste_uhrzeit('19:00', um('2026-12-27T17:30:10'))).toBe(um('2026-12-27T19:00:00'));
		expect(naechste_uhrzeit('19:00', um('2026-12-27T19:10:00'))).toBe(um('2026-12-27T19:00:00'));
		expect(naechste_uhrzeit('19:00', um('2026-12-27T22:30:00'))).toBe(um('2026-12-28T19:00:00'));
		expect(naechste_uhrzeit('00:30', um('2026-12-31T23:30:00'))).toBe(um('2027-01-01T00:30:00'));
	});
	it('stimmt auch in der Nacht der Zeitumstellung', () => {
		expect(naechste_uhrzeit('08:00', um('2027-03-27T22:00:00'))).toBe(um('2027-03-28T08:00:00'));
		expect(naechste_uhrzeit('08:00', um('2027-10-30T22:00:00'))).toBe(um('2027-10-31T08:00:00'));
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
		expect(satz_lesen('800 g Tomaten dazugeben, 45 Minuten bei kleiner Hitze köcheln.')).toMatchObject({
			text: 'Tomaten dazugeben, 45 Minuten bei kleiner Hitze köcheln.',
			zutaten: [{ name: 'Tomaten', menge: 800, einheit: 'g' }],
			stellen: [0],
			dauer_s: 45 * MIN,
			grad: null,
			hitze: 'kleine Hitze'
		});
	});
	it('sagt, wo jede Zutat im neuen Satz steht', () => {
		const g = satz_lesen('mit 2 gehäuften EL Mehl, 250g rote Linsen und 1 Ei in 2 EL Öl braten');
		expect(g.stellen.map((wo) => g.text.slice(wo).match(/^\S+/)![0])).toEqual(['Mehl,', 'rote', 'Ei', 'Öl']);
		// Und im Satz, wie er dasteht, von wo bis wo die Menge.
		expect(g.bereiche.map(([von, bis]) => g.roh.slice(von, bis))).toEqual(['2 gehäuften EL ', '250g ', '1 ', '2 EL ']);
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
	it('hält auch abgekürzte Zeiten nicht für Zutaten', () => {
		for (const t of ['10 min Zwiebeln anbraten', 'Nach 5 Min. Brühe zugießen', '2 Std. Teig ruhen lassen', '1 h Teig ruhen lassen', '10 sek Knoblauch anrösten'])
			expect(satz_lesen(t), t).toMatchObject({ text: t, zutaten: [] });
	});
	it.each([
		['2 gehäufte EL Mehl einrühren', 'Mehl einrühren', 'Mehl', 2, 'EL'],
		['1 gestr. TL Salz zugeben', 'Salz zugeben', 'Salz', 1, 'TL'],
		['1 kleine Dose Tomaten zugeben', 'Tomaten zugeben', 'Tomaten', 1, 'Dose'],
		['1 großer Bund glatte Petersilie hacken', 'Glatte Petersilie hacken', 'glatte Petersilie', 1, 'Bund'],
		['1/2 Würfel Hefe zerbröseln', 'Hefe zerbröseln', 'Hefe', 0.5, 'Würfel'],
		['6 Blatt Gelatine einweichen', 'Gelatine einweichen', 'Gelatine', 6, 'Blatt'],
		['10 Blätter Basilikum zupfen', 'Basilikum zupfen', 'Basilikum', 10, 'Blatt'],
		['1 gute Prise Salz dazu', 'Salz dazu', 'Salz', 1, 'Prise'],
		['3 Eier Größe M trennen', 'Eier Größe M trennen', 'Eier', 3, null]
	])('findet hinter dem Maß die Zutat: %s', (satz, text, name, menge, einheit) => {
		expect(satz_lesen(satz)).toMatchObject({ text, zutaten: [{ name, menge, einheit }] });
	});
	it('lässt den Satz, wie er ist, wo die Menge nicht eindeutig ist', () => {
		for (const t of ['1 Klecks Schmand zugeben', '2 oder 3 Tomaten schneiden', '3 - 4 Tomaten schneiden', '2 x 400 g Tomaten zugeben', 'Auf Stufe 6 Zwiebeln anbraten'])
			expect(satz_lesen(t), t).toMatchObject({ text: t, zutaten: [] });
	});
	it.each([
		['250 g Mehl, 125 g Butter, 1 Ei. Alles rasch verkneten.', 'Mehl, Butter, Ei. Alles rasch verkneten.', [['Mehl', 250, 'g'], ['Butter', 125, 'g'], ['Ei', 1, null]]],
		['1 Pck. Vanillezucker und 250 gr. Mehl', 'Vanillezucker und Mehl', [['Vanillezucker', 1, 'Packung'], ['Mehl', 250, 'g']]],
		['2 Eßlöffel Zucker mit 1/8 l Wasser aufkochen', 'Zucker mit Wasser aufkochen', [['Zucker', 2, 'EL'], ['Wasser', 0.125, 'l']]],
		['500 g Magerquark (oder 250 g Skyr) verrühren', 'Magerquark (oder 250 g Skyr) verrühren', [['Magerquark', 500, 'g']]],
		['Daraus 8 Frikadellen formen', 'Daraus 8 Frikadellen formen', []],
		['Eine 26er Form fetten', 'Eine 26er Form fetten', []],
		['1 Nacht in 1 l Wasser einweichen', '1 Nacht in Wasser einweichen', [['Wasser', 1, 'l']]],
		['1 weiteres Ei dazugeben', '1 weiteres Ei dazugeben', []]
	] as [string, string, [string, number, string | null][]][])('liest „%s“', (satz, text, zutaten) => {
		const g = satz_lesen(satz);
		expect([g.text, g.zutaten.map((z) => [z.name, z.menge, z.einheit])]).toEqual([text, zutaten]);
	});
	it('weiß, wann der Text mitten in einer Zutat endet', () => {
		expect(endet_in_zutat('500 g Zuck')).toBe(true);
		expect(endet_in_zutat('500 g Zucker ')).toBe(false);
		expect(endet_in_zutat('500 g Zucker auflösen')).toBe(false);
	});
});
