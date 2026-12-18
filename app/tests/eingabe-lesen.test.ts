/**
 * Was beim Eintragen aus dem Getippten wird – die Fälle aus der Prüfung
 * vom 2026-12-05 (styr-intern #1–#4, #10, #12, #13, #17, #18).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { lebensmittel, rezept, vorrat } from '#lib/server/db/schema';
import { eingabe_zerlegen } from '#lib/eingabe';
import { kategorie_raten } from '#lib/kategorie-raten';
import { namensvarianten } from '#lib/mehrzahl';
import { aufzaehlung_trennen } from '#lib/sprache';
import { zutat_vorbereiten } from '#lib/rezept_lesen';
import { lebensmittel_finden } from '#lib/server/lebensmittel';
import { bedarf_fuer_rezept } from '#lib/server/essensplan';
import { aktion, leeren } from './hilfe';
import { actions as vorrat_aktionen } from '../src/routes/vorrat/+page.server';
import { actions as zutat_aktionen } from '../src/routes/rezepte/[id]/+page.server';

beforeEach(leeren);

describe('Mehrzahl ohne falsche Freunde (styr-intern #1)', () => {
	it('macht aus einem längeren Wort kein anderes Lebensmittel', async () => {
		const paare: [string, string][] = [
			['Toast', 'Toaster'],
			['Reis', 'Reise'],
			['Kohl', 'Kohle'],
			['Fisch', 'Fischer'],
			['Eis', 'Ei']
		];
		for (const [zuerst, danach] of paare) {
			const a = await lebensmittel_finden(zuerst);
			const b = await lebensmittel_finden(danach);
			expect(b.id, `${danach} nach ${zuerst}`).not.toBe(a.id);
		}
	});

	it('gilt in beide Richtungen gleich', () => {
		for (const wort of ['Ei', 'Eis', 'Toast', 'Toaster', 'Zwiebel', 'Zwiebeln', 'Pilz', 'Pilze', 'Eier']) {
			for (const v of namensvarianten(wort)) {
				expect(namensvarianten(v), `${wort} → ${v}`).toContain(wort.toLowerCase());
			}
		}
	});

	it('kennt weiter die echten Mehrzahlen', () => {
		expect(namensvarianten('Ei')).toEqual(['eier']);
		expect(namensvarianten('Teelicht')).toContain('teelichter');
		expect(namensvarianten('Fisch')).toContain('fische');
	});
});

describe('Mengen in üblichen Schreibweisen (styr-intern #2)', () => {
	it.each([
		['2 Köpfe Salat', 2, 'Kopf', 'Salat'],
		['2 Netze Orangen', 2, 'Netz', 'Orangen'],
		['1.000 g Zucker', 1000, 'g', 'Zucker'],
		['1.000g Zucker', 1000, 'g', 'Zucker'],
		['2 x Sahne', 2, null, 'Sahne'],
		['2x Hefe', 2, null, 'Hefe'],
		['3 × Joghurt', 3, null, 'Joghurt'],
		['1/2 l Buttermilch', 0.5, 'l', 'Buttermilch'],
		['1 1/2 l Milch', 1.5, 'l', 'Milch'],
		['1½ l Milch', 1.5, 'l', 'Milch'],
		['1,5 kg Zucker', 1.5, 'kg', 'Zucker'],
		['2 Xylit', 2, null, 'Xylit']
	])('„%s“', (eingabe, menge, einheit, name) => {
		expect(eingabe_zerlegen(eingabe)).toEqual({ menge, einheit, name });
	});
});

describe('Kategorie zusammengesetzter Namen (styr-intern #3)', () => {
	it.each([
		['Orangensaft', 'getraenke'],
		['Apfelsaft', 'getraenke'],
		['Grillkohle', 'haushalt'],
		['Kräutertee', 'getraenke'],
		['Teelichter', 'haushalt'],
		['Butterkekse', 'suessigkeiten'],
		['Vollmilchschokolade', 'suessigkeiten'],
		['Lakritz', 'suessigkeiten'],
		['Gummibärchen', 'suessigkeiten'],
		// Schokolade darin, aber nichts zum Naschen.
		['Trinkschokolade', 'vorratsschrank'],
		['Schokomüsli', 'vorratsschrank'],
		['Schokopudding', 'molkerei'],
		['Schokoladeneis', 'tiefkuehl'],
		['Kaffeesahne', 'molkerei'],
		// Was schon stimmte, bleibt so.
		['Erdnussbutter', 'vorratsschrank'],
		['Buttermilch', 'molkerei'],
		['Kokosmilch', 'vorratsschrank'],
		['Knoblauch', 'obst-gemuese'],
		['Rotkohl', 'obst-gemuese'],
		['Kartoffelkroketten', 'tiefkuehl']
	])('%s → %s', (name, kategorie) => {
		expect(kategorie_raten(name)).toBe(kategorie);
	});
});

describe('Aufzählung und Dezimalkomma (styr-intern #4)', () => {
	it('trennt nicht zwischen zwei Ziffern', () => {
		expect(aufzaehlung_trennen('Hefe, 1,5 kg Zucker und Sahne')).toEqual(['Hefe', '1,5 kg Zucker', 'Sahne']);
		expect(aufzaehlung_trennen('Milch,Butter')).toEqual(['Milch', 'Butter']);
	});
});

describe('Einheit in der Einzahl (styr-intern #12)', () => {
	it('legt „1 Dose“ zu „2 Dosen“ in dieselbe Zeile', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '2 Dosen Tomaten', ort: 'hwr' });
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 Dose Tomaten', ort: 'hwr' });
		const zeilen = await db.select().from(vorrat);
		expect(zeilen).toHaveLength(1);
		expect(zeilen[0]).toMatchObject({ menge: 3, einheit: 'Dose' });
	});

	it('hält eine Rezeptzutat „1 Dose“ gegen „2 Dosen“ im Vorrat für da', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '2 Dosen Tomaten', ort: 'hwr' });
		const [r] = await db.insert(rezept).values({ titel: 'Dal' }).returning();
		await aktion(zutat_aktionen, 'zutat_hinzufuegen', { eingabe: '1 Dose Tomaten' }, { id: r.id });
		const bedarf = await bedarf_fuer_rezept(r.id);
		expect(bedarf).toMatchObject([{ name: 'Tomaten', zustand: 'da', vorhanden: 2 }]);
	});
});

describe('Aufgebrauchter Vorrat fehlt (styr-intern #13)', () => {
	it('gleich in welcher Einheit', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 kg Kartoffeln', ort: 'keller' });
		await db.update(vorrat).set({ menge: 0 });
		const [r] = await db.insert(rezept).values({ titel: 'Pfanne' }).returning();
		await aktion(zutat_aktionen, 'zutat_hinzufuegen', { eingabe: '500 g Kartoffeln' }, { id: r.id });
		const bedarf = await bedarf_fuer_rezept(r.id);
		expect(bedarf).toMatchObject([{ name: 'Kartoffeln', zustand: 'fehlt' }]);
	});
});

describe('Zutatenzeilen aus dem Netz (styr-intern #17)', () => {
	it.each([
		['1 1/2 TL Salz', 1.5, 'TL', 'Salz'],
		['2 1/4 l Wasser', 2.25, 'l', 'Wasser'],
		['1 EL, gestr. Zucker', 1, 'EL', 'Zucker'],
		['1 TL, gehäuft Backpulver', 1, 'TL', 'Backpulver'],
		['1 ½ TL Salz', 1.5, 'TL', 'Salz'],
		['1/2 TL Salz', 0.5, 'TL', 'Salz']
	])('„%s“', (zeile, menge, einheit, name) => {
		const { text, frei } = zutat_vorbereiten(zeile);
		expect(frei).toBe(false);
		expect(eingabe_zerlegen(text)).toEqual({ menge, einheit, name });
	});
});

describe('Vorrat ohne Zahl (styr-intern #18)', () => {
	it('fragt bei Gramm und Liter nach, statt „1 g“ zu buchen', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '500 g Mehl', ort: 'hwr' });
		const antwort = await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: 'Mehl', ort: 'hwr' });
		expect(antwort).toMatchObject({ status: 400 });
		const [mehl] = await db.select().from(vorrat);
		expect(mehl.menge).toBe(500);
	});

	it('zählt Stück weiter mit eins', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: 'Gurke', ort: 'kuehlschrank' });
		const [l] = await db.select().from(lebensmittel).where(eq(lebensmittel.name, 'Gurke'));
		const [v] = await db.select().from(vorrat).where(eq(vorrat.lebensmittelId, l.id));
		expect(v).toMatchObject({ menge: 1, einheit: 'Stück' });
	});
});
