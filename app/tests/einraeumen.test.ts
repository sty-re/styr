/**
 * Eingekauft → Vorrat (lib/server/einraeumen.ts, 2026-12-04).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, vorrat } from '#lib/server/db/schema';
import { einraeumen_planen } from '#lib/server/einraeumen';
import { aktion, leeren } from './hilfe';
import { actions as liste, load as liste_laden } from '../src/routes/liste/+page.server';

beforeEach(leeren);

async function ding(name: string, standardEinheit = 'Stück') {
	const [l] = await db.insert(lebensmittel).values({ name, standardEinheit }).returning();
	return l;
}

async function bestand(lebensmittelId: string, menge: number, einheit: string, geaendertAm?: Date) {
	const [v] = await db
		.insert(vorrat)
		.values({ lebensmittelId, menge, einheit, ...(geaendertAm ? { geaendertAm } : {}) })
		.returning();
	return v;
}

async function im_wagen(lebensmittelId: string | null, menge: number | null, einheit: string | null, freitext?: string) {
	await db
		.insert(einkaufsposten)
		.values({ lebensmittelId, menge, einheit, freitext, erledigt: true, erledigtAm: new Date() });
}

const menge_von = async (id: string) =>
	(await db.select({ m: vorrat.menge }).from(vorrat).where(eq(vorrat.id, id)))[0].m;

describe('Einräumen', () => {
	it('füllt auf, was der Vorrat führt, und räumt alles weg', async () => {
		const milch = await ding('Milch', 'l');
		const mehl = await ding('Mehl', 'g');
		const brot = await ding('Brot');
		const v_milch = await bestand(milch.id, 0.5, 'l');
		const v_mehl = await bestand(mehl.id, 200, 'g');

		await im_wagen(milch.id, 2, 'l');
		await im_wagen(mehl.id, 1000, 'g');
		await im_wagen(brot.id, null, null); // keine Vorratszeile
		await im_wagen(null, null, null, 'Blumen'); // Freitext

		const geladen = (await liste_laden({} as any)) as { einraeumbar: number };
		expect(geladen.einraeumbar).toBe(2);

		const r = await aktion(liste, 'einraeumen');
		expect(r.eingeraeumt).toBe(2);
		expect(r.geloescht).toHaveLength(4);
		expect(await menge_von(v_milch.id)).toBe(2.5);
		expect(await menge_von(v_mehl.id)).toBe(1200);
		expect(await db.select().from(einkaufsposten)).toHaveLength(0);
	});

	it('rechnet nicht um und rät keine Menge bei Maßeinheiten', async () => {
		const butter = await ding('Butter', 'g');
		const v = await bestand(butter.id, 250, 'g');
		await im_wagen(butter.id, 1, 'Packung'); // andere Einheit
		await im_wagen(butter.id, null, 'g'); // Gramm ohne Zahl

		expect((await einraeumen_planen()).posten).toHaveLength(0);
		await aktion(liste, 'einraeumen');
		expect(await menge_von(v.id)).toBe(250);
	});

	it('zählt ohne Menge als 1 bei zählbaren Einheiten, Kiste = Kisten', async () => {
		const wasser = await ding('Mineralwasser', 'Kiste');
		const eier = await ding('Eier');
		const v_wasser = await bestand(wasser.id, 1, 'Kisten');
		const v_eier = await bestand(eier.id, 2, 'Stück');
		await im_wagen(wasser.id, null, null);
		await im_wagen(wasser.id, 2, 'Kisten');
		await im_wagen(eier.id, 10, 'Stück');

		await aktion(liste, 'einraeumen');
		expect(await menge_von(v_wasser.id)).toBe(4);
		expect(await menge_von(v_eier.id)).toBe(12);
	});

	it('nimmt die zuletzt geänderte Zeile, wenn es zwei gibt', async () => {
		const mehl = await ding('Mehl', 'g');
		const alt = await bestand(mehl.id, 100, 'g', new Date('2026-01-01'));
		const neu = await bestand(mehl.id, 100, 'g', new Date('2026-12-01'));
		await im_wagen(mehl.id, 500, 'g');
		await aktion(liste, 'einraeumen');
		expect(await menge_von(alt.id)).toBe(100);
		expect(await menge_von(neu.id)).toBe(600);
	});

	it('Rückgängig bucht zurück und legt die Posten wieder in den Wagen', async () => {
		const milch = await ding('Milch', 'l');
		const v = await bestand(milch.id, 0.5, 'l');
		await im_wagen(milch.id, 2, 'l');
		await im_wagen(null, null, null, 'Blumen');

		const r = await aktion(liste, 'einraeumen');
		await aktion(liste, 'einraeumen_zurueck', {
			zeilen: JSON.stringify(r.geloescht),
			buchungen: JSON.stringify(r.buchungen)
		});
		expect(await menge_von(v.id)).toBe(0.5);
		const wieder = await db.select().from(einkaufsposten);
		expect(wieder).toHaveLength(2);
		expect(wieder.every((p) => p.erledigt)).toBe(true);
	});

	it('ohne Vorrat ist nichts einräumbar', async () => {
		const brot = await ding('Brot');
		await im_wagen(brot.id, null, null);
		const geladen = (await liste_laden({} as any)) as { einraeumbar: number };
		expect(geladen.einraeumbar).toBe(0);
	});
});
