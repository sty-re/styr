/**
 * Rezeptbefehle: vom erzählten Rezept über Handgriffe bis zu Fassungen.
 * Gerechnet und gesichert wird in den Modulen dahinter, hier zählt, was
 * ein Assistent oder ein Mensch im Terminal damit erreicht.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { lebensmittel, rezept, rezeptSchrittBild } from '#lib/server/db/schema';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { BEFEHLE, bremse_leeren } from '#lib/server/befehle';
import type { JsonSchema } from '#lib/server/befehle/felder';
import { DOKUMENT_BEISPIEL } from '#lib/server/befehle/rezept_felder';
import { alles_vergessen } from '#lib/server/kochen';
import { rezept_aendern } from '#lib/server/rezept_handgriffe';
import { neue_zutat, neuer_schritt, neues_dokument } from '#lib/rezept_dokument';
import { befehl, geht, gezeigt, person, PNG } from './befehle_weg';
import { leeren } from './hilfe';

let t: string;
beforeEach(async () => {
	alles_vergessen();
	bremse_leeren();
	await leeren();
	t = (await schluessel_anlegen((await person('anna')).id, 'CLI', 'alles')).klartext;
});

type Schritt = { nr: number; id: string; text: string; dauer_sekunden: number | null; zutaten: { id: string; name: string; menge: number | null }[] };
const texte = (r: { schritte: Schritt[] }) => r.schritte.map((s) => s.text);
const mengen = (z: { name: string; menge: number | null; einheit: string | null }[]) => z.map((x) => [x.name, x.menge, x.einheit]);
const zeigen = async (name: string, mehr = {}) => (await geht(t, 'rezepte.zeigen', { rezept: name, ...mehr })).rezept;

const DAL = {
	titel: 'linsen-Dal',
	portionen: 2,
	schritte: [
		{ text: '1 Zwiebel würfeln und in 2 EL Öl 5 Minuten anbraten' },
		{ text: '250 g Linsen und 400 ml Kokosmilch dazugeben, 20 Minuten köcheln' },
		{ text: 'Reis kochen', zutaten: ['150 g Reis'], dauer_minuten: 12, laeuft_allein: true, wartet_auf: [] },
		{ text: 'Abschmecken und anrichten', zutaten: ['Salz'], wartet_auf: [2, 3] }
	]
};

describe('Ein erzähltes Rezept', () => {
	it('wird in einem Aufruf Schritte mit Zutaten, Zeit und Platz', async () => {
		const { rezept: r } = await geht(t, 'rezepte.anlegen', DAL);
		expect(r).toMatchObject({ name: 'Linsen-Dal', portionen: 2, entwurf: false });
		expect(r.schritte.map((s: any) => [s.nr, s.text, s.dauer_sekunden, s.laeuft_allein, s.platz, mengen(s.zutaten)])).toEqual([
			[1, 'Zwiebel würfeln und in Öl 5 Minuten anbraten', 300, false, 'herd', [['Zwiebel', 1, 'Stück'], ['Öl', 2, 'EL']]],
			[2, 'Linsen und Kokosmilch dazugeben, 20 Minuten köcheln', 1200, true, 'herd', [['Linsen', 250, 'g'], ['Kokosmilch', 400, 'ml']]],
			[3, 'Reis kochen', 720, true, 'herd', [['Reis', 150, 'g']]],
			[4, 'Abschmecken und anrichten', null, false, null, [['Salz', null, 'Stück']]]
		]);
		expect(r.schritte[2].wartet_auf).toEqual([]);
		expect(r.schritte[3].wartet_auf).toEqual([r.schritte[1].id, r.schritte[2].id]);
	});

	it('zählt nichts doppelt, wenn die Mengen in einer Liste und im Satz stehen', async () => {
		const { rezept: r } = await geht(t, 'rezepte.anlegen', {
			titel: 'Pfanne',
			zutaten: ['3 EL Öl', '800 g Tomaten', '1 Prise Salz', 'Petersilie'],
			schritte: [{ text: '2 EL Öl erhitzen' }, { text: '800 g Tomaten dazugeben' }, { text: 'Mit Salz und 1 EL Öl abschmecken' }]
		});
		expect(r.schritte.map((s: Schritt) => mengen(s.zutaten as never))).toEqual([[['Öl', 2, 'EL']], [['Tomaten', 800, 'g']], [['Öl', 1, 'EL'], ['Salz', 1, 'Prise']]]);
		// Was kein Satz nennt, bleibt am Rezept.
		expect(mengen(r.zutaten)).toEqual([['Öl', 3, 'EL'], ['Tomaten', 800, 'g'], ['Salz', 1, 'Prise'], ['Petersilie', null, 'Stück']]);
	});

	it('nimmt auch die ganze Zubereitung als Text, aber nicht beides', async () => {
		const { rezept: r } = await geht(t, 'rezepte.anlegen', { titel: 'Brei', zutaten: ['500 ml Milch'], anleitung: 'Milch aufkochen. 10 Minuten quellen lassen.' });
		expect(texte(r)).toEqual(['Milch aufkochen.', '10 Minuten quellen lassen.']);
		expect(r.schritte[0].zutaten[0]).toMatchObject({ name: 'Milch', menge: 500 });
		expect((await befehl(t, 'rezepte.anlegen', { titel: 'x', anleitung: 'a', schritte: [{ text: 'b' }] })).status).toBe(400);
		expect((await befehl(t, 'rezepte.anlegen', { titel: 'x', schritte: [{ text: 'b', wartet_auf: [1] }] })).daten.fehler).toMatch(/kann nicht auf Schritt 1 warten/);
	});

	it('liest sich im Terminal wie ein Rezept, auch umgerechnet', async () => {
		await geht(t, 'rezepte.anlegen', DAL);
		await zeigen('Linsen-Dal', { portionen: 4 });
		expect(gezeigt['rezepte.zeigen']).toBe(
			[
				'Linsen-Dal\n4 Portionen, etwa 37 Min.',
				'Menge | Zutat | Vorrat\n2 | Zwiebel | fehlt\n4 EL | Öl | fehlt\n500 g | Linsen | fehlt\n800 ml | Kokosmilch | fehlt\n300 g | Reis | fehlt\n | Salz | fehlt',
				'1.  Zwiebel würfeln und in Öl 5 Minuten anbraten\n    2 Zwiebel, 4 EL Öl\n    5 Min.',
				'2.  Linsen und Kokosmilch dazugeben, 20 Minuten köcheln\n    500 g Linsen, 800 ml Kokosmilch\n    20 Min., läuft allein',
				'3.  Reis kochen\n    300 g Reis\n    12 Min., läuft allein',
				'4.  Abschmecken und anrichten\n    Salz'
			].join('\n\n')
		);
		// Nach dem, was da ist; gespeichert bleibt, was dasteht.
		const nach = await zeigen('Linsen-Dal', { nach_zutat: '375 g Linsen' });
		expect(nach.portionen).toBe(3);
		expect(nach.schritte[1].zutaten[1].menge).toBe(600);
		expect((await zeigen('Linsen-Dal')).portionen).toBe(2);
		expect((await befehl(t, 'rezepte.zeigen', { rezept: 'Linsen-Dal', nach_zutat: '1 kg Linsen' })).daten.fehler).toMatch(/Im Rezept steht: 250 g Linsen/);
	});

	it('bekommt einen Zeitplan zur Essenszeit, auch über Mitternacht', async () => {
		await geht(t, 'rezepte.anlegen', DAL);
		const plan = await geht(t, 'rezepte.zeitplan', { rezept: 'Linsen-Dal', essen_um: '18:30' });
		expect(plan).toMatchObject({ beginn: { um: '18:00', tage_vorher: 0 }, gesamt_minuten: 30, selbst_minuten: 10 });
		expect(plan.schritte.map((s: any) => [s.nr, s.um, s.geschaetzt])).toEqual([[1, '18:00', false], [2, '18:05', false], [3, '18:13', false], [4, '18:25', true]]);
		await geht(t, 'rezepte.anlegen', { titel: 'Brot', schritte: [{ text: 'Teig 20 Stunden ruhen lassen' }] });
		expect((await geht(t, 'rezepte.zeitplan', { rezept: 'Brot', essen_um: '8:00' })).beginn).toEqual({ um: '12:00', tage_vorher: 1 });
		expect((await befehl(t, 'rezepte.zeitplan', { rezept: 'Brot', essen_um: 'abend' })).status).toBe(400);
	});
});

describe('Das Dokument', () => {
	const schema = BEFEHLE.find((b) => b.name === 'rezepte.dokument_sichern')!.eingabe.properties!.dokument;
	const namen = (s: JsonSchema) => Object.keys(s.properties!).sort();

	it('ist im Schema vollständig, und das Beispiel lässt sich sichern', async () => {
		const schritt = schema.properties!.schritte.items!;
		expect(namen(schema)).toEqual(Object.keys(neues_dokument()).sort());
		expect(namen(schritt)).toEqual(Object.keys(neuer_schritt()).sort());
		for (const z of [schritt.properties!.zutaten.items!, schema.properties!.zutaten.items!]) expect(namen(z)).toEqual(Object.keys(neue_zutat()).sort());
		expect(schema.examples).toEqual([DOKUMENT_BEISPIEL]);

		await geht(t, 'rezepte.anlegen', { titel: 'Neu' });
		const { version } = await geht(t, 'rezepte.dokument_lesen', { rezept: 'Neu' });
		const { dokument } = await geht(t, 'rezepte.dokument_sichern', { rezept: 'Neu', version, dokument: DOKUMENT_BEISPIEL, fertig: true });
		// Nummern in „nach“ sind Ids geworden.
		expect(dokument.schritte[3].nach).toEqual([dokument.schritte[1].id, dokument.schritte[2].id]);
		expect(dokument.schritte[1].zutaten[1]).toMatchObject({ name: 'Lorbeerblatt', skaliert: false, lebensmittelId: expect.any(String) });
	});

	it('sichert nur auf dem Stand, den man kennt, und sagt sonst, wie es weitergeht', async () => {
		await geht(t, 'rezepte.anlegen', DAL);
		const { version, dokument } = await geht(t, 'rezepte.dokument_lesen', { rezept: 'Linsen-Dal' });
		await geht(t, 'rezepte.bearbeiten', { rezept: 'Linsen-Dal', portionen: 3 });
		const r = await befehl(t, 'rezepte.dokument_sichern', { rezept: 'Linsen-Dal', version, dokument: { ...dokument, titel: 'Meins' } });
		expect(r.status).toBe(409);
		expect(r.daten).toMatchObject({ version: version + 1, dokument: { portionen: 3 } });
		expect(r.daten.fehler).toMatch(/rezepte\.dokument_lesen neu lesen/);
		expect((await zeigen('Linsen-Dal')).portionen).toBe(3);
		const danach = await geht(t, 'rezepte.dokument_sichern', { rezept: 'Linsen-Dal', version: version + 1, dokument: { ...dokument, titel: 'Meins' } });
		// Ids bleiben, wenn man sie mitschickt.
		expect(danach.dokument.schritte.map((s: Schritt) => s.id)).toEqual(dokument.schritte.map((s: Schritt) => s.id));
	});

	it('nennt, was am Dokument nicht stimmt', async () => {
		await geht(t, 'rezepte.anlegen', DAL);
		const { version } = await geht(t, 'rezepte.dokument_lesen', { rezept: 'Linsen-Dal' });
		const sichern = (dokument: unknown) => befehl(t, 'rezepte.dokument_sichern', { rezept: 'Linsen-Dal', version, dokument });
		expect((await sichern({ titel: 'x', schritte: [{ text: 'a', nach: ['2'] }, { text: 'b', nach: ['1'] }] })).daten.fehler).toMatch(/warten aufeinander/);
		expect((await sichern({ titel: '', schritte: [] })).daten.fehler).toMatch(/Ohne Namen/);
		expect((await sichern({ titel: 'x', schritte: [{ text: 'a', dauer: 5 }] })).daten.fehler).toMatch(/„dauer“ gibt es hier nicht/);
	});
});

describe('Handgriffe', () => {
	it('gehen auch gleichzeitig nicht verloren, geben aber irgendwann auf', async () => {
		const { rezept: r } = await geht(t, 'rezepte.anlegen', DAL);
		await Promise.all(['Koriander', 'Chili', 'Limette'].map((eingabe) => geht(t, 'rezepte.zutat_hinzufuegen', { rezept: r.id, eingabe })));
		expect((await zeigen('Linsen-Dal')).zutaten.map((z: { name: string }) => z.name)).toEqual(expect.arrayContaining(['Koriander', 'Chili', 'Limette']));

		let versuche = 0;
		await expect(
			rezept_aendern(r.id, null, (d) => {
				d.portionen = 9;
				versuche++;
				// Jemand anderes ist jedes Mal schneller.
				void db.update(rezept).set({ version: sql`${rezept.version} + 1` }).then(() => {});
			})
		).rejects.toMatchObject({ status: 409 });
		expect(versuche).toBe(12);
		expect((await zeigen('Linsen-Dal')).portionen).toBe(2);
	});

	it('fügen Schritte aus einem Satz ein und nehmen lose Zutaten mit', async () => {
		await geht(t, 'rezepte.anlegen', { titel: 'Soße', zutaten: ['2 Zwiebeln', '1 TL Salz'] });
		await geht(t, 'rezepte.schritt_hinzufuegen', { rezept: 'Soße', satz: '800 g Tomaten dazugeben, 45 Minuten köcheln' });
		const { rezept: r, schritt_id } = await geht(t, 'rezepte.schritt_hinzufuegen', { rezept: 'Soße', satz: 'Zwiebeln andünsten', vor: '1', abschnitt: 'Basis' });
		expect(texte(r)).toEqual(['Zwiebeln andünsten', 'Tomaten dazugeben, 45 Minuten köcheln']);
		expect(r.schritte[0]).toMatchObject({ id: schritt_id, abschnitt: 'Basis', zutaten: [{ name: 'Zwiebeln', menge: 2 }] });
		expect(r.schritte[1]).toMatchObject({ dauer_sekunden: 2700, laeuft_allein: true, zutaten: [{ name: 'Tomaten', menge: 800, einheit: 'g' }] });
		expect(mengen(r.zutaten)).toEqual([['Zwiebeln', 2, 'Stück'], ['Tomaten', 800, 'g'], ['Salz', 1, 'TL']]);
	});

	it('kommen sich gleichzeitig nicht in die Quere, auch mit derselben neuen Zutat', async () => {
		await geht(t, 'rezepte.anlegen', { titel: 'Pfanne', zutaten: ['1 TL Salz'] });
		await Promise.all([1, 2, 3, 4, 5, 6].map((n) => geht(t, 'rezepte.schritt_hinzufuegen', { rezept: 'Pfanne', satz: `${n} EL Sesamöl dazugeben` })));
		const r = await zeigen('Pfanne');
		expect(r.schritte).toHaveLength(6);
		expect(await db.$count(lebensmittel, eq(lebensmittel.name, 'Sesamöl'))).toBe(1);
	});

	it('ändern einen Schritt: Die Zeit folgt dem Satz, eine eigene bleibt', async () => {
		await geht(t, 'rezepte.anlegen', DAL);
		const { rezept: r } = await geht(t, 'rezepte.schritt_aendern', { rezept: 'Linsen-Dal', schritt: '2', text: 'Alles dazugeben, 30 Minuten köcheln' });
		expect(r.schritte[1]).toMatchObject({ dauer_sekunden: 1800, zutaten: [{ name: 'Linsen' }, { name: 'Kokosmilch' }] });
		const { rezept: z } = await geht(t, 'rezepte.schritt_aendern', { rezept: 'Linsen-Dal', schritt: r.schritte[2].id, text: 'Reis 5 Minuten waschen', wartet_auf: ['1'] });
		expect(z.schritte[2]).toMatchObject({ dauer_sekunden: 720, wartet_auf: [z.schritte[0].id] });
		expect((await geht(t, 'rezepte.schritt_aendern', { rezept: 'Linsen-Dal', schritt: '3', dauer_minuten: null, platz: null })).rezept.schritte[2]).toMatchObject({ dauer_sekunden: null, platz: null });
		expect((await befehl(t, 'rezepte.schritt_aendern', { rezept: 'Linsen-Dal', schritt: '9', text: 'x' })).daten.fehler).toMatch(/hat 4 Schritte/);
		expect((await befehl(t, 'rezepte.schritt_aendern', { rezept: 'Linsen-Dal', schritt: '1' })).status).toBe(400);
	});

	it('entfernen und ordnen Schritte, ohne den Ablauf zu zerreißen', async () => {
		const { rezept: r } = await geht(t, 'rezepte.anlegen', DAL);
		const [zwiebel, linsen, reis, ende] = r.schritte.map((s: Schritt) => s.id);
		const weg = (await geht(t, 'rezepte.schritt_entfernen', { rezept: r.id, schritt: '2', zutaten_behalten: true })).rezept;
		// Das Anrichten wartete auf die Linsen, jetzt auf das, worauf die gewartet haben.
		expect(weg.schritte[2].wartet_auf).toEqual([zwiebel, reis]);
		expect(weg.zutaten.map((z: { name: string }) => z.name)).toContain('Linsen');
		expect((await befehl(t, 'rezepte.schritte_ordnen', { rezept: r.id, reihe: ['3', '1'] })).daten.fehler).toMatch(/fehlt Schritt 2/);
		const neu = (await geht(t, 'rezepte.schritte_ordnen', { rezept: r.id, reihe: ['2', zwiebel, '3'] })).rezept;
		expect(neu.schritte.map((s: Schritt) => s.id)).toEqual([reis, zwiebel, ende]);
		expect(neu.schritte.map((s: Schritt) => s.id)).not.toContain(linsen);
	});

	it('ändern Zutaten nach Namen, bei mehreren nennt der Fehler die IDs', async () => {
		await geht(t, 'rezepte.anlegen', { titel: 'Teig', schritte: [{ text: '100 g Butter schmelzen' }, { text: '20 g Butter für die Form' }, { text: '300 g Mehl unterheben' }] });
		const { rezept: r } = await geht(t, 'rezepte.zutat_aendern', { rezept: 'Teig', zutat: 'mehl', menge: 350, ersatz: 'Dinkelmehl' });
		expect(r.schritte[2].zutaten[0]).toMatchObject({ name: 'Mehl', menge: 350, einheit: 'g' });
		const doppelt = await befehl(t, 'rezepte.zutat_aendern', { rezept: 'Teig', zutat: 'Butter', menge: 120 });
		expect(doppelt.status).toBe(409);
		expect(doppelt.daten.auswahl.map((a: { zusatz: string }) => a.zusatz)).toEqual(['Schritt 1', 'Schritt 2']);
		const eine = { rezept: 'Teig', zutat: doppelt.daten.auswahl[1].id };
		const umgezogen = (await geht(t, 'rezepte.zutat_aendern', { ...eine, schritt: '1', name: 'Margarine' })).rezept;
		expect(mengen(umgezogen.schritte[0].zutaten)).toEqual([['Butter', 100, 'g'], ['Margarine', 20, 'g']]);
		await geht(t, 'rezepte.zutat_entfernen', { rezept: 'Teig', zutat: 'Margarine' });
		expect((await befehl(t, 'rezepte.zutat_entfernen', { rezept: 'Teig', zutat: 'Margarine' })).status).toBe(404);
	});

	it('setzen ein Rezept ins Rezept, dessen Schritte dann nur dort zu ändern sind', async () => {
		const { rezept: b } = await geht(t, 'rezepte.anlegen', { titel: 'Béchamel', portionen: 4, schritte: [{ text: '40 g Butter schmelzen' }, { text: '500 ml Milch einrühren' }] });
		const { rezept: l } = await geht(t, 'rezepte.anlegen', { titel: 'Lasagne', portionen: 4, schritte: [{ text: 'Platten schichten' }, { text: '40 Minuten backen' }] });
		const { rezept: r, schritt_id } = await geht(t, 'rezepte.rezept_einfuegen', { rezept: 'Lasagne', anderes: 'Béchamel', portionen: 2, vor: '1' });
		expect(texte(r)).toEqual(['Butter schmelzen', 'Milch einrühren', 'Platten schichten', '40 Minuten backen']);
		expect(r.schritte[1].zutaten[0].menge).toBe(250);

		const fremd = await befehl(t, 'rezepte.schritt_aendern', { rezept: 'Lasagne', schritt: '2', text: 'x' });
		expect(fremd.status).toBe(409);
		expect(fremd.daten.fehler).toContain(`gehört zum Rezept „Béchamel“`);
		expect(fremd.daten.fehler).toContain(schritt_id);
		expect((await befehl(t, 'rezepte.zutat_aendern', { rezept: 'Lasagne', zutat: 'Milch', menge: 1 })).daten.fehler).toMatch(/gehört zum eingesetzten Rezept/);
		expect((await befehl(t, 'rezepte.rezept_einfuegen', { rezept: 'Béchamel', anderes: 'Lasagne' })).daten.fehler).toMatch(/in sich selbst/);

		// Das eingesetzte Rezept wandert als Ganzes, gleich mit welcher Nummer.
		expect(texte((await geht(t, 'rezepte.schritte_ordnen', { rezept: 'Lasagne', reihe: ['3', '1', '2', '4'] })).rezept)[0]).toBe('Platten schichten');
		expect(texte((await geht(t, 'rezepte.schritt_entfernen', { rezept: 'Lasagne', schritt: schritt_id })).rezept)).toHaveLength(2);
		expect([b.id, l.id].every(Boolean)).toBe(true);
	});

	it('hängen ein Foto an einen Schritt und nehmen es wieder ab', async () => {
		await geht(t, 'rezepte.anlegen', DAL);
		const wo = { rezept: 'Linsen-Dal', schritt: '2' };
		expect((await befehl(t, 'rezepte.schrittbild_zeigen', wo)).status).toBe(404);
		await geht(t, 'rezepte.schrittbild_setzen', { ...wo, bild: PNG.toString('base64') });
		expect((await geht(t, 'rezepte.schrittbild_zeigen', wo)).bild.typ).toBe('image/png');
		expect((await zeigen('Linsen-Dal')).schritte.map((s: { hat_bild: boolean }) => s.hat_bild)).toEqual([false, true, false, false]);
		await geht(t, 'rezepte.schrittbild_entfernen', wo);
		expect((await befehl(t, 'rezepte.schrittbild_entfernen', wo)).status).toBe(404);
		// Weg ist es erst, wenn auch keine Fassung es mehr braucht (`fotos_aufraeumen()`).
		expect(await db.$count(rezeptSchrittBild)).toBe(1);
	});
});

describe('Entwürfe, Fassungen, Varianten', () => {
	it('ein Entwurf steht in der Liste, geplant und gekocht wird er erst fertig', async () => {
		const { rezept: r } = await geht(t, 'rezepte.anlegen', { titel: 'Idee' });
		expect(r.entwurf).toBe(true);
		expect((await geht(t, 'rezepte.liste')).rezepte).toMatchObject([{ name: 'Idee', entwurf: true }]);
		expect(gezeigt['rezepte.liste']).toBe('Rezept | Vorrat\nIdee | Entwurf');
		for (const [name, mehr] of [['essensplan.planen', { datum: '2030-01-05' }], ['essensplan.auf_die_liste', {}], ['kochen.beginnen', {}]] as const) {
			const e = await befehl(t, name, { rezept: 'Idee', ...mehr });
			expect(e.status, name).toBe(404);
			expect(e.daten.fehler, name).toMatch(/Entwurf/);
		}
		expect((await geht(t, 'rezepte.fertig', { rezept: 'Idee' })).rezept.entwurf).toBe(false);
		await geht(t, 'kochen.beginnen', { rezept: 'Idee' });
	});

	it('eine Fassung lässt sich ansehen und zurückholen, eine Variante lebt für sich', async () => {
		const { rezept: r } = await geht(t, 'rezepte.anlegen', DAL);
		// Eine Fassung entsteht erst, wenn die letzte Änderung eine Weile her ist.
		await db.update(rezept).set({ geaendertAm: new Date(Date.now() - 3_600_000) }).where(eq(rezept.id, r.id));
		await geht(t, 'rezepte.schritt_entfernen', { rezept: 'Linsen-Dal', schritt: '4' });
		expect((await geht(t, 'rezepte.fassungen', { rezept: 'Linsen-Dal' })).fassungen).toMatchObject([{ nr: 1, anlass: 'bearbeitet', von: 'anna' }]);
		expect((await geht(t, 'rezepte.fassung_zeigen', { rezept: 'Linsen-Dal', fassung: '1' })).rezept.schritte).toHaveLength(4);
		expect((await befehl(t, 'rezepte.fassung_zeigen', { rezept: 'Linsen-Dal', fassung: '7' })).daten.fehler).toMatch(/Es gibt: 1/);
		expect((await geht(t, 'rezepte.fassung_zurueckholen', { rezept: 'Linsen-Dal', fassung: '1' })).rezept.schritte).toHaveLength(4);

		await geht(t, 'rezepte.variante_anlegen', { rezept: 'Linsen-Dal', titel: 'Dal scharf' });
		await geht(t, 'rezepte.zutat_hinzufuegen', { rezept: 'Dal scharf', eingabe: '1 Chili', schritt: '1' });
		expect((await zeigen('Linsen-Dal')).schritte[0].zutaten).toHaveLength(2);
		await geht(t, 'rezepte.loeschen', { rezept: 'Linsen-Dal' });
		expect((await geht(t, 'rezepte.liste')).rezepte.map((x: { name: string }) => x.name)).toEqual(['Dal scharf']);
	});
});
