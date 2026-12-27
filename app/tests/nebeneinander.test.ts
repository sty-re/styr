/**
 * Zwei Leute an derselben Sache (2026-12-27): Was der eine ändert, soll das
 * offene Blatt des anderen nicht zurückdrehen, und dieselbe Ware steht nie
 * zweimal am selben Ort. Der wirklich gleiche Moment steht in zugleich.test.ts.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, essensplan, kauf, lebensmittel, produkt, vorrat, vorratBuchung, vorratCharge } from '#lib/server/db/schema';
import { packung_aendern, vorrat_eintragen, zeile_bearbeiten } from '#lib/server/bestand';
import { lagerort_anlegen, lagerort_entfernen } from '#lib/server/lagerorte';
import { posten_eintragen_daten, posten_umschalten } from '#lib/server/liste';
import { buchen, zuruecknehmen } from '#lib/server/vorrat';
import { erledigt_merken, schon_da } from '#lib/server/schon_da';
import { zahl_genau, zahl_zeigen } from '#lib/menge';
import { actions as essen } from '../src/routes/essen/+page.server';
import { actions as liste } from '../src/routes/liste/+page.server';
import { actions as seite } from '../src/routes/vorrat/+page.server';
import { aktion, leeren, rezept_aus_text } from './hilfe';
import { bedarf_fuer_rezept } from '#lib/server/essensplan';

beforeEach(leeren);

const rein = async (eingabe: string, ort = 'kueche') => {
	const r = await vorrat_eintragen({ eingabe, ort }, undefined);
	return (await db.select().from(vorrat).where(eq(vorrat.id, r.vorrat_id!)))[0];
};
const packung = async (vorratId: string) => (await db.select().from(vorratCharge).where(eq(vorratCharge.vorratId, vorratId)))[0];
const da = async () => (await db.select().from(vorrat)).map((v) => `${v.menge} ${v.einheit} ${v.ort}`).sort();
const raus = (vorratId: string, menge: number) => buchen({ vorratId, menge: -menge, quelle: 'hand' });

describe('Eine Packung im Blatt', () => {
	it('nur das Datum geändert: Was inzwischen herausgenommen wurde, bleibt draußen', async () => {
		const v = await rein('6 Packungen Nudeln');
		const c = await packung(v.id);
		await raus(v.id, 2);
		expect(await aktion(seite, 'charge_sichern', { id: c.id, vorrat: v.id, art: 'mhd', nur_monat: '', datum: '2027-03-01' })).toEqual({ erfolg: true });
		expect(await da()).toEqual(['4 Packung kueche']);
		expect((await packung(v.id)).haltbarBis?.toISOString().slice(0, 10)).toBe('2027-03-01');
	});

	it('die Menge geändert, und sie stimmt nicht mehr: sagen statt überschreiben, beim zweiten Mal gilt es', async () => {
		const v = await rein('6 Packungen Nudeln');
		const c = await packung(v.id);
		await raus(v.id, 2);
		const felder = { id: c.id, vorrat: v.id, art: 'mhd', nur_monat: '', datum: '', menge: '5', menge_vorher: '6' };
		const nein = await aktion(seite, 'charge_sichern', felder);
		expect(nein).toMatchObject({ status: 409, data: { menge: 4, fehler: 'Inzwischen sind es 4 Packungen. Stimmt deine Zahl noch, noch einmal sichern.' } });
		expect(await da()).toEqual(['4 Packung kueche']);
		expect(await aktion(seite, 'charge_sichern', { ...felder, menge_vorher: '4' })).toEqual({ erfolg: true });
		expect(await da()).toEqual(['5 Packung kueche']);
	});

	it('dieselbe Menge zweimal gesichert bucht einmal', async () => {
		const v = await rein('1000 g Mehl');
		const c = await packung(v.id);
		for (let i = 0; i < 2; i++) await packung_aendern(v.id, c.id, { menge: 900, menge_vorher: 1000 }, undefined);
		expect(await da()).toEqual(['900 g kueche']);
	});

	it('kleine Mengen stehen ungerundet im Feld', () => {
		expect([0.195, 0.004, 0.125, 1.5, 6].map(zahl_genau)).toEqual(['0,195', '0,004', '0,125', '1,5', '6']);
		// Auf „0“ gerundet sähe die Packung leer aus.
		expect([0.195, 0.004, 0, 0.1 + 0.2].map(zahl_zeigen)).toEqual(['0,2', '0,004', '0', '0,3']);
	});
});

describe('Eine Zeile bearbeiten', () => {
	it('ändert nur, was mitgeschickt wird', async () => {
		const v = await rein('2 Dosen Mais', 'hwr');
		await zeile_bearbeiten(v.id, { mindestmenge: 3 }, undefined);
		await aktion(seite, 'bearbeiten', { id: v.id, kategorie: 'konserven' });
		const [z] = await db.select().from(vorrat);
		expect([z.mindestmenge, z.ort]).toEqual([3, 'hwr']);
	});

	it('nennt die Seite, was jemand geändert hat, gilt nur das, auch wenn sie alles mitschickt', async () => {
		const v = await rein('2 Dosen Mais', 'hwr');
		await zeile_bearbeiten(v.id, { mindestmenge: 3 }, undefined);
		const alles = { id: v.id, mindestmenge: '', ort: 'kueche', kategorie: 'getraenke' };
		await aktion(seite, 'bearbeiten', { ...alles, geaendert: 'kategorie' });
		const lesen = async () => (await db.select({ min: vorrat.mindestmenge, ort: vorrat.ort, kategorie: lebensmittel.kategorie }).from(vorrat).innerJoin(lebensmittel, eq(lebensmittel.id, vorrat.lebensmittelId)))[0];
		expect(await lesen()).toEqual({ min: 3, ort: 'hwr', kategorie: 'getraenke' });
		await aktion(seite, 'bearbeiten', { ...alles, kategorie: 'backwaren', geaendert: '' });
		expect((await lesen()).kategorie).toBe('getraenke');
		// Eine Seite von vorher nennt nichts. Dann gilt, was sie schickt, wie bisher.
		await aktion(seite, 'bearbeiten', alles);
		expect(await lesen()).toEqual({ min: null, ort: 'kueche', kategorie: 'getraenke' });
	});

	it('an den Ort, an dem es schon liegt: eine Zeile, mit Packungen, Mindestmenge und Verlauf von beiden', async () => {
		const hier = await rein('3 Dosen Mais', 'hwr');
		const dort = await rein('2 Dosen Mais', 'kueche');
		await zeile_bearbeiten(dort.id, { mindestmenge: 4 }, undefined);
		await zeile_bearbeiten(hier.id, { ort: 'kueche' }, undefined);
		const [z, ...rest] = await db.select().from(vorrat);
		expect(rest).toEqual([]);
		expect([z.id, z.menge, z.mindestmenge, z.ort]).toEqual([hier.id, 5, 4, 'kueche']);
		// Was einmal an der anderen Zeile gebucht wurde, lässt sich weiter zurücknehmen.
		const [zwei] = await db.select().from(vorratBuchung).where(and(eq(vorratBuchung.menge, 2), eq(vorratBuchung.quelle, 'hand')));
		await zuruecknehmen(zwei.id);
		expect(await da()).toEqual(['3 Dose kueche']);
	});

	it('andere Einheit bleibt eine eigene Zeile', async () => {
		const a = await rein('1 l Milch', 'hwr');
		await rein('500 ml Milch', 'kueche');
		await zeile_bearbeiten(a.id, { ort: 'kueche' }, undefined);
		expect(await da()).toEqual(['1 l kueche', '500 ml kueche']);
	});
});

describe('Dieselbe Ware wird eine Zeile', () => {
	it('wenn ihr Lagerort entfernt wird', async () => {
		await lagerort_anlegen('Keller');
		const orte = await db.query.lagerort.findMany();
		const keller = orte.find((o) => o.name === 'Keller')!.schluessel;
		await rein('3 Dosen Mais', keller);
		await rein('1 kg Reis', keller);
		await rein('2 Dosen Mais', 'kueche');
		await lagerort_entfernen(keller, 'kueche');
		expect(await da()).toEqual(['1 kg kueche', '5 Dose kueche']);
	});

	it('nach „Rückgängig“, wenn sie inzwischen neu dasteht', async () => {
		const v = await rein('6 Eier');
		const weg = (await aktion(seite, 'entfernen', { id: v.id })) as { geloescht: unknown[] };
		await rein('10 Eier');
		expect(await aktion(seite, 'wiederherstellen', { zeilen: JSON.stringify(weg.geloescht) })).toEqual({ erfolg: true });
		expect(await da()).toEqual(['16 Stück kueche']);
	});
});

describe('Eintragen', () => {
	it.each(['0 Eier', '0,0004 kg Salz', '-2 Eier', '– 3 Eier'])('„%s“ fragt nach der Menge, statt nichts oder Unsinn einzutragen', async (eingabe) => {
		expect(await aktion(seite, 'hinzufuegen', { eingabe })).toMatchObject({ status: 400 });
		expect(await db.select().from(lebensmittel)).toEqual([]);
	});

	it('mit demselben Schlüssel zweimal steht es einmal da, auf der Liste, im Vorrat und im Plan', async () => {
		const zweimal = async (actions: typeof liste | typeof seite | typeof essen, name: string, felder: Record<string, string>) => {
			const wie = { ...felder, schluessel: crypto.randomUUID() };
			const [a, b] = await Promise.all([aktion(actions, name, wie), aktion(actions, name, wie)]);
			expect([a, b]).toEqual([expect.objectContaining({ erfolg: true }), a]);
			// Auch noch eine Weile danach.
			expect(await aktion(actions, name, wie)).toEqual(a);
		};
		await zweimal(liste, 'hinzufuegen', { eingabe: '2 Dosen Mais' });
		await zweimal(seite, 'hinzufuegen', { eingabe: '6 Eier', ort: 'kueche' });
		await zweimal(essen, 'planen', { datum: '2027-01-05', freitext: 'Reste' });
		expect([(await db.select().from(einkaufsposten)).length, await da(), (await db.select().from(essensplan)).length]).toEqual([1, ['6 Stück kueche'], 1]);
	});

	it('was scheiterte, zählt nicht: Beim nächsten Mal gilt derselbe Schlüssel', async () => {
		const wie = { eingabe: 'x'.repeat(130), ort: 'kueche', schluessel: 'schluessel-lang' };
		expect(await aktion(seite, 'hinzufuegen', { ...wie, eingabe: '0 Eier' })).toMatchObject({ status: 400 });
		expect(await aktion(seite, 'hinzufuegen', { ...wie, eingabe: '6 Eier' })).toMatchObject({ erfolg: true });
		expect(await da()).toEqual(['6 Stück kueche']);
	});

	it('ist es inzwischen gelöscht, ist es noch einmal gemeint und steht danach einmal da, egal wie oft', async () => {
		const [a, b, c] = Array.from({ length: 3 }, () => crypto.randomUUID());
		await aktion(liste, 'hinzufuegen', { eingabe: '2 Dosen Mais', schluessel: a });
		await db.delete(einkaufsposten);
		await aktion(liste, 'hinzufuegen', { eingabe: '2 Dosen Mais', schluessel: a });
		expect(await db.select().from(einkaufsposten)).toHaveLength(1);
		// Im Wagen: Es kam an.
		await posten_umschalten(a, undefined, true);
		await aktion(liste, 'hinzufuegen', { eingabe: '2 Dosen Mais', schluessel: a });
		expect((await db.select().from(einkaufsposten)).map((p) => p.erledigt)).toEqual([true]);
		// Aus dem Wagen geräumt: Unter dieser Id steht schon ein Kauf, der nächste braucht seinen eigenen.
		await db.delete(einkaufsposten);
		for (let i = 0; i < 3; i++) await aktion(liste, 'hinzufuegen', { eingabe: '2 Dosen Mais', schluessel: a });
		const [p, ...mehr] = await db.select().from(einkaufsposten);
		expect(mehr).toEqual([]);
		await posten_umschalten(p.id, undefined, true);
		expect(await db.select().from(kauf)).toHaveLength(2);
		await aktion(seite, 'hinzufuegen', { eingabe: '6 Eier', ort: 'kueche', schluessel: b });
		const [z] = await db.select().from(vorrat);
		await aktion(seite, 'entfernen', { id: z.id });
		for (let i = 0; i < 3; i++) await aktion(seite, 'hinzufuegen', { eingabe: '6 Eier', ort: 'kueche', schluessel: b });
		expect(await da()).toEqual(['6 Stück kueche']);
		await aktion(essen, 'planen', { datum: '2027-01-05', freitext: 'Reste', schluessel: c });
		await db.delete(essensplan);
		await aktion(essen, 'planen', { datum: '2027-01-05', freitext: 'Reste', schluessel: c });
		expect(await db.select().from(essensplan)).toHaveLength(1);
	});

	it('„1 Würfel Hefe“ ist Hefe, außer jemand führt „Würfel Hefe“ schon', async () => {
		await rein('1 Würfel Hefe');
		await db.insert(lebensmittel).values({ name: 'Blatt Gelatine', standardEinheit: 'Stück' });
		await rein('6 Blatt Gelatine');
		await aktion(liste, 'hinzufuegen', { eingabe: '12 Blatt Gelatine' });
		expect((await db.select().from(lebensmittel)).map((l) => l.name).sort()).toEqual(['Blatt Gelatine', 'Hefe']);
		expect(await da()).toEqual(['1 Würfel kueche', '6 Stück kueche']);
		expect((await db.select().from(einkaufsposten)).map((p) => `${p.menge} ${p.einheit}`)).toEqual(['12 Stück']);
		// Auch ein neues Rezept findet sie.
		const id = await rezept_aus_text({ titel: 'Creme', zutaten: ['3 Blatt Gelatine', '1 Würfel Hefe'], anleitung: 'Alles auflösen.' });
		expect((await bedarf_fuer_rezept(id)).map((b) => `${b.name} ${b.zustand}`).sort()).toEqual(['Blatt Gelatine da', 'Hefe da']);
	});

	it.each(['Blätter Gelatine', 'Stiele Petersilie', 'Knollen Fenchel', 'Stengel Basilikum'])('auch in der Mehrzahl: „%s“', async (name) => {
		await db.insert(lebensmittel).values({ name, standardEinheit: 'Stück' });
		await rein(`3 ${name}`);
		await aktion(liste, 'hinzufuegen', { eingabe: `3 ${name}` });
		await rezept_aus_text({ titel: 'Probe', zutaten: [`3 ${name}`], anleitung: 'Rühren.' });
		expect((await db.select().from(lebensmittel)).map((l) => l.name)).toEqual([name]);
	});

	it('„Packung Nudeln“ ohne Zahl macht aus „1 Packung Nudeln“ keine andere Ware', async () => {
		await rein('1 Packung Nudeln');
		await aktion(liste, 'hinzufuegen', { eingabe: 'Packung Nudeln' });
		await rein('1 Packung Nudeln');
		expect(await da()).toEqual(['2 Packung kueche']);
		// Auch, wenn die ohne Zahl zuerst da war.
		await leeren();
		await db.insert(lebensmittel).values({ name: 'Packung Nudeln', standardEinheit: 'Stück' });
		await rein('1 Packung Nudeln');
		expect(await da()).toEqual(['1 Packung kueche']);
	});

	it('Zahlen über die Schnittstelle bleiben Zahlen: 1,125 kg wird nicht 1125', async () => {
		for (const [name, menge] of [['Safran', 0.125], ['Braten', 1.125]] as const) await posten_eintragen_daten({ name, menge, einheit: 'kg' }, undefined);
		expect((await db.select().from(einkaufsposten)).map((p) => `${p.menge} ${p.einheit}`).sort()).toEqual(['0.125 kg', '1.125 kg']);
	});
});

describe('Hauscodes', () => {
	const code = async (name: string, je_scan: string) => {
		const [l] = await db.select().from(lebensmittel).where(eq(lebensmittel.name, name));
		return ((await aktion(seite, 'hauscode_neu', { lebensmittel: l.id, je_scan })) as { hauscode: string }).hauscode;
	};
	const einheit = async (c: string) => (await db.select().from(produkt).where(eq(produkt.code, c)))[0].einheit;

	it('„1 Brot“ zählt ein Stück, eine Einheit, in der es im Vorrat steht, bleibt', async () => {
		await rein('2 Brot');
		await rein('1 Kranz Feigen');
		expect(await einheit(await code('Brot', '1 Brot'))).toBe('Stück');
		expect(await einheit(await code('Brot', '3'))).toBe('Stück');
		await db.update(vorrat).set({ einheit: 'Kranz' }).where(eq(vorrat.menge, 1));
		const [feigen] = (await db.select().from(lebensmittel)).filter((l) => /Feigen/.test(l.name));
		expect(await einheit(await code(feigen.name, '1 Kranz'))).toBe('Kranz');
	});

	it('die Nummer eines gelöschten gibt es nicht noch einmal: Das Etikett klebt vielleicht noch', async () => {
		await rein('2 Brot');
		await rein('1 Kuchen');
		const alt = await code('Brot', '1 Stück');
		const [p] = await db.select().from(produkt);
		const weg = (await aktion(seite, 'code_loeschen', { id: p.id })) as { geloescht: unknown[] };
		const neu = await code('Kuchen', '1 Stück');
		expect([alt, neu]).toEqual(['STRH0001', 'STRH0002']);
		expect(await aktion(seite, 'code_wiederherstellen', { zeilen: JSON.stringify(weg.geloescht) })).toEqual({ erfolg: true });
		const [brot] = await db.select().from(lebensmittel).where(eq(lebensmittel.name, 'Brot'));
		expect((await db.select().from(produkt).where(eq(produkt.code, alt)))[0].lebensmittelId).toBe(brot.id);
	});
});

describe('Der Wagen', () => {
	const posten = async () => (await db.select().from(einkaufsposten)).map((p) => p.id);
	const in_den_wagen = async (eingabe: string) => {
		await aktion(liste, 'hinzufuegen', { eingabe });
		const [p] = (await db.select().from(einkaufsposten)).filter((x) => !x.erledigt);
		await posten_umschalten(p.id, undefined, true);
		return p.id;
	};

	it.each(['aufraeumen', 'einraeumen'])('%s nimmt nur mit, was jemand vor sich hatte', async (was) => {
		await rein('1 l Milch');
		await rein('1 Butter');
		const milch = await in_den_wagen('2 l Milch');
		// In diesem Moment hakt noch jemand Butter ab.
		const butter = await in_den_wagen('1 Butter');
		const r = (await aktion(liste, was, { gesehen: milch })) as { geloescht: { id: string }[] };
		expect(r.geloescht.map((p) => p.id)).toEqual([milch]);
		expect(await posten()).toEqual([butter]);
		expect((await db.select().from(kauf).where(eq(kauf.postenId, butter)))[0].eingeraeumtAm).toBeNull();
	});

	it('ein Haken, dessen Antwort verloren ging, kommt nicht wieder, wenn ihn inzwischen jemand zurücknahm', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Butter' });
		const [id] = await posten();
		const haken = { id, ziel: 'ja', schluessel: 'a1b2c3d4-0000-4000-8000-000000000001' };
		await aktion(liste, 'umschalten', haken);
		await posten_umschalten(id, undefined, false);
		expect(await aktion(liste, 'umschalten', haken)).toEqual({ erfolg: true });
		expect((await db.select().from(einkaufsposten))[0].erledigt).toBe(false);
	});

	it('merkt sich nur, was wirklich geschah', async () => {
		const schluessel = 'a1b2c3d4-0000-4000-8000-000000000002';
		expect(await aktion(liste, 'umschalten', { id: '00000000-0000-4000-8000-000000000000', ziel: 'ja', schluessel })).toMatchObject({ status: 404 });
		expect([schon_da(schluessel), schon_da(null)]).toEqual([false, false]);
		erledigt_merken(schluessel);
		expect(schon_da(schluessel)).toBe(true);
	});

	it.each(['umschalten', 'entfernen', 'menge', 'kategorie', 'laden'])('eine krumme Kennung bei „%s“ ist eine falsche Angabe, kein Fehler von Styr', async (was) => {
		expect(await aktion(liste, was, { id: 'x', menge: '1', kategorie: 'obst', laden: '' })).toMatchObject({ status: 400 });
	});

	it('mehr als 200 Zeilen kommen mit „Rückgängig“ alle wieder', async () => {
		await db.insert(einkaufsposten).values(Array.from({ length: 260 }, (_, i) => ({ freitext: `Sache ${i}`, erledigt: true })));
		const r = (await aktion(liste, 'aufraeumen')) as { geloescht: unknown[] };
		await aktion(liste, 'wiederherstellen', { zeilen: JSON.stringify(r.geloescht) });
		expect(await posten()).toHaveLength(260);
	});

	it('eine krumme Zeile beim Wiederherstellen hält die anderen nicht auf', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Butter' });
		const [p] = await db.select().from(einkaufsposten);
		await db.delete(einkaufsposten);
		const zeilen = JSON.stringify([{ ...p, id: 'krumm' }, { ...p, hinzugefuegtAm: 'gestern' }, p]);
		expect(await aktion(liste, 'wiederherstellen', { zeilen })).toEqual({ erfolg: true });
		expect(await posten()).toEqual([p.id]);
	});
});
