/** Beim Kochen gesprochen (lib/gesprochen_deuten.ts): was daraus wird, und was nie daraus wird. */
import { describe, expect, it } from 'vitest';
import { anwenden, neue_lage, satz_mit_mengen, type Aufnahme, type Handlung } from '#lib/aufnahme';
import { gemeintes_gewicht, gesprochenes_deuten } from '#lib/gesprochen_deuten';
import { dokument_pruefen, neue_zutat, neuer_schritt, neues_dokument } from '#lib/rezept_dokument';
import { zahlen_aus_worten } from '#lib/zahlworte';

const bekannte = ['Olivenöl', 'Zwiebeln', 'Linsen', 'Mehl', 'Knoblauch', 'Salz'];
const neu = (): Aufnahme => ({ dokument: neues_dokument(), lage: neue_lage('neu') });
const nach = (a: Aufnahme, ...h: Handlung[]) => h.reduce((x, y, i) => anwenden(x, y, crypto.randomUUID(), i * 60_000), a);
const deuten = (t: string, a = neu(), g: number | null = null) => gesprochenes_deuten(t, a, { liegt: g === null ? null : { g, tara_nr: a.lage.tara.nr }, bekannte });
/** Ohne Ids: Was wird getan? */
const was = (t: string, a?: Aufnahme, liegt?: number | null) => deuten(t, a, liegt).handlungen.map(({ handlung: { zutat: _, schritt: __, zu: ___, ...h } }: any) => h);
/** Alles angewendet: die Schritte, wie sie auf dem Schirm stehen. */
function steht(texte: string[], a = neu(), liegt: number | null = null) {
	for (const t of texte) {
		for (const { id, handlung } of deuten(t, a, liegt).handlungen) a = anwenden(a, handlung, id, 0);
		dokument_pruefen(a.dokument);
	}
	return a.dokument.schritte.map((s) => {
		const { teile, dazu } = satz_mit_mengen(s);
		return [teile.map((x) => x.text).join(''), ...dazu.map((x) => x.text)].filter(Boolean).join(' + ');
	});
}

describe('Zahlen', () => {
	it.each([
		['zweihundertfünfzig Gramm Mehl', '250 Gramm Mehl'],
		['fünfundzwanzig Minuten, tausendzweihundert Gramm', '25 Minuten, 1200 Gramm'],
		['eine halbe Zwiebel und einen halben Liter Milch', '1/2 Zwiebel und 1/2 Liter Milch'],
		['anderthalb Liter, zweieinhalb Kilo', '1,5 Liter, 2,5 Kilo'],
		['ein Viertelliter Sahne', '1/4 liter Sahne'],
		['eine halbe Stunde in einer Pfanne', 'eine halbe Stunde in einer Pfanne'],
		['halb zugedeckt', 'halb zugedeckt'],
		['Hundertwasser', 'Hundertwasser'],
		['fünfhundert Gramm Mehl sieben', '500 Gramm Mehl sieben'],
		['das Mehl sieben und Zucker dazugeben', 'das Mehl sieben und Zucker dazugeben'],
		['Mehl sieben, dann sieben Eier und sieben große Zwiebeln', 'Mehl sieben, dann 7 Eier und 7 große Zwiebeln'],
		['sieben bis acht Minuten', '7 bis 8 Minuten']
	])('%s → %s', (von, nach) => expect(zahlen_aus_worten(von)).toBe(nach));
});

describe('Zutaten', () => {
	it.each([
		['Zwei Esslöffel Olivenöl.', [['Olivenöl', 2, 'EL']]],
		['2 EL Olivenöl und eine Zwiebel', [['Olivenöl', 2, 'EL'], ['Zwiebel', 1, null]]],
		['Dann noch 300 Gramm rote Linsen, 1,5 Liter Wasser und etwas Salz.', [['Rote Linsen', 300, 'g'], ['Wasser', 1.5, 'l'], ['Salz', null, null]]],
		['Eine Handvoll Rosinen', [['Rosinen', 1, 'Handvoll']]],
		['Linsen.', [['Linsen', null, null]]],
		['400 Gramm', [[undefined, 400, 'g']]]
	])('%s', (t, soll) => expect(was(t)).toEqual(soll.map(([name, menge, einheit]) => ({ art: 'zutat_dazu', name, menge, einheit }))));

	it('„dazu“ gehört in den Topf, der schon köchelt', () => {
		expect(was('Eine Prise Salz dazu.')).toEqual([{ art: 'zutat_dazu', name: 'Salz', menge: 1, einheit: 'Prise', dazu: true }]);
	});

	it('was schon im Schritt steht, kommt nicht noch einmal dazu', () => {
		const a = nach(neu(), { art: 'zutat_dazu', name: 'Tomaten', menge: 800, einheit: 'g' });
		expect(deuten('Die Tomaten dazu.', a)).toMatchObject({ handlungen: [], sagen: '„Tomaten“ steht schon im Schritt.' });
		expect(was('Die Tomaten und Salz dazu.', a)).toMatchObject([{ name: 'Salz' }]);
		expect(was('200 Gramm Tomaten dazu.', a)).toMatchObject([{ name: 'Tomaten', menge: 200 }]);
	});

	it('liegt etwas auf der Waage, genügt der Name', () => {
		expect(was('Mehl', neu(), 503)).toEqual([{ art: 'wiegen', g: 503, tara_nr: 0, name: 'Mehl' }]);
		expect(was('Das sind Linsen.', neu(), 300)).toEqual([{ art: 'wiegen', g: 300, tara_nr: 0, name: 'Linsen' }]);
		// Hat es inzwischen jemand an der Waage bestätigt, zählt es nicht noch einmal.
		const schon = nach(neu(), { art: 'wiegen', g: 503, name: 'Mehl' });
		expect(gesprochenes_deuten('Mehl', schon, { liegt: { g: 503, tara_nr: 0 }, bekannte })).toMatchObject({ handlungen: [], sagen: 'Das ist schon eingetragen.' });
		expect(gemeintes_gewicht(null, { g: 503, tara_nr: 0 }, 1)).toEqual({ g: 503, tara_nr: 0 });
		// Es wurde nur wieder heruntergenommen, oder das Nächste liegt schon da.
		expect(gemeintes_gewicht(null, { g: 503, tara_nr: 1 }, 1)).toBeNull();
		expect(gemeintes_gewicht({ g: 7, tara_nr: 1 }, { g: 503, tara_nr: 0 }, 1)).toEqual({ g: 7, tara_nr: 1 });
		// Genannt ist genannt. Und dasselbe Gewicht zählt nur einmal.
		expect(was('200 Gramm Mehl', neu(), 503)).toMatchObject([{ art: 'zutat_dazu', menge: 200 }]);
		expect(was('Mehl. Salz.', neu(), 503)).toMatchObject([{ art: 'wiegen' }, { art: 'zutat_dazu', name: 'Salz', menge: null }]);
	});
});

describe('Das Gewicht hat die Waage beim Sprechen schon eingetragen', () => {
	/** Was danach dasteht: Schritt, Zutaten, Zeit. */
	const danach = (t: string, name: string | undefined, verb?: string) => {
		let a = nach(neu(), { art: 'wiegen', g: 503, name }, ...(verb ? [{ art: 'verb', verb } as const] : []));
		const e = gesprochenes_deuten(t, a, { liegt: { g: 503, tara_nr: 0 }, bekannte });
		for (const { id, handlung } of e.handlungen) a = anwenden(a, handlung, id, 60_000);
		return a.dokument.schritte.map((s) => [s.text, s.zutaten.map((z) => `${z.menge} ${z.name}`).join(), s.dauer_s]);
	};
	it.each([
		['Mehl. Jetzt anbraten.', undefined, undefined, [['Mehl anbraten.', '503 Mehl', null]]],
		['Mehl. Jetzt anbraten.', 'Dinkel', undefined, [['Dinkel anbraten.', '503 Dinkel', null]]],
		['Mehl. Jetzt anbraten.', undefined, 'Anbraten', [['Mehl anbraten.', '503 Mehl', null]]],
		['Mehl. Fünf Minuten anbraten.', 'Mehl', 'Anbraten', [['Mehl anbraten.', '503 Mehl', 300]]],
		['Mehl. In der Pfanne vorsichtig anbraten.', 'Mehl', 'Anbraten', [['In der Pfanne vorsichtig anbraten.', '503 Mehl', null]]],
		['Mehl. Jetzt mischen.', 'Mehl', 'Anbraten', [['Mehl anbraten.', '503 Mehl', null], ['Alles mischen.', '', null]]]
	])('%s (an der Waage: %s, %s)', (t, name, verb, soll) => expect(danach(t, name, verb)).toEqual(soll));
});

describe('Berichtigen', () => {
	const mit_linsen = nach(neu(), { art: 'zutat_dazu', name: 'Linsen', menge: 200, einheit: 'g' });
	const unbenannt = nach(neu(), { art: 'wiegen', g: 303 });
	it.each([
		['Das waren 300 Gramm Linsen.', mit_linsen, [{ art: 'menge_aendern', menge: 300, einheit: 'g' }]],
		['Nein, 400.', mit_linsen, [{ art: 'menge_aendern', menge: 400, einheit: 'g' }]],
		['Nein, Kichererbsen', mit_linsen, [{ art: 'umbenennen', name: 'Kichererbsen' }]],
		// Was die Waage gemessen hat, bleibt.
		['Das waren 300 Gramm Linsen.', unbenannt, [{ art: 'benennen', name: 'Linsen' }]],
		['Das waren 300 Gramm Linsen.', neu(), [{ art: 'zutat_dazu', name: 'Linsen', menge: 300, einheit: 'g' }]]
	])('%s', (t, a, soll) => expect(was(t, a)).toEqual(soll));
});

describe('Tun', () => {
	const am_herd = nach(neu(), { art: 'zutat_dazu', name: 'Zwiebeln', menge: 2, einheit: null }, { art: 'verb', verb: 'Anbraten' });
	const zwei = nach(am_herd, { art: 'verb', verb: 'Köcheln' }, { art: 'zutat_dazu', name: 'Reis', menge: 200, einheit: 'g' }, { art: 'verb', verb: 'Kochen' });

	it.each([
		['Jetzt anbraten.', [{ art: 'verb', verb: 'Anbraten' }]],
		['Köcheln lassen', [{ art: 'verb', verb: 'Köcheln' }]],
		['Dann marinieren.', [{ art: 'verb', verb: 'marinieren' }]],
		['Jetzt fünf Minuten anbraten.', [{ art: 'satz', text: 'Anbraten', sekunden: 300 }]]
	])('%s', (t, soll) => expect(was(t)).toEqual(soll));

	it.each(['Fertig.', 'So, fertig!', 'Schritt fertig', 'Weiter.', 'Die Zwiebeln sind fertig.'])('%s', (t) => expect(was(t, am_herd)).toEqual([{ art: 'schritt_fertig' }]));

	it('fertig ist, was genannt wird', () => {
		const [koecheln] = zwei.dokument.schritte.filter((s) => /köcheln/.test(s.text));
		expect(deuten('Köcheln ist fertig.', zwei).handlungen[0].handlung).toEqual({ art: 'schritt_fertig', schritt: koecheln.id });
		expect(deuten('Der Kuchen ist fertig.', zwei)).toMatchObject({ handlungen: [], sagen: expect.stringMatching(/Was ist fertig/) });
		expect(deuten('Fertig')).toMatchObject({ handlungen: [], sagen: 'Gerade läuft kein Schritt.' });
	});

	it('eine Zeit allein gehört zum Schritt', () => {
		expect(was('Das hat ungefähr zehn Minuten gedauert.', am_herd)).toEqual([{ art: 'zeit', sekunden: 600 }]);
		expect(deuten('Zehn Minuten')).toMatchObject({ handlungen: [], sagen: expect.any(String) });
	});

	it('beim Nachkochen beginnt der Schritt, der schon dasteht', () => {
		const s = neuer_schritt({ text: 'Zwiebeln in Öl anbraten.', zutaten: [neue_zutat({ name: 'Zwiebeln', menge: 2 })] });
		const a: Aufnahme = { dokument: { ...neues_dokument('Soße'), schritte: [s] }, lage: neue_lage('nachkochen', { [s.id]: s.id }) };
		for (const t of ['Jetzt anbraten', 'Weiter']) expect(deuten(t, a).handlungen.map((h) => h.handlung)).toEqual([{ art: 'schritt_beginnen', schritt: s.id }]);
	});
});

describe('Freie Sätze', () => {
	it('mit Verb: ein Schritt mit seinen Zutaten und seiner Zeit, in einem Zug', () => {
		const e = deuten('800 Gramm Tomaten dazugeben, 45 Minuten köcheln.');
		expect(e).toMatchObject({ sicher: true, handlungen: [{ handlung: { art: 'satz', text: 'Tomaten dazugeben, 45 Minuten köcheln.', sekunden: 2700, zutaten: [{ name: 'Tomaten', menge: 800, einheit: 'g' }] } }] });
		const a = anwenden(neu(), e.handlungen[0].handlung, e.handlungen[0].id, 0);
		expect(a.dokument.schritte[0]).toMatchObject({ dauer_s: 2700, platz: 'herd', laeuft_allein: true });
		expect(a.lage.jetzt).toEqual({ schritt: a.dokument.schritte[0].id, beginn: 0 });
	});

	it('„mit Deckel drauf“ und „ohne Fett“ sind keine Zutaten', () => {
		const a = ['Zwei Zwiebeln', 'anbraten'];
		expect(steht([...a, 'Mit Deckel drauf.'])).toEqual(['2 Zwiebeln anbraten. Mit Deckel drauf.']);
		expect(steht([...a, 'Ohne Fett.'])).toEqual(['2 Zwiebeln anbraten. Ohne Fett.']);
	});

	it('zählt „eine Zwiebel“, aber nicht „eine Pfanne“', () => {
		expect(steht(['Eine Zwiebel in einer Pfanne mit zwei Zehen Knoblauch anbraten.'])).toEqual(['1 Zwiebel in einer Pfanne mit 2 Zehen Knoblauch anbraten.']);
	});

	it('„dann dazu tun“ bleibt ein Satz', () => {
		const a = nach(neu(), { art: 'verb', verb: 'Backen' });
		for (const t of ['Die Tomaten dann dazu tun.', 'Die Tomaten dann noch dazu tun, 45 Minuten köcheln.', 'Die Butter dann dazugeben.', 'Den Eischnee danach unterheben.']) expect(steht([t], a)).toEqual(['Alles backen.', t]);
		expect(steht(['Salz, dann zudecken.'], a)).toHaveLength(2);
	});

	it('gibt dem Satz, was vorher gesammelt wurde', () => {
		expect(steht(['Zwei Zwiebeln. Zwei Esslöffel Olivenöl, jetzt bei mittlerer Hitze glasig dünsten.'])).toEqual(['Bei mittlerer Hitze glasig dünsten. + 2 Zwiebeln + 2 EL Olivenöl']);
	});

	it('ohne Verb ergänzt er den Schritt, mit demselben Verb ersetzt er den Satz, mit einem anderen beginnt etwas Neues', () => {
		const a = ['Zwei Zwiebeln', 'anbraten'];
		expect(steht([...a, 'Mit Deckel drauf, ganz vorsichtig.'])).toEqual(['2 Zwiebeln anbraten. Mit Deckel drauf, ganz vorsichtig.']);
		expect(steht([...a, 'Die Zwiebeln langsam anbraten.'])).toEqual(['Die 2 Zwiebeln langsam anbraten.']);
		expect(steht([...a, 'In der Pfanne bei schwacher Hitze anbraten.'])).toEqual(['In der Pfanne bei schwacher Hitze anbraten. + 2 Zwiebeln']);
		expect(steht([...a, 'Mit Wasser ablöschen.'])).toEqual(['2 Zwiebeln anbraten.', 'Mit Wasser ablöschen.']);
	});

	it('ersetzt nie einen Satz, den jemand selbst gesagt oder geschrieben hat, und keine andere Zutat', () => {
		const eigener = 'Die Zwiebeln bei schwacher Hitze in Öl anbraten.';
		expect(steht([eigener, 'Den Knoblauch kurz anbraten.'])).toEqual([eigener, 'Den Knoblauch kurz anbraten.']);
		expect(steht([eigener, 'Die Zwiebeln langsam anbraten.'])).toEqual([eigener, 'Die Zwiebeln langsam anbraten.']);
		expect(steht(['Zwei Zwiebeln', 'anbraten', 'Den Knoblauch kurz anbraten.'])).toEqual(['2 Zwiebeln anbraten.', 'Den Knoblauch kurz anbraten.']);
	});

	it('ersetzt auch vor dem Start der Uhr nichts Eigenes, und ergänzt es nicht', () => {
		const a = nach(neu(), { art: 'wiegen', g: 300, name: 'Reis' });
		const eigen = nach(a, { art: 'text', schritt: a.dokument.schritte[0].id, text: 'Den Reis mit etwas Salz kochen.' });
		expect(eigen.lage.jetzt?.beginn).toBeNull();
		for (const [gesagt, neuer] of [['Die Bohnen ohne Salz kochen.', 'Die Bohnen ohne Salz kochen.'], ['Jetzt kochen.', 'Alles kochen.'], ['Mit Deckel drauf.', 'Mit Deckel drauf.'], ['Zehn Minuten kochen.', 'Alles kochen.']]) {
			let b = eigen;
			for (const { id, handlung } of deuten(gesagt, eigen).handlungen) b = anwenden(b, handlung, id, 0);
			expect(b.dokument.schritte.map((s) => s.text), gesagt).toEqual(['Den Reis mit etwas Salz kochen.', neuer]);
			expect(b.dokument.schritte[0].zutaten).toHaveLength(1);
		}
		// Hat Styr den Satz gebaut oder steht noch keiner da, ist es derselbe Schritt.
		expect(steht(['Die Bohnen ohne Salz kochen.'], a)).toEqual(['Die Bohnen ohne Salz kochen. + 300 g Reis']);
	});

	it('beim Nachkochen sind die Sätze des Rezepts eigene', () => {
		const s = neuer_schritt({ text: 'Zwiebeln anbraten.', zutaten: [neue_zutat({ name: 'Zwiebeln', menge: 2 })] });
		const a: Aufnahme = { dokument: { ...neues_dokument('Soße'), schritte: [s] }, lage: neue_lage('nachkochen', { [s.id]: s.id }) };
		const b = nach(a, { art: 'schritt_beginnen', schritt: s.id });
		expect(steht(['Die Zwiebeln langsam anbraten.', 'Mit Deckel drauf.'], b)[0]).toBe('2 Zwiebeln anbraten.');
	});

	it('hat inzwischen jemand anderes den Satz geschrieben, bleibt er, und das Gesagte wird ein neuer Schritt', () => {
		const a = nach(neu(), { art: 'zutat_dazu', name: 'Zwiebeln', menge: 2 }, { art: 'verb', verb: 'Anbraten' });
		const [{ id, handlung }] = deuten('Die Zwiebeln langsam anbraten.', a).handlungen;
		const anders = nach(a, { art: 'text', schritt: a.dokument.schritte[0].id, text: 'Mein Satz.' });
		expect(anwenden(anders, handlung, id, 0).dokument.schritte.map((s) => s.text)).toEqual(['Mein Satz.', 'Die Zwiebeln langsam anbraten.']);
		// Von einer Ergänzung nur das Neue, ohne den alten Satz mitzubringen.
		const mehr = deuten('Mit Deckel drauf.', a).handlungen[0];
		expect(anwenden(anders, mehr.handlung, mehr.id, 0).dokument.schritte.map((s) => s.text)).toEqual(['Mein Satz.', 'Mit Deckel drauf.']);
	});

	it('Erzähltes und übrige Zahlen sind unsicher: Dann kann ein Modell helfen', () => {
		for (const t of ['Ich hab jetzt die Zwiebeln klein geschnitten.', 'Den Teig in 3 Stränge teilen.', 'Die Zwiebeln sind schon angebraten']) expect(deuten(t).sicher, t).toBe(false);
		for (const t of ['Den Teig 20 Minuten bei 180 Grad backen.', 'Zwiebeln schneiden.']) expect(deuten(t).sicher, t).toBe(true);
	});
});

describe('Nichts Zerstörendes', () => {
	const a = nach(neu(), { art: 'zutat_dazu', name: 'Zwiebeln', menge: 2 }, { art: 'verb', verb: 'Anbraten' });
	it.each(['Lösch die Zwiebeln.', 'Alles löschen', 'Zwiebeln löschen', 'Vergiss das.', 'Rückgängig', 'Nimm das zurück', 'Aufnahme verwerfen', 'Aufnahme beenden', "Das war's", 'Wir sind fertig', 'Beenden'])('%s tut nichts und sagt, wie es geht', (t) =>
		expect(deuten(t, a)).toMatchObject({ handlungen: [], sagen: expect.stringMatching(/Finger|Beenden/) })
	);
	it('nach einem solchen Wort kommt auch nichts mehr, davor schon', () => {
		expect(was('200 Gramm Mehl. Alles löschen. 300 Gramm Mehl.', a)).toEqual([{ art: 'zutat_dazu', name: 'Mehl', menge: 200, einheit: 'g' }]);
	});
	it('„Kerne entfernen“ und „Butter aufs Brot streichen“ sind Kochen', () => {
		expect(steht(['Die Kerne entfernen.'])).toEqual(['Die Kerne entfernen.']);
		expect(steht(['Butter aufs Brot streichen.'])).toEqual(['Butter aufs Brot streichen.']);
	});
	it('es kommen nur Handlungen heraus, die etwas dazutun oder berichtigen', () => {
		const erlaubt = new Set(['zutat_dazu', 'wiegen', 'benennen', 'umbenennen', 'menge_aendern', 'verb', 'satz', 'zeit', 'schritt_beginnen', 'schritt_fertig']);
		for (const t of ['weg damit', 'schritt weg', 'zutat weg', 'alles auf null', '', '...', '  ', 'äh', '🍅', 'x'.repeat(3000), '<b>Salz</b>'])
			for (const h of was(t, a)) expect(erlaubt.has(h.art), `${t}: ${h.art}`).toBe(true);
	});
});
