import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { rezept, vorrat } from '#lib/server/db/schema';
import {
	bestand_bilden,
	bewerten,
	kochbare_rezepte,
	sortieren,
	zustand_von,
	type Kochbar
} from '#lib/server/kochbar';
import { aktion, leeren } from './hilfe';
import { rezepte_anlegen, vorrat_anlegen } from './daten';
import { actions as vorrat_aktionen } from '../src/routes/vorrat/+page.server';
import { actions as rezept_aktionen } from '../src/routes/rezepte/+page.server';
import { actions as zutat_aktionen } from '../src/routes/rezepte/[id]/+page.server';

describe('Zustand einer Zutat (rein)', () => {
	const bestand = bestand_bilden([
		{ lebensmittelId: 'mehl', einheit: 'g', menge: 500 },
		{ lebensmittelId: 'milch', einheit: 'l', menge: 1 },
		{ lebensmittelId: 'leer', einheit: 'g', menge: 0 }
	]);
	const z = (id: string, menge: number | null, einheit: string | null) => ({
		lebensmittelId: id,
		name: id,
		menge,
		einheit
	});

	it('da, knapp, fehlt, unklar', () => {
		expect(zustand_von(z('mehl', 500, 'g'), bestand)).toBe('da');
		expect(zustand_von(z('mehl', 501, 'g'), bestand)).toBe('knapp');
		expect(zustand_von(z('eier', 3, 'Stück'), bestand)).toBe('fehlt');
		expect(zustand_von(z('milch', 500, 'ml'), bestand)).toBe('unklar');
	});

	it('"etwas" genügt, wenn irgendetwas da ist; eine leere Zeile ist nichts', () => {
		expect(zustand_von(z('mehl', null, 'g'), bestand)).toBe('da');
		expect(zustand_von(z('leer', null, 'g'), bestand)).toBe('fehlt');
	});

	it('zählt dasselbe in derselben Einheit über mehrere Orte zusammen', () => {
		const b = bestand_bilden([
			{ lebensmittelId: 'eier', einheit: 'Stück', menge: 4 },
			{ lebensmittelId: 'eier', einheit: 'Stück', menge: 3 }
		]);
		expect(zustand_von(z('eier', 7, 'Stück'), b)).toBe('da');
	});

	it('Freitext-Zutaten zählen nicht; ein Rezept nur aus Freitext gibt es nicht', () => {
		const r = { id: 'r', titel: 'Geheimnis' };
		expect(
			bewerten(r, [{ lebensmittelId: null, name: null, menge: null, einheit: null }], bestand)
		).toBeNull();
	});

	it('sortiert Machbares zuerst, dann nach wenigsten Lücken', () => {
		const k = (titel: string, fehlt: number, unklar = 0): Kochbar => ({
			rezeptId: titel,
			titel,
			gezaehlt: 5,
			machbar: fehlt === 0,
			fehlt: Array(fehlt).fill({ name: 'x', menge: 1, einheit: null, zustand: 'fehlt' }),
			unklar: Array(unklar).fill({ name: 'y', menge: 1, einheit: null, zustand: 'unklar' }),
			bald: []
		});
		const s = sortieren([k('C', 3), k('B', 1), k('A2', 0, 1), k('A1', 0)]);
		expect(s.map((x) => x.titel)).toEqual(['A1', 'A2', 'B', 'C']);
	});
});

describe('Was kann ich mit meinen Zutaten kochen?', () => {
	beforeEach(async () => {
		await leeren();
		await vorrat_anlegen();
		await rezepte_anlegen();
	});

	const finde = (liste: Kochbar[], titel: string) => liste.find((k) => k.titel === titel)!;

	it('nennt Machbares zuerst', async () => {
		const liste = await kochbare_rezepte();
		const machbar = liste.filter((k) => k.machbar).map((k) => k.titel);

		// Rührei: Eier, Butter da; Milch in ml gegen l → unklar, blockiert nicht.
		expect(machbar).toContain('Rührei');
		// Spaghetti Bolognese: Spaghetti 400/500, Hack 500/500, Tomaten 2/2, Zwiebeln 2/3.
		expect(machbar).toContain('Spaghetti Bolognese');
		// Pfannkuchen: Mehl, Eier, Butter da; Zucker "EL" gegen kg → unklar.
		expect(machbar).toContain('Pfannkuchen');

		// Die machbaren stehen vorn.
		const erste = liste.slice(0, machbar.length).map((k) => k.titel);
		expect(erste.sort()).toEqual(machbar.sort());
	});

	it('nennt bei Unmachbarem genau, was fehlt', async () => {
		const liste = await kochbare_rezepte();

		const auflauf = finde(liste, 'Kartoffelauflauf');
		expect(auflauf.machbar).toBe(false);
		expect(auflauf.fehlt.map((f) => f.name)).toEqual(['Sahne']);

		const suppe = finde(liste, 'Linsensuppe');
		expect(suppe.fehlt.map((f) => f.name).sort()).toEqual(['Gemüsebrühe', 'Karotten', 'Linsen']);

		// Tomatensalat: Öl fehlt. "4 Tomaten" sind seit 2026-12-04 vier
		// Stück (einheit_waehlen) und nicht mehr "4 Dosen", nur weil der
		// Vorrat "2 Dosen Tomaten" als Erstes kannte. Stück gegen Dosen
		// rechnet Styr nicht um, also: unklar statt knapp.
		const salat = finde(liste, 'Tomatensalat');
		expect(salat.fehlt.map((f) => [f.name, f.zustand])).toEqual([['Öl', 'fehlt']]);
		expect(salat.unklar.map((u) => u.name)).toEqual(['Tomaten']);
	});

	it('weist unklare Einheiten aus, statt sie zu verschweigen', async () => {
		const pfannkuchen = finde(await kochbare_rezepte(), 'Pfannkuchen');
		expect(pfannkuchen.unklar.map((u) => u.name).sort()).toEqual(['Milch', 'Zucker']);
	});

	it('ändert sich, sobald der Vorrat sich ändert', async () => {
		let liste = await kochbare_rezepte();
		expect(finde(liste, 'Rührei').machbar).toBe(true);

		// Eier aufgebraucht.
		const [eier] = await db
			.select({ id: vorrat.id })
			.from(vorrat)
			.where(eq(vorrat.menge, 10));
		await aktion(vorrat_aktionen, 'aendern', { id: eier.id, schritt: '-10' });

		liste = await kochbare_rezepte();
		const ruehrei = finde(liste, 'Rührei');
		expect(ruehrei.machbar).toBe(false);
		expect(ruehrei.fehlt.map((f) => f.name)).toEqual(['Eier']);
		// Und Pfannkuchen ebenso.
		expect(finde(liste, 'Pfannkuchen').machbar).toBe(false);
	});

	// Seit 2026-12-04 gelöst (lib/mehrzahl.ts): "Zwiebel" im Rezept findet
	// "Zwiebeln" aus dem Vorrat.
	it('erkennt Einzahl und Mehrzahl als dasselbe Lebensmittel', async () => {
		await aktion(rezept_aktionen, 'anlegen', { titel: 'Zwiebelsuppe' }).catch(() => {});
		const [r] = await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.titel, 'Zwiebelsuppe'));
		await aktion(zutat_aktionen, 'zutat_hinzufuegen', { eingabe: '1 Zwiebel' }, { id: r.id });
		const suppe = finde(await kochbare_rezepte(), 'Zwiebelsuppe');
		expect(suppe.machbar).toBe(true);
	});

	it('leerer Vorrat: nichts ist machbar', async () => {
		await db.delete(vorrat);
		const liste = await kochbare_rezepte();
		expect(liste.every((k) => !k.machbar)).toBe(true);
	});
});
