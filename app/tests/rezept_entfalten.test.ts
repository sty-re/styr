/** Rezepte zum Kochen (lib/server/rezept_entfalten.ts) und was daraus gerechnet wird. */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db';
import { essensplan, lebensmittel, vorrat } from '#lib/server/db/schema';
import { neue_zutat, neuer_schritt, type Rezeptschritt } from '#lib/rezept_dokument';
import { abgehakt, seite_inhalt, seitenzahl } from '#lib/kochseiten';
import { kochablauf } from '#lib/kochablauf';
import { zeitplan } from '#lib/zeitplan';
import { bedarf_fuer, geplante_portionen } from '#lib/server/essensplan';
import { alles_vergessen, geraet_handlung, nachricht, wird_gekocht } from '#lib/server/kochen';
import { stand as waage_stand, waage_vergessen } from '#lib/server/waage';
import { rezept_anlegen } from '#lib/server/rezept_dokument';
import { rezept_entfalten } from '#lib/server/rezept_entfalten';
import { heute_als_text, tag_verschieben } from '#lib/termine';
import { ist_uuid } from '#lib/uuid';
import { leeren } from './hilfe';

beforeEach(async () => {
	alles_vergessen();
	waage_vergessen();
	await leeren();
});

const g = (name: string, menge: number, mehr = {}) => neue_zutat({ name, menge, einheit: 'g', ...mehr });
const rezept = (titel: string, schritte: Rezeptschritt[], portionen = 4, zutaten = [] as ReturnType<typeof g>[]) =>
	rezept_anlegen({ titel, portionen, schritte, zutaten }, { wer: null });

/** Béchamel (2 Portionen) steckt zweimal in der Lasagne, einmal ganz und einmal halb. */
async function lasagne() {
	const bechamel = await rezept(
		'Béchamel',
		[
			neuer_schritt({ text: 'Butter schmelzen.', zutaten: [g('Butter', 50)] }),
			neuer_schritt({ text: '200 ml Milch angießen.', dauer_s: 240, zutaten: [g('Mehl', 40), neue_zutat({ name: 'Lorbeerblatt', menge: 1, skaliert: false })] })
		],
		2
	);
	const id = await rezept('Lasagne', [
		neuer_schritt({ text: 'Mehl abwiegen.', zutaten: [g('Mehl', 100)] }),
		neuer_schritt({ abschnitt: 'Soße', unterrezept: { id: bechamel, faktor: 1 } }),
		neuer_schritt({ unterrezept: { id: bechamel, faktor: 0.5 }, text: 'Den Rest verteilen.', zutaten: [g('Käse', 150)] }),
		neuer_schritt({ text: 'Backen.', dauer_s: 2700 })
	]);
	return { id, bechamel };
}

describe('Entfalten', () => {
	it('setzt Rezepte im Rezept an ihre Stelle, rechnet um und zählt zusammen', async () => {
		const { id, bechamel } = await lasagne();
		const r = (await rezept_entfalten(id, 8))!;
		expect(r.schritte.map((s) => [s.abschnitt, s.text, s.aus?.id === bechamel])).toEqual([
			[null, 'Mehl abwiegen.', false],
			['Soße: Béchamel', 'Butter schmelzen.', true],
			[null, '400 ml Milch angießen.', true],
			['Béchamel', 'Butter schmelzen.', true],
			[null, '200 ml Milch angießen.', true],
			[null, 'Den Rest verteilen.', false],
			[null, 'Backen.', false]
		]);
		// 100·2 + 40·2 + 40·2·0,5; das Lorbeerblatt rechnet nicht mit.
		expect(r.liste.map((z) => [z.bezeichnung, z.menge, z.teile.length])).toEqual([
			['Mehl', 320, 3],
			['Butter', 150, 2],
			['Lorbeerblatt', 2, 2],
			['Käse', 300, 1]
		]);
	});

	it('jede Id kommt einmal vor, ist bei jedem Aufruf dieselbe und so lang wie jede andere', async () => {
		const { id } = await lasagne();
		const ids = async () => {
			const r = (await rezept_entfalten(id))!;
			return [...r.schritte.map((s) => s.id), ...r.zutaten.map((z) => z.id), ...r.liste.filter((z) => z.teile.length > 1).map((z) => z.id)];
		};
		const alle = await ids();
		expect(new Set(alle).size).toBe(alle.length);
		expect(alle.every(ist_uuid)).toBe(true);
		expect(await ids()).toEqual(alle);
	});

	it('Warten geht durch Rezepte hindurch, auch durch leere Schritte', async () => {
		const { bechamel } = await lasagne();
		const a = neuer_schritt({ text: 'A' });
		const innen = neuer_schritt({ unterrezept: { id: bechamel, faktor: 1 }, nach: [] });
		const leer = neuer_schritt({ nach: [a.id, innen.id] });
		const r = (await rezept_entfalten(await rezept('X', [a, innen, leer, neuer_schritt({ text: 'Z' })])))!;
		const nr = (id: string) => r.schritte.findIndex((s) => s.id === id);
		expect(r.schritte.map((s) => [s.text.slice(0, 6), s.nach.map(nr)])).toEqual([
			['A', []],
			['Butter', []],
			['200 ml', [1]],
			['Z', [0, 2]]
		]);
		expect(zeitplan(r.schritte).zeilen).toHaveLength(4);
	});

	it('gibt es nicht: null', async () => {
		expect(await rezept_entfalten(crypto.randomUUID())).toBeNull();
	});
});

describe('Bedarf mit Portionen', () => {
	it('jeder Eintrag rechnet mit seiner eigenen Zahl, auch im Rezept darin', async () => {
		const { id } = await lasagne();
		const heute = heute_als_text();
		const morgen = tag_verschieben(heute, 1);
		const [mehl] = (await db.select().from(lebensmittel)).filter((l) => l.name === 'Mehl');
		await db.insert(vorrat).values({ lebensmittelId: mehl.id, menge: 300, einheit: 'g' });
		await db.insert(essensplan).values([
			{ datum: heute, rezeptId: id },
			{ datum: morgen, rezeptId: id, portionen: 8 }
		]);
		const von = async (tage: string[]) => (await bedarf_fuer(tage)).find((b) => b.name === 'Mehl');
		expect(await von([heute])).toMatchObject({ menge: 160, zustand: 'da', rezepte: ['Lasagne'] });
		expect(await von([heute, morgen])).toMatchObject({ menge: 480, vorhanden: 300, zustand: 'knapp' });
		expect(await geplante_portionen(id)).toBeNull();
		expect(await geplante_portionen(id, morgen)).toBe(8);
	});
});

describe('Kochmodus und Waage zeigen dasselbe', () => {
	it('Portionen der Sitzung, Seiten je Schritt, Haken an zusammengezählten Zutaten', async () => {
		const { id } = await lasagne();
		const wer = { id: 'a', name: 'Anna', farbe: '#d13438', bildUrl: null };
		const s = nachricht(id, wer, { art: 'abgleichen', geraet: 'tel', sitzung: null, portionen: 8, seite: 0, haken: [], timer: [] })!.stand!;
		const r = (await rezept_entfalten(id, 8))!;
		expect(seitenzahl(r)).toBe(8);
		expect((await waage_stand()).kochen).toMatchObject({ seiten: 8, wiegen: [{ name: 'Mehl', ziel_g: 320 }, {}, {}] });

		// Das Mehl ist auf der Zutatenseite abgewogen, also auch im ersten Schritt.
		geraet_handlung(id, s.sitzung, { art: 'haken', id: r.liste[0].id, an: true });
		geraet_handlung(id, s.sitzung, { art: 'seite', seite: 1 });
		expect((await waage_stand()).kochen).toMatchObject({ text: 'Mehl abwiegen.', wiegen: [{ name: 'Mehl', ziel_g: 200, erledigt: true }] });
		expect(abgehakt(r.schritte[0].zutaten[0].id, [r.liste[0].id], r.liste)).toBe(true);
		expect(abgehakt(r.liste[1].id, [r.liste[0].id], r.liste)).toBe(false);
		expect(await wird_gekocht()).toMatchObject([{ schritt: 1, schritte: 7, text: 'Mehl abwiegen.' }]);
	});

	it('eine Zutat ohne Menge steht nur da, wenn der Satz sie nicht nennt; geänderte Zeit gilt vor dem Satz', async () => {
		const id = await rezept('Suppe', [
			neuer_schritt({ text: 'Brühe 10 Minuten kochen.', dauer_s: 900, zutaten: [neue_zutat({ name: 'Brühe' }), neue_zutat({ name: 'Liebstöckel' })] })
		]);
		const inhalt = seite_inhalt((await rezept_entfalten(id))!, 1);
		expect(inhalt.zutaten.map((z) => z.bezeichnung)).toEqual(['Liebstöckel']);
		expect(inhalt.art === 'schritt' && inhalt.anzeige.zeiten).toEqual([{ text: '15 Min.', sekunden: 900 }]);
	});
	it('entfernte Zeit und Hitze sind auch beim Kochen weg, selbst wenn der Satz sie nennt', async () => {
		const id = await rezept('Suppe', [neuer_schritt({ text: 'Bei 180 °C 10 Minuten backen.', dauer_s: null, grad: null, hitze: null })]);
		const inhalt = seite_inhalt((await rezept_entfalten(id))!, 0);
		expect(inhalt.art === 'schritt' && [inhalt.anzeige.zeiten, inhalt.anzeige.hitze]).toEqual([[], []]);
	});
	it('rechnet eine feste Menge auch im Satz nicht um', async () => {
		const id = await rezept('Suppe', [
			neuer_schritt({ text: '1 1/2 l Brühe und 2 g Safran dazu.', zutaten: [neue_zutat({ name: 'Brühe', menge: 1.5, einheit: 'l' }), g('Safran', 2, { skaliert: false })] })
		]);
		expect((await rezept_entfalten(id, 8))!.schritte[0].text).toBe('3 l Brühe und 2 g Safran dazu.');
	});
	it('eine feste und eine mitrechnende Menge derselben Zutat verwechselt der Satz nicht', async () => {
		const id = await rezept('Kuchen', [
			neuer_schritt({ text: 'Form mit 10 g Butter fetten.', zutaten: [g('Butter', 10, { skaliert: false })] }),
			neuer_schritt({ text: '10 g Butter schmelzen.', zutaten: [g('Butter', 10)] }),
			neuer_schritt({ text: 'Mit den 10 g Butter bestreichen.' })
		]);
		// Wo keine Zutat am Schritt steht, gilt die feste aus dem Rezept.
		expect((await rezept_entfalten(id, 8))!.schritte.map((s) => s.text)).toEqual(['Form mit 10 g Butter fetten.', '20 g Butter schmelzen.', 'Mit den 10 g Butter bestreichen.']);
	});
	it('„etwas Mehl“ neben 500 g Mehl verdeckt nicht, dass Mehl fehlt', async () => {
		const id = await rezept('Brot', [
			neuer_schritt({ text: 'Kneten.', zutaten: [g('Mehl', 500)] }),
			neuer_schritt({ text: 'Bestäuben.', zutaten: [neue_zutat({ name: 'Mehl', einheit: 'g' })] })
		]);
		const [mehl] = await db.select().from(lebensmittel);
		await db.insert(vorrat).values({ lebensmittelId: mehl.id, menge: 100, einheit: 'g' });
		await db.insert(essensplan).values({ datum: heute_als_text(), rezeptId: id });
		expect(await bedarf_fuer([heute_als_text()])).toMatchObject([{ name: 'Mehl', menge: 500, vorhanden: 100, zustand: 'knapp' }]);
	});
});

describe('Ablauf mit laufenden Timern', () => {
	it('hat für zwei Timer eines Schritts zwei Schlüssel und für einen ohne Schritt keine Zeile', async () => {
		const id = await rezept('Suppe', [neuer_schritt({ text: 'Köcheln.', dauer_s: 600 }), neuer_schritt({ text: 'Würzen.' }), neuer_schritt({ text: 'Servieren.' })]);
		const { schritte } = (await rezept_entfalten(id))!;
		const laeuft = (nr: string, schritt: string) => ({ id: nr, schritt, ende: 1000, fertig: false });
		const zeilen = kochablauf({
			schritte,
			plan: zeitplan(schritte),
			stelle: 1,
			seit: 0,
			essen: null,
			timer: [laeuft('a', schritte[0].id), laeuft('b', schritte[0].id), laeuft('c', crypto.randomUUID())]
		});
		expect(zeilen.filter((z) => z.art === 'laeuft').map((z) => z.schluessel)).toEqual(['timer-a', 'timer-b']);
		expect(new Set(zeilen.map((z) => z.schluessel)).size).toBe(zeilen.length);
	});
});
