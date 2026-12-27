/** Freier Text wird ein Rezept, ohne Modell (lib/text_lesen.ts, lib/gelesen.ts), und was Vermerke dabei tun (lib/fraglich.ts). */
import { describe, expect, it } from 'vitest';
import { bestaetigen, fragliche_seiten, geaendertes_bestaetigen } from '#lib/fraglich';
import { abschrift_auswerten, gelesenes_einsetzen, gesprochenes_anhaengen } from '#lib/gelesen';
import { zusammenfuehren } from '#lib/rezept_abgleich';
import { schritt_aendern, zutat_setzen } from '#lib/rezept_bearbeiten';
import { dokument_pruefen, neuer_schritt, neues_dokument, type Zutatzeile } from '#lib/rezept_dokument';
import { ist_langer_text, text_lesen } from '#lib/text_lesen';

const zutat = (z: Zutatzeile) => [z.name, z.menge, z.einheit];
const kurz = (text: string) => {
	const g = text_lesen(text);
	return { titel: g.titel, portionen: g.portionen, schritte: g.schritte.map((s) => [s.text, s.zutaten.map(zutat)]), zutaten: g.zutaten.map(zutat) };
};

describe('Freier Text', () => {
	it('mit Überschriften: Name, Portionen, Zutaten, Schritte', () => {
		const g = text_lesen(`Linsensuppe

Zutaten für 4 Personen:
- 250 g rote Linsen
• 1 Zwiebel, fein gewürfelt
2 EL Öl
Salz

Zubereitung:
1. Zwiebel im Öl anbraten.
2. Linsen dazugeben und 20 Minuten köcheln lassen. Mit Salz abschmecken.`);
		expect(g).toMatchObject({ titel: 'Linsensuppe', portionen: 4, zutaten: [], fraglich: [] });
		expect(g.schritte.map((s) => [s.text, s.zutaten.map(zutat), s.dauer_s, s.laeuft_allein, s.platz])).toEqual([
			['Zwiebel im Öl anbraten.', [['Zwiebel', 1, null], ['Öl', 2, 'EL']], null, false, 'herd'],
			['Linsen dazugeben und 20 Minuten köcheln lassen.', [['Rote Linsen', 250, 'g']], 1200, true, 'herd'],
			['Mit Salz abschmecken.', [['Salz', null, null]], null, false, null]
		]);
	});

	it('ohne Überschriften: Die Liste erkennt es an den Mengen', () => {
		expect(kurz('Rührei\n3 Eier\n1 EL Butter\n\nEier verquirlen.\nIn der Butter stocken lassen.')).toEqual({
			titel: 'Rührei',
			portionen: null,
			schritte: [
				['Eier verquirlen.', [['Eier', 3, null]]],
				['In der Butter stocken lassen.', [['Butter', 1, 'EL']]]
			],
			zutaten: []
		});
	});

	it('nur Sätze: Die Mengen stehen darin, und die erste Zeile ist kein Name', () => {
		expect(kurz('2 Zwiebeln schälen\n800 g Tomaten dazugeben, 45 Minuten köcheln\nAbschmecken')).toEqual({
			titel: '',
			portionen: null,
			schritte: [
				['Zwiebeln schälen', [['Zwiebeln', 2, null]]],
				['Tomaten dazugeben, 45 Minuten köcheln', [['Tomaten', 800, 'g']]],
				['Abschmecken', []]
			],
			zutaten: []
		});
	});

	it('mehrere Zutaten in einer Zeile bleiben alle', () => {
		expect(kurz('Zutaten:\n500 g Mehl, 1,5 TL Backpulver\nSalz, Pfeffer\n1 Ei + 1 Eigelb\n1 Zwiebel, fein gewürfelt').zutaten).toEqual([
			['Mehl', 500, 'g'],
			['Backpulver', 1.5, 'TL'],
			['Salz', null, null],
			['Pfeffer', null, null],
			['Ei', 1, null],
			['Eigelb', 1, null],
			['Zwiebel', 1, null]
		]);
	});

	it('Überschrift und Inhalt in einer Zeile: Es geht nichts verloren', () => {
		expect(kurz('Suppe\nZutaten: 500 g Kartoffeln, 2 Zwiebeln\nZubereitung:\nAlles kochen.')).toEqual({
			titel: 'Suppe', portionen: null, schritte: [['Alles kochen.', []]], zutaten: [['Kartoffeln', 500, 'g'], ['Zwiebeln', 2, null]]
		});
		const lang = kurz('Suppe\n\nZutaten (für 4 Personen): 500 g mehlige Kartoffeln, geschält, 2 Zwiebeln, 1,5 l Gemüsebrühe, 200 ml Sahne, Salz.\nZubereitung: Alles kochen.');
		expect(lang).toEqual({
			titel: 'Suppe', portionen: 4, schritte: [['Alles kochen.', []]],
			zutaten: [['Mehlige Kartoffeln', 500, 'g'], ['Zwiebeln', 2, null], ['Gemüsebrühe', 1.5, 'l'], ['Sahne', 200, 'ml'], ['Salz', null, null]]
		});
		expect(kurz('Zutaten:\nFür den Teig: 200 g Mehl, 2 Eier\nZubereitung:\nKneten.').zutaten).toEqual([['Mehl', 200, 'g'], ['Eier', 2, null]]);
		expect(kurz('Suppe\nZutaten für 4 Personen:\n1 Zwiebel\nZubereitung:\nKochen.')).toMatchObject({ portionen: 4, zutaten: [['Zwiebel', 1, null]] });
	});

	it('Gewicht, Type und Sorte hinter dem Komma sind keine eigene Zutat', () => {
		expect(kurz('Zutaten:\n1 Dose Tomaten, 400 g Abtropfgewicht\n500 g Mehl, Type 405\n200 g Käse, Gouda\n2 Dosen Mais, à 285 g\n1 Zwiebel, Bio\n500 g Kartoffeln, Lauch').zutaten).toEqual([
			['Tomaten', 1, 'Dose'], ['Mehl', 500, 'g'], ['Käse', 200, 'g'], ['Mais', 2, 'Dose'], ['Zwiebel', 1, null], ['Kartoffeln', 500, 'g'], ['Lauch', null, null]
		]);
	});

	it('„In 3 Stränge teilen“ nennt keine Zutat, „in 2 EL Öl“ schon', () => {
		expect(kurz('Den Teig in 3 Stränge teilen.\nIn 2 EL Öl anbraten.\nServieren.').schritte).toEqual([
			['Den Teig in 3 Stränge teilen.', []],
			['In Öl anbraten.', [['Öl', 2, 'EL']]],
			['Servieren.', []]
		]);
		// Wohin etwas kommt, kann essbar sein. Wird danach geteilt, sind es Stücke.
		expect(kurz('Die Füllung in 4 Paprikaschoten geben.\nIn 12 Muffinförmchen füllen.\nTeig in 8 Kipferl formen.').schritte).toEqual([
			['Die Füllung in Paprikaschoten geben.', [['Paprikaschoten', 4, null]]],
			['In 12 Muffinförmchen füllen.', []],
			['Teig in 8 Kipferl formen.', []]
		]);
	});

	it('verliert nichts, was es nicht einordnen kann', () => {
		const text = 'Hallo Anna, hier das Rezept von Oma.\nSie nahm immer Schmalz.\nViele Grüße';
		expect(text_lesen(text).schritte.map((s) => s.text).join('\n')).toBe(text);
	});

	it('setzt eine Tabelle zusammen, die mit einer Zeile je Zelle ankommt', () => {
		const g = text_lesen('Pfannkuchen\n\nZutaten\n400 g\nMehl\n750 ml\nMilch\n2 Zehe/n\nKnoblauch\nSalz\n\nZubereitung\nAlles verrühren und 20 Min. ruhen lassen.');
		const zutaten = [...g.schritte.flatMap((s) => s.zutaten), ...g.zutaten].map((z) => [z.menge, z.einheit, z.name]);
		expect(zutaten).toEqual([[400, 'g', 'Mehl'], [750, 'ml', 'Milch'], [2, 'Zehe', 'Knoblauch'], [null, null, 'Salz']]);
		expect(g.schritte.map((s) => s.text)).toEqual(['Alles verrühren und 20 Min. ruhen lassen.']);
	});
	it('eine umbrochene Zeile ist noch kein Rezept', () => {
		expect(ist_langer_text('Zwiebeln\nschneiden')).toBe(false);
		const satz = 'Die Zwiebeln in feine Würfel schneiden und im Öl bei mittlerer\nhitze glasig dünsten, danach die Toma-\nten dazugeben.';
		expect(ist_langer_text(satz)).toBe(false);
		expect(text_lesen(satz).schritte).toHaveLength(1);
		expect(ist_langer_text('a\nb\nc')).toBe(true);
	});
});

const abschrift = {
	titel: 'Kuchen',
	portionen: 12,
	zutaten: [{ zeile: '100 g Butter', schritt: 0 }, { zeile: '50 g Butter', schritt: 1, fraglich: true }, { zeile: '500 g Mehl', schritt: 0 }],
	schritte: [{ text: '200 g Mehl mit der Butter kneten.' }, { text: 'Butter schmelzen.', fraglich: true }]
};

describe('Zutaten und Schritte', () => {
	it('dieselbe Zutat bleibt bei dem Schritt, dem sie zugeordnet ist, und Mengen aus Liste und Satz zählen nicht doppelt', () => {
		const g = abschrift_auswerten(abschrift);
		expect(g.schritte.map((s) => s.zutaten.map(zutat).sort())).toEqual([[['Butter', 100, 'g'], ['Mehl', 500, 'g']], [['Butter', 50, 'g']]]);
		expect(g.fraglich).toEqual([g.schritte[1].zutaten[0].id, g.schritte[1].id]);
	});
});

describe('Eine Zutat, auf mehrere Schritte verteilt', () => {
	const teilen = (zutaten: Parameters<typeof abschrift_auswerten>[0]['zutaten'], ...schritte: string[]) => {
		const g = abschrift_auswerten({ titel: 'Brot', zutaten, schritte: schritte.map((text) => ({ text })) });
		return { g, da: [...g.schritte.map((s) => s.zutaten.map(zutat)), g.zutaten.map(zutat)] };
	};

	it('500 g in der Liste, 100 g und 400 g in den Schritten sind 500 g', () => {
		for (const schritt of [0, 1, null]) expect(teilen([{ zeile: '500 g Mehl', schritt }], '100 g Mehl mit der Hefe verrühren.', '400 g Mehl unterkneten.').da).toEqual([[['Mehl', 100, 'g']], [['Mehl', 400, 'g']], []]);
		expect(teilen([{ zeile: '1 kg Mehl', schritt: 0 }], '600 g Mehl sieben.', '400 g Mehl unterkneten.').da).toEqual([[['Mehl', 600, 'g']], [['Mehl', 400, 'g']], []]);
		expect(teilen([{ zeile: '3 Zwiebeln', schritt: 0 }], '1 Zwiebel würfeln.', '2 Zwiebeln in Ringe schneiden.').da).toEqual([[['Zwiebel', 1, null]], [['Zwiebeln', 2, null]], []]);
	});
	it('„Stück“ und keine Einheit sind beim Zählen dasselbe', () => {
		for (const zeile of ['4 Stück Zwiebeln', '4 Zwiebeln']) expect(teilen([{ zeile, schritt: 0 }], '1 Zwiebel würfeln.', '3 Zwiebeln in Ringe schneiden.').da, zeile).toEqual([[['Zwiebel', 1, null]], [['Zwiebeln', 3, null]], []]);
		expect(teilen([{ zeile: '4 Zwiebeln', schritt: 0 }], '1 Stück Zwiebel würfeln.', 'Die restlichen Zwiebeln braten.').g.fraglich).toEqual([]);
	});
	it('der Rest kommt zu dem Schritt, der ihn nennt, sonst zu dem aus der Liste', () => {
		expect(teilen([{ zeile: '500 g Mehl', schritt: 0 }], '100 g Mehl mit der Hefe verrühren.', 'Das restliche Mehl unterkneten.').da).toEqual([[['Mehl', 100, 'g']], [['Mehl', 400, 'g']], []]);
		expect(teilen([{ zeile: '500 g Mehl', schritt: 0 }], 'Mehl sieben.', '100 g Mehl zum Bestäuben nehmen.').da).toEqual([[['Mehl', 400, 'g']], [['Mehl', 100, 'g']], []]);
		expect(teilen([{ zeile: '500 g Mehl' }], '100 g Mehl sieben.', 'Backen.').da).toEqual([[['Mehl', 100, 'g']], [], [['Mehl', 400, 'g']]]);
	});
	it('war die Zeile unsicher oder nennen die Schritte mehr als die Liste, soll jemand nachsehen', () => {
		const unsicher = teilen([{ zeile: '500 g Mehl', schritt: 0, fraglich: true }], '100 g Mehl sieben.', '400 g Mehl unterkneten.').g;
		expect(unsicher.fraglich).toEqual(unsicher.schritte.map((s) => s.zutaten[0].id));
		const zu_viel = teilen([{ zeile: '500 g Mehl', schritt: 0 }], '500 g Mehl sieben.', '500 g Mehl unterkneten.').g;
		expect(zu_viel.fraglich).toHaveLength(2);
	});
});

describe('In ein Rezept einsetzen', () => {
	const g = abschrift_auswerten({ ...abschrift, fraglich: ['titel', 'portionen'] });

	it('in ein leeres kommt alles, auch die Vermerke', () => {
		const d = gelesenes_einsetzen(neues_dokument(), g);
		expect(d).toMatchObject({ titel: 'Kuchen', portionen: 12 });
		expect(d.fraglich).toEqual(g.fraglich);
		expect(() => dokument_pruefen(d)).not.toThrow();
	});

	it('überschreibt nicht, was inzwischen jemand geschrieben hat', () => {
		const beginn = neues_dokument();
		const eigener = neuer_schritt({ text: 'Ofen vorheizen.' });
		const d = gelesenes_einsetzen({ ...beginn, titel: 'Omas Kuchen', portionen: 8, schritte: [eigener] }, g, { beginn });
		expect(d).toMatchObject({ titel: 'Omas Kuchen', portionen: 8 });
		expect(d.schritte[0]).toBe(eigener);
		expect(d.schritte).toHaveLength(3);
		expect(d.fraglich).toEqual(g.fraglich.slice(2));
	});
});

describe('Gesprochenes', () => {
	it('hängt sich an den Satz, und nur das Neue wird ausgewertet', () => {
		const s = neuer_schritt({ text: '100 g vom Mehl einrühren' });
		const d = gesprochenes_anhaengen({ ...neues_dokument(), schritte: [s] }, s.id, 0, '800 Gramm Tomaten dazugeben, 45 Minuten köcheln.');
		expect(d.schritte[0]).toMatchObject({ text: '100 g vom Mehl einrühren. Tomaten dazugeben, 45 Minuten köcheln.', dauer_s: 2700, platz: 'herd' });
		expect(d.schritte[0].zutaten.map(zutat)).toEqual([['Tomaten', 800, 'g']]);
	});

	it('legt den Schritt an, wenn es ihn noch nicht gibt', () => {
		const id = crypto.randomUUID();
		const d = gesprochenes_anhaengen(neues_dokument(), id, 3, '2 Zwiebeln schneiden');
		expect(d.schritte.map((s) => [s.id, s.text, s.zutaten.map(zutat)])).toEqual([[id, 'Zwiebeln schneiden', [['Zwiebeln', 2, null]]]]);
	});
});

describe('Fragliches', () => {
	const d = gelesenes_einsetzen(neues_dokument(), abschrift_auswerten({ ...abschrift, fraglich: ['portionen'] }));
	const [, zweiter] = d.schritte;
	const butter = zweiter.zutaten[0];

	it('geht, wenn jemand genau diese Stelle ändert oder bestätigt', () => {
		expect(fragliche_seiten(d)).toEqual(['titel', zweiter.id]);
		const mehr = geaendertes_bestaetigen(d, zutat_setzen(d, zweiter.id, { ...butter, menge: 60 }));
		expect(mehr.fraglich).toEqual(['portionen', zweiter.id]);
		const text = geaendertes_bestaetigen(d, schritt_aendern(d, zweiter.id, { text: 'Butter langsam schmelzen.' }));
		expect(text.fraglich).toEqual(['portionen', butter.id]);
		expect(bestaetigen(d, 'portionen').fraglich).not.toContain('portionen');
		// Ein Foto am Schritt sagt nichts über den Satz.
		expect(geaendertes_bestaetigen(d, schritt_aendern(d, zweiter.id, { bildId: crypto.randomUUID() })).fraglich).toEqual(d.fraglich);
	});

	it('geht mit dem gelöschten Schritt', () => {
		expect(geaendertes_bestaetigen(d, { ...d, schritte: [d.schritte[0]] }).fraglich).toEqual(['portionen']);
	});

	it('bestätigen zwei Geräte Verschiedenes, gilt beides, ohne Streit', () => {
		const e = zusammenfuehren(d, bestaetigen(d, 'portionen'), bestaetigen(d, butter.id));
		expect(e.streit).toBe(false);
		expect(e.dokument.fraglich).toEqual([zweiter.id]);
	});

	it('bleibt, wenn jemand ein Dokument ohne das Feld schickt, und geht mit einer leeren Liste', () => {
		const { fraglich, ...ohne } = d;
		expect(dokument_pruefen(ohne, undefined, null, fraglich).fraglich).toEqual(fraglich);
		expect(dokument_pruefen({ ...d, fraglich: [] }, undefined, null, fraglich).fraglich).toEqual([]);
		expect(dokument_pruefen({ ...d, fraglich: ['titel', 'unsinn', 7] }).fraglich).toEqual(['titel']);
	});
});
