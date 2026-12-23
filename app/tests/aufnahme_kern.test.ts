/** Aufnehmen, der reine Teil: Glätten, Vorschläge, was eine Handlung ändert, Vergleich beim Nachkochen. */
import { describe, expect, it } from 'vitest';
import { menge_glaetten, zeit_glaetten } from '#lib/glaetten';
import { namen_suchen, namen_vorschlagen, verben_vorschlagen, type Kandidat } from '#lib/namensvorschlag';
import { anwenden, neue_lage, pruefliste, satz_mit_mengen, schritt_id, titel_vorschlag, zutat_id, type Aufnahme, type Handlung } from '#lib/aufnahme';
import { abweichungen_uebernehmen, vergleichen } from '#lib/aufnahme_vergleich';
import { dokument_pruefen, neue_zutat, neuer_schritt, neues_dokument } from '#lib/rezept_dokument';
import { zeitplan } from '#lib/zeitplan';

const MIN = 60_000;

describe('Glätten', () => {
	it.each([
		[503, 500], [788, 800], [152, 150], [7, 7], [23, 23], [48, 50], [128, 125], [333, 330], [1480, 1500], [1254, 1250], [3, 3], [96, 100]
	])('%d g wird %d g', (g, glatt) => expect(menge_glaetten(g)).toBe(glatt));
	it.each([
		[47 * 60 + 30, 45 * 60], [8 * 60 + 12, 8 * 60], [14 * 60 + 10, 15 * 60], [13 * 60, 13 * 60], [62 * 60, 3600], [12, null],
		// Nie mehr als sechs Prozent daneben. Passt kein Vielfaches, bleibt es genau.
		[100, 100], [149, 150], [150, 150], [45, 45], [47, 45], [23, 23]
	])('%d Sekunden werden %s', (s, glatt) => expect(zeit_glaetten(s)).toBe(glatt));
});

describe('Vorschläge', () => {
	const k = (name: string, teil: Partial<Kandidat> = {}): Kandidat => ({ name, mengen_g: [], rezepte: [], vorrat_g: null, tage_her: null, ...teil });
	const bekannt = [
		k('Mehl', { mengen_g: [500, 500, 250], rezepte: ['teig', 'kuchen'], vorrat_g: 1000 }),
		k('Hackfleisch', { mengen_g: [500], rezepte: ['ragu'], vorrat_g: 500, tage_her: 1 }),
		k('Salz', { mengen_g: [10, 8], rezepte: ['teig', 'ragu'], vorrat_g: 400 }),
		k('Hefe', { mengen_g: [7, 21], rezepte: ['teig'] }),
		k('Dosentomaten', { mengen_g: [800], rezepte: ['ragu'] }),
		k('Milch', { rezepte: ['kuchen'], tage_her: 0 }),
		k('Lorbeer')
	];

	it('nimmt zuerst, was in dieser Menge üblich, da und frisch gekauft ist', () => {
		expect(namen_vorschlagen(bekannt, { g: 503, genannt: [] })[0]).toBe('Hackfleisch');
		expect(namen_vorschlagen(bekannt, { g: 9, genannt: [] })[0]).toBe('Salz');
	});
	it('zählt mit, was mit den schon genannten zusammen vorkommt', () => {
		expect(namen_vorschlagen(bekannt, { g: 8, genannt: ['Mehl'], zuletzt: 'Mehl' }).slice(0, 2)).toEqual(['Salz', 'Hefe']);
		expect(namen_vorschlagen(bekannt, { g: 500, genannt: [] }).indexOf('Mehl')).toBeLessThan(2);
	});
	it('stellt nie voran, was eben gewogen wurde', () => {
		const nur = [k('Mehl', { mengen_g: [500], vorrat_g: 900 }), k('Zucker', { vorrat_g: 900 })];
		expect(namen_vorschlagen(nur, { g: 500, genannt: ['Mehl'], zuletzt: 'Mehl' })).toEqual(['Zucker', 'Mehl']);
	});
	it('gibt höchstens acht, und nichts, wofür nichts spricht', () => {
		const viele = Array.from({ length: 30 }, (_, i) => k(`Ding ${i}`, { mengen_g: [100] }));
		expect(namen_vorschlagen(viele, { g: 100, genannt: [] })).toHaveLength(8);
		expect(namen_vorschlagen(bekannt, { g: 500, genannt: [] })).not.toContain('Lorbeer');
	});
	it('fragt beim Nachkochen zuerst nach dem, was das Rezept noch verlangt', () => {
		const v = namen_vorschlagen(bekannt, { g: 95, genannt: [], erwartet: [{ name: 'Butter', g: 500 }, { name: 'Zucker', g: 100 }] });
		expect(v.slice(0, 2)).toEqual(['Zucker', 'Butter']);
	});
	it('sucht am Wortanfang, ohne Umlaute', () => {
		expect(namen_suchen([k('Buttermilch'), k('Milch'), k('Müsli')], 'mil')).toEqual(['Milch', 'Buttermilch']);
		expect(namen_suchen([k('Müsli')], 'mues')).toEqual(['Müsli']);
	});
	it('rät das nächste Verb', () => {
		expect(verben_vorschlagen('Kneten')[0]).toBe('Ruhen');
		expect(verben_vorschlagen('Kneten', new Map([['Anbraten', 4]]))[0]).toBe('Anbraten');
		expect(verben_vorschlagen(null).length).toBeGreaterThan(12);
	});
});

/** Spielt Handlungen ab, je mit der Minute, in der sie geschehen. */
function spielen(handlungen: [number, Handlung][], a: Aufnahme = { dokument: neues_dokument(), lage: neue_lage('neu') }) {
	const ids: string[] = [];
	for (const [min, h] of handlungen) {
		const id = crypto.randomUUID();
		ids.push(id);
		a = anwenden(a, h, id, min * MIN);
		dokument_pruefen(a.dokument);
	}
	return { a, ids, d: a.dokument };
}

describe('Handlungen', () => {
	it('sammelt vor dem Verb, startet mit ihm die Uhr und lässt den Satz mitwachsen', () => {
		const { a, d } = spielen([
			[0, { art: 'wiegen', g: 503, name: 'hackfleisch' }],
			[1, { art: 'verb', verb: 'Anbraten' }],
			[2, { art: 'zutat_dazu', name: 'Olivenöl', menge: 2, einheit: 'EL' }]
		]);
		expect(d.schritte).toHaveLength(1);
		expect(d.schritte[0]).toMatchObject({ text: 'Hackfleisch und Olivenöl anbraten.', platz: 'herd' });
		expect(d.schritte[0].zutaten[0]).toMatchObject({ menge: 503, gemessen: 503, einheit: 'g' });
		expect(a.lage.jetzt).toEqual({ schritt: d.schritte[0].id, beginn: MIN });
		expect(satz_mit_mengen(d.schritte[0]).teile.map((t) => t.text).join('')).toBe('503 g Hackfleisch und 2 EL Olivenöl anbraten.');
	});

	it('nennt Unbenanntes „Zutat 1“ und zieht den Satz beim Benennen nach', () => {
		const erst = spielen([[0, { art: 'wiegen', g: 200 }], [0, { art: 'wiegen', g: 100 }], [1, { art: 'verb', verb: 'Mischen' }]]);
		expect(erst.d.schritte[0].text).toBe('Zutat 1 und Zutat 2 mischen.');
		expect(satz_mit_mengen(erst.d.schritte[0]).teile.filter((t) => t.zutat).map((t) => t.text)).toEqual(['200 g Zutat 1', '100 g Zutat 2']);
		const z = erst.d.schritte[0].zutaten[1].id;
		const { d } = spielen([[2, { art: 'benennen', zutat: z, name: 'Zucker' }]], erst.a);
		expect(d.schritte[0].text).toBe('Zutat 1 und Zucker mischen.');
	});

	it('lässt einen selbst geschriebenen Satz in Ruhe', () => {
		const erst = spielen([[0, { art: 'verb', verb: 'Anbraten' }]]);
		const s = erst.d.schritte[0].id;
		const { d } = spielen([[1, { art: 'text', schritt: s, text: 'Scharf anbraten.' }], [2, { art: 'wiegen', g: 100, name: 'Speck' }]], erst.a);
		expect(d.schritte[0].text).toBe('Scharf anbraten.');
		expect(satz_mit_mengen(d.schritte[0]).dazu.map((t) => t.text)).toEqual(['100 g Speck']);
	});

	it('beginnt neben dem, was allein läuft, und macht daraus einen Zeitplan', () => {
		const { a, d } = spielen([
			[0, { art: 'wiegen', g: 800, name: 'Tomaten' }],
			[0, { art: 'verb', verb: 'Köcheln' }],
			[5, { art: 'wiegen', g: 100, name: 'Butter' }],
			[6, { art: 'verb', verb: 'Schmelzen' }],
			[10, { art: 'schritt_fertig' }],
			[10, { art: 'verb', verb: 'Verrühren' }],
			[15, { art: 'schritt_fertig' }],
			[45, { art: 'schritt_fertig' }],
			[45, { art: 'verb', verb: 'Schichten' }],
			[50, { art: 'beenden' }]
		]);
		const [koecheln, schmelzen, ruehren, schichten] = d.schritte;
		expect(koecheln.zutaten.map((z) => z.name)).toEqual(['Tomaten']);
		expect(schmelzen.nach).toEqual([]);
		expect(ruehren.nach).toBeNull();
		expect(schichten.nach).toEqual([koecheln.id, ruehren.id]);
		expect(koecheln).toMatchObject({ dauer_gemessen_s: 45 * 60, dauer_s: 45 * 60 });
		// 45 Minuten köcheln, daneben 9 Minuten Arbeit, danach 5: zusammen 50, nicht 59.
		expect(zeitplan(d.schritte).gesamt_s).toBe(50 * 60);
		expect(a.lage).toMatchObject({ jetzt: null, nebenbei: [], phase: 'durchsehen' });
	});

	it('„dazu“ gehört zum Topf, der schon köchelt', () => {
		const { d } = spielen([[0, { art: 'verb', verb: 'Köcheln' }], [5, { art: 'wiegen', g: 10, name: 'Salz', dazu: true }]]);
		expect(d.schritte).toHaveLength(1);
		expect(d.schritte[0].text).toBe('Salz köcheln lassen.');
	});

	it('ein neues Verb beendet, was die Hände braucht', () => {
		const { d, a } = spielen([[0, { art: 'verb', verb: 'Schneiden' }], [4, { art: 'verb', verb: 'Anbraten' }]]);
		expect(d.schritte.map((s) => s.dauer_gemessen_s)).toEqual([240, null]);
		expect(a.lage.nebenbei).toEqual([]);
	});

	it('mit `schritt` ist es nur ein anderes Verb, die Uhr läuft weiter', () => {
		const erst = spielen([[0, { art: 'wiegen', g: 5, name: 'Salz' }], [1, { art: 'verb', verb: 'Mischen' }]]);
		const { a, d } = spielen([[9, { art: 'verb', verb: 'Marinieren', schritt: erst.d.schritte[0].id }]], erst.a);
		expect(d.schritte[0].text).toBe('Salz marinieren.');
		expect(a.lage.jetzt?.beginn).toBe(MIN);
	});

	it('zählt dieselbe Zutat im selben Schritt zusammen', () => {
		const { d } = spielen([[0, { art: 'wiegen', g: 300, name: 'Mehl' }], [0, { art: 'wiegen', g: 205, name: 'mehl' }]]);
		expect(d.schritte[0].zutaten).toMatchObject([{ menge: 505, gemessen: 505 }]);
	});

	it('löscht einen Schritt, der nur aus einer Zutat bestand, mit ihr', () => {
		const erst = spielen([[0, { art: 'wiegen', g: 300, name: 'Mehl' }]]);
		const { a, d } = spielen([[0, { art: 'zutat_weg', zutat: erst.d.schritte[0].zutaten[0].id }]], erst.a);
		expect(d.schritte).toEqual([]);
		expect(a.lage.jetzt).toBeNull();
	});

	it('glättet beim Beenden und lässt je Zeile die Wahl', () => {
		const { a, d } = spielen([
			[0, { art: 'wiegen', g: 503, name: 'Hackfleisch' }],
			[0, { art: 'zutat_dazu', name: 'Öl', menge: 2, einheit: 'EL' }],
			[0, { art: 'verb', verb: 'Anbraten' }],
			[8.2, { art: 'schritt_fertig' }],
			[9, { art: 'beenden' }]
		]);
		expect(pruefliste(d)).toMatchObject([
			{
				titel: 'Hackfleisch und Öl anbraten',
				zeilen: [
					{ name: 'Hackfleisch', genau: 503, rund: 500, gerundet: true },
					{ name: 'Öl', genau: null, wert: '2 EL' },
					{ name: 'Zeit', genau: 492, rund: 480, gerundet: true }
				]
			}
		]);
		const genau = spielen([[9, { art: 'runden', runden: false, eintrag: d.schritte[0].zutaten[0].id }]], a).d.schritte[0];
		expect([genau.zutaten[0].menge, genau.dauer_s]).toEqual([503, 480]);
		const alle = spielen([[9, { art: 'runden', runden: false }]], a).d.schritte[0];
		expect([alle.zutaten[0].menge, alle.dauer_s]).toEqual([503, 492]);
	});

	it('eine eingetragene Zeit oder Menge glättet niemand', () => {
		const erst = spielen([[0, { art: 'wiegen', g: 503, name: 'Mehl' }], [0, { art: 'verb', verb: 'Backen' }]]);
		const s = erst.d.schritte[0];
		const { d } = spielen(
			[
				[1, { art: 'zeit', schritt: s.id, sekunden: 37 * 60 }],
				[1, { art: 'menge_aendern', zutat: s.zutaten[0].id, menge: 487, einheit: 'g' }],
				[30, { art: 'beenden' }]
			],
			erst.a
		);
		expect(d.schritte[0]).toMatchObject({ dauer_s: 37 * 60, zutaten: [{ menge: 487 }] });
	});

	it('vergibt Ids aus der Handlung, auch aus den 16 Zeichen der Waage', () => {
		const { d, ids } = spielen([[0, { art: 'wiegen', g: 5 }]]);
		expect(d.schritte[0].zutaten[0].id).toBe(ids[0]);
		expect(d.schritte[0].id).toBe(schritt_id(ids[0]));
		expect(zutat_id('0123456789abcdef')).toBe('01234567-89ab-4000-8000-cdef00000000');
		expect(schritt_id('0123456789abcdef')).not.toBe(zutat_id('0123456789abcdef'));
	});

	it('schlägt einen Namen vor', () => {
		expect(titel_vorschlag(spielen([[0, { art: 'wiegen', g: 500, name: 'Hackfleisch' }], [0, { art: 'wiegen', g: 800, name: 'Tomaten' }], [0, { art: 'wiegen', g: 900, name: 'Wasser' }]]).d)).toBe(
			'Tomaten mit Hackfleisch'
		);
	});
});

describe('Nachkochen', () => {
	const rezept = () => ({
		...neues_dokument('Teig'),
		schritte: [
			neuer_schritt({ text: 'Mehl und Hefe kneten.', dauer_s: 600, zutaten: [neue_zutat({ name: 'Mehl', menge: 0.5, einheit: 'kg' }), neue_zutat({ name: 'Hefe', menge: 7, einheit: 'g' })] }),
			neuer_schritt({ text: 'Teig ruhen lassen.', dauer_s: 3600, laeuft_allein: true }),
			neuer_schritt({ text: 'Tomaten schneiden.', nach: [], zutaten: [neue_zutat({ name: 'Tomate', menge: 3, einheit: 'Stück' })] })
		]
	});
	const beginnen = () => {
		const r = rezept();
		const ids = Object.fromEntries(r.schritte.flatMap((s) => [s.id, ...s.zutaten.map((z) => z.id)]).map((id) => [id, id]));
		return { r, start: { dokument: structuredClone(r), lage: neue_lage('nachkochen', ids) } as Aufnahme, vorlage: { faktor: 1, dokument: structuredClone(r) } };
	};

	it('misst neben dem Rezept, geht von selbst weiter und vergleicht danach', () => {
		const { r, start, vorlage } = beginnen();
		const { a, d } = spielen(
			[
				[0, { art: 'schritt_beginnen', schritt: r.schritte[0].id }],
				[1, { art: 'wiegen', g: 607, name: 'Mehl' }],
				[1, { art: 'wiegen', g: 7, name: 'Hefe' }],
				[2, { art: 'wiegen', g: 12, name: 'Salz' }],
				[14.8, { art: 'schritt_fertig' }],
				[15, { art: 'schritt_beginnen', schritt: r.schritte[2].id }],
				[16, { art: 'zutat_dazu', name: 'Tomate', menge: 4, einheit: 'Stück' }],
				[20, { art: 'schritt_fertig' }],
				[76, { art: 'beenden' }]
			],
			start
		);
		// Die Werte des Rezepts stehen unverändert da.
		expect(d.schritte[0].zutaten[0]).toMatchObject({ menge: 0.5, einheit: 'kg', gemessen: 607 });
		expect(d.schritte[0].dauer_s).toBe(600);
		const v = vergleichen(r, a, vorlage);
		expect(v.map((x) => [x.art, x.name, x.alt, x.neu])).toEqual([
			['menge', 'Mehl', '0,5 kg', '0,6 kg'],
			['zutat_neu', 'Salz', '', '12 g'],
			['zeit', 'Zeit', '10 Min.', '15 Min.'],
			['menge', 'Tomate', '3', '4'],
			['zeit', 'Zeit', '', '5 Min.']
		]);
		const neu = abweichungen_uebernehmen(r, a, vorlage, new Set(v.slice(0, 3).map((x) => x.id)));
		expect(neu.schritte[0]).toMatchObject({ dauer_s: 900, zutaten: [{ menge: 0.6 }, { menge: 7 }, { name: 'Salz', menge: 12, gemessen: null }] });
		expect(neu.schritte[2]).toMatchObject({ dauer_s: null, zutaten: [{ menge: 3 }] });
		expect(abweichungen_uebernehmen(r, a, vorlage, new Set())).toEqual(r);
	});

	it('Vermerke „bitte nachsehen“ bleiben, bis jemand die Stelle ändert oder am Entwurf bestätigt', () => {
		const { r, start, vorlage } = beginnen();
		const [mehl, hefe] = r.schritte[0].zutaten;
		for (const d of [r, start.dokument, vorlage.dokument]) d.fraglich = [mehl.id, hefe.id, r.schritte[1].id];
		const { a } = spielen(
			[
				[0, { art: 'schritt_beginnen', schritt: r.schritte[0].id }],
				[1, { art: 'wiegen', g: 607, name: 'Mehl' }],
				[2, { art: 'text', schritt: r.schritte[1].id, text: 'Teig lange ruhen lassen.' }]
			],
			start
		);
		expect(a.dokument.fraglich).toEqual([mehl.id, hefe.id]);
		const am_entwurf_bestaetigt = { ...a, dokument: { ...a.dokument, fraglich: [mehl.id] } };
		// Die andere Menge kommt ins Rezept, die Hefe hat jemand bestätigt: beides angesehen. Der neue Satz bleibt draußen, im Rezept steht weiter der fragliche.
		const [menge, text] = [`menge:${mehl.id}`, `text:${r.schritte[1].id}`];
		const danach = (x: Aufnahme, ...mit: string[]) => abweichungen_uebernehmen(r, x, vorlage, new Set(mit)).fraglich;
		expect(danach(am_entwurf_bestaetigt, menge)).toEqual([r.schritte[1].id]);
		expect(danach(am_entwurf_bestaetigt, menge, text)).toEqual([]);
		expect(danach(a)).toEqual([mehl.id, hefe.id, r.schritte[1].id]);
	});

	it('Vermerke an neuen Schritten und Zutaten kommen mit, unter der neuen Id', () => {
		const { r, start, vorlage } = beginnen();
		const neu = neuer_schritt({ text: 'Mit Kümmel bestreuen.', zutaten: [neue_zutat({ name: 'Kümmel', menge: 1, einheit: 'TL' })] });
		const lose = neue_zutat({ name: 'Mohn' });
		const a = { ...start, dokument: { ...start.dokument, schritte: [...start.dokument.schritte, neu], zutaten: [...start.dokument.zutaten, lose], fraglich: [neu.id, neu.zutaten[0].id, lose.id] } };
		const d = abweichungen_uebernehmen(r, a, vorlage, new Set([`schritt_neu:${neu.id}`, `zutat_neu:${lose.id}`]));
		const schritt = d.schritte.find((s) => s.text === neu.text)!;
		expect(d.fraglich.toSorted()).toEqual([schritt.id, schritt.zutaten[0].id, d.zutaten.find((z) => z.name === 'Mohn')!.id].toSorted());
		expect(abweichungen_uebernehmen(r, a, vorlage, new Set()).fraglich).toEqual([]);
	});

	it('rechnet auf die Portionen des Rezepts zurück und fügt neue Schritte an ihrer Stelle ein', () => {
		const { r, start } = beginnen();
		// Aufgenommen für acht, das Rezept ist für vier.
		start.dokument.portionen = 8;
		for (const s of start.dokument.schritte) for (const z of s.zutaten) z.menge = z.menge! * 2;
		const vorlage = { faktor: 2, dokument: structuredClone(start.dokument) };
		const { a } = spielen(
			[
				[0, { art: 'schritt_beginnen', schritt: r.schritte[0].id }],
				[1, { art: 'wiegen', g: 1200, name: 'Mehl' }],
				[2, { art: 'verb', verb: 'Mischen' }],
				[3, { art: 'wiegen', g: 40, name: 'Zucker' }],
				[8, { art: 'beenden' }]
			],
			start
		);
		const neu = abweichungen_uebernehmen(r, a, vorlage, new Set(vergleichen(r, a, vorlage).map((x) => x.id)));
		expect(neu.schritte.map((s) => s.text)).toEqual(['Mehl und Hefe kneten.', 'Zucker mischen.', 'Teig ruhen lassen.', 'Tomaten schneiden.']);
		expect(neu.schritte[0].zutaten[0].menge).toBe(0.6);
		expect(neu.schritte[1].zutaten[0].menge).toBe(20);
	});
});
