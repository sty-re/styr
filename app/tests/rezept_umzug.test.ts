/**
 * Umzug vom freien Text in Schritte (lib/server/rezept_umzug.ts). Hier
 * darf nichts verloren gehen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { lebensmittel, rezept, rezeptFassung, rezeptSchrittBild, rezeptZutat } from '#lib/server/db/schema';
import { dokument_lesen, dokument_sichern, fassungen_lesen } from '#lib/server/rezept_dokument';
import { rezepte_umziehen } from '#lib/server/rezept_umzug';
import { alle_zutaten } from '#lib/rezept_dokument';
import { zutaten_lesen } from '#lib/rezept_lesen';
import { lebensmittel_finden } from '#lib/server/lebensmittel';
import { rezepte } from './daten';
import { leeren } from './hilfe';

let warnung: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
	await leeren();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	warnung = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const FRUEHER = new Date('2026-11-01T10:00:00Z');

/** Ein Rezept, wie es vor dem Umzug in der Datenbank stand. */
async function altes(anleitung: string | null, zutaten: string[] = [], titel = 'Altes Rezept') {
	const [r] = await db.insert(rezept).values({ titel, anleitung, geaendertAm: FRUEHER }).returning();
	for (const [position, z] of zutaten_lesen(zutaten).entries()) {
		const frei = z.name.includes('Salz');
		const l = frei ? null : await lebensmittel_finden(z.name, z.einheit);
		await db
			.insert(rezeptZutat)
			.values({ rezeptId: r.id, lebensmittelId: l?.id ?? null, freitext: frei ? z.name : null, menge: z.menge, einheit: z.einheit, position });
	}
	return r.id;
}
const foto = async (rezeptId: string, nr: number, schrittText: string) =>
	(await db.insert(rezeptSchrittBild).values({ rezeptId, nr, schrittText, daten: new Uint8Array([nr]), groesse: 1 }).returning())[0].id;
const dok = async (id: string) => (await dokument_lesen(id))!.dokument;
const alter_stand = async (id: string) =>
	(await db.select().from(rezeptFassung).where(eq(rezeptFassung.rezeptId, id))).map((f) => f.inhalt.vor_dem_umzug);

describe('Umzug in Schritte', () => {
	it('je Satz ein Schritt, mit Abschnitt, Zutaten, Zeit, Hitze und Foto', async () => {
		const text = 'Soße:\r\n\r\n1. Zwiebeln würfeln. Bei mittlerer Hitze 5 Minuten anschwitzen.\r\n\r\nBacken:\r\n\r\n2. Mit Käse bei 180 °C Umluft 45 Minuten backen.';
		const id = await altes(text, ['200 g Käse', '2 Zwiebeln', 'Salz und Pfeffer', '1 l Milch']);
		const f = await foto(id, 1, 'Mit Käse bei 180 °C Umluft 45 Minuten backen.');
		expect(await rezepte_umziehen()).toBe(1);

		const d = await dok(id);
		expect(d.schritte.map((s) => [s.abschnitt, s.text, s.dauer_s, s.grad, s.hitze, s.zutaten.map((z) => z.name), s.bildId])).toEqual([
			['Soße', 'Zwiebeln würfeln.', null, null, null, ['Zwiebeln'], null],
			[null, 'Bei mittlerer Hitze 5 Minuten anschwitzen.', 300, null, 'mittlere Hitze', [], null],
			['Backen', 'Mit Käse bei 180 °C Umluft 45 Minuten backen.', 2700, 180, 'Umluft', ['Käse'], f]
		]);
		// Was kein Satz nennt, bleibt, auch der Freitext.
		expect(d.zutaten.map((z) => [z.name, z.lebensmittelId === null])).toEqual([
			['Salz und Pfeffer', true],
			['Milch', false]
		]);

		const [r] = await db.select().from(rezept);
		expect(r).toMatchObject({ anleitung: null, geaendertAm: FRUEHER });
		const [alt] = await alter_stand(id);
		expect(alt?.anleitung).toBe(text);
		expect(alt?.zutaten).toHaveLength(4);
		expect(alt?.fotos).toEqual([{ id: f, nr: 1, schritt_text: 'Mit Käse bei 180 °C Umluft 45 Minuten backen.' }]);
	});

	it('die Testrezepte behalten jede Zutat und jedes Wort, auch zweimal hintereinander und zugleich', async () => {
		const ids: string[] = [];
		for (const r of rezepte) ids.push(await altes(r.anleitung, r.zutaten, r.titel));
		await Promise.all([rezepte_umziehen(), rezepte_umziehen()]);
		const einmal = await Promise.all(ids.map(dok));
		expect(await rezepte_umziehen()).toBe(0);
		expect(await Promise.all(ids.map(dok))).toEqual(einmal);
		expect(await db.select().from(rezeptFassung)).toHaveLength(rezepte.length);

		for (const [i, r] of rezepte.entries()) {
			expect(einmal[i].schritte.map((s) => s.text).join(' ')).toBe(r.anleitung);
			expect(alle_zutaten(einmal[i]).map((z) => [z.menge, z.name]).sort()).toEqual(zutaten_lesen(r.zutaten).map((z) => [z.menge, z.name]).sort());
		}
	});

	it.each([
		['leer', '  \n ', []],
		['nur Überschriften', 'Teig:\n\nBelag:', ['Teig: Belag:']],
		['eine Überschrift am Ende', 'Kneten.\n\nBelag:', ['Kneten.', 'Belag:']],
		['ein Absatz', 'Alles mischen und backen', ['Alles mischen und backen']],
		['Nummern und Windows-Zeilen', '1. Rühren.\r\n2) Backen.\r\n3.Essen.', ['Rühren.', 'Backen.', 'Essen.']],
		['krumme Zeit', '2,33 Minuten rühren.', ['2,33 Minuten rühren.']]
	])('%s', async (_, text, erwartet) => {
		const id = await altes(text, ['500 g Mehl']);
		await rezepte_umziehen();
		const d = await dok(id);
		expect(d.schritte.map((s) => s.text)).toEqual(erwartet);
		expect(alle_zutaten(d).map((z) => z.name)).toEqual(['Mehl']);
		expect((await alter_stand(id))[0]?.anleitung).toBe(text);
	});

	it('ein Rezept ohne Text bleibt, wie es ist', async () => {
		const id = await altes(null, ['500 g Mehl']);
		expect(await rezepte_umziehen()).toBe(0);
		expect((await dok(id)).zutaten).toHaveLength(1);
	});

	it('ein Foto ohne Schritt bleibt liegen und wird gemeldet, auch nach späterem Sichern', async () => {
		const id = await altes('Kochen.');
		const erstes = await foto(id, 0, 'Kochen.');
		const doppelt = await foto(id, 0, 'Kochen.');
		const verwaist = await foto(id, 7, 'Diesen Schritt gibt es nicht.');
		await rezepte_umziehen();
		expect(warnung.mock.calls.flat().join(' ')).toContain(verwaist);

		const stand = (await dokument_lesen(id))!;
		expect(stand.dokument.schritte[0].bildId).toBe(erstes);
		await db.delete(rezeptFassung);
		await dokument_sichern(id, { ...stand.dokument, titel: 'Neu' }, stand.version, null, 'bearbeitet', { jetzt: Date.now() + 90 * 86_400_000 });
		const da = await db.select({ id: rezeptSchrittBild.id, nr: rezeptSchrittBild.nr }).from(rezeptSchrittBild);
		expect(da.map((b) => b.id).sort()).toEqual([erstes, doppelt, verwaist].sort());
		expect(da.find((b) => b.id === erstes)?.nr).toBeNull();
	});

	it('das erste Bearbeiten danach legt keine zweite gleiche Fassung an', async () => {
		const id = await altes('Kochen.', ['500 g Mehl']);
		await rezepte_umziehen();
		const stand = (await dokument_lesen(id))!;
		await dokument_sichern(id, { ...stand.dokument, titel: 'Neu' }, stand.version, null, 'bearbeitet');
		expect((await fassungen_lesen(id)).map((f) => f.name)).toEqual(['Vor der Umstellung']);
	});

	it('legt keine Lebensmittel an', async () => {
		await altes('Kochen.', ['500 g Mehl', 'Salz und Pfeffer']);
		await rezepte_umziehen();
		expect((await db.select().from(lebensmittel)).map((l) => l.name)).toEqual(['Mehl']);
	});
});
