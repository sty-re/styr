/**
 * Lebensmittel umbenennen und zusammenführen, Waisen nach dem Umhängen
 * eines Codes (2026-12-06, lib/server/zusammenfuehren.ts und codes.ts).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, kauf, lebensmittel, produkt, rezept, rezeptZutat, vorrat, vorratBuchung } from '#lib/server/db/schema';
import { lebensmittel_umbenennen, lebensmittel_zusammenfuehren, waise_entfernen } from '#lib/server/zusammenfuehren';
import { buchen, zuruecknehmen } from '#lib/server/vorrat';
import { produkt_zuordnen } from '#lib/server/station';
import { codes_lesen } from '#lib/server/codes';
import { dokument_lesen, dokument_sichern, fassung_zurueckholen, fassungen_lesen } from '#lib/server/rezept_dokument';
import { aktion, leeren, rezept_aus_text } from './hilfe';
import { actions as vorrat_seite } from '../src/routes/vorrat/+page.server';
import { actions as station_seite } from '../src/routes/vorrat/station/+page.server';

beforeEach(leeren);

async function ding(name: string, standardEinheit = 'Stück') {
	const [l] = await db.insert(lebensmittel).values({ name, standardEinheit }).returning();
	return l;
}
async function zeile(lebensmittelId: string, menge: number, einheit = 'Packung', extra: Partial<typeof vorrat.$inferInsert> = {}) {
	const [v] = await db.insert(vorrat).values({ lebensmittelId, menge, einheit, ...extra }).returning();
	return v;
}
async function code(gtin: string, lebensmittelId: string | null) {
	const [p] = await db.insert(produkt).values({ code: gtin, lebensmittelId, menge: 1, einheit: 'Packung' }).returning();
	return p;
}
const name_von = async (id: string) => (await db.select({ n: lebensmittel.name }).from(lebensmittel).where(eq(lebensmittel.id, id)))[0]?.n;

describe('Umbenennen', () => {
	it('ändert den Namen und räumt ihn auf', async () => {
		const l = await ding('1 Liter');
		const r = await lebensmittel_umbenennen(l.id, '  cola ');
		expect(r).toEqual({ art: 'umbenannt', id: l.id, name: 'Cola' });
		expect(await name_von(l.id)).toBe('Cola');
	});

	it('meldet einen vergebenen Namen, auch in Mehrzahl, und ändert nichts', async () => {
		const k = await ding('Kartoffelknödel');
		const s = await ding('Semmelknödel');
		expect(await lebensmittel_umbenennen(k.id, 'semmelknödel')).toEqual({ art: 'gibt_es', ziel: { id: s.id, name: 'Semmelknödel' } });
		const z = await ding('Zwiebel');
		const zz = await ding('Gemüsezwiebel');
		const r = await lebensmittel_umbenennen(zz.id, 'Zwiebeln');
		expect(r.art).toBe('gibt_es');
		expect(r.art === 'gibt_es' && r.ziel.id).toBe(z.id);
		expect(await name_von(k.id)).toBe('Kartoffelknödel');
	});

	it('nimmt nur Groß- und Kleinschreibung am eigenen Namen an', async () => {
		const l = await ding('cola');
		expect((await lebensmittel_umbenennen(l.id, 'Cola')).art).toBe('umbenannt');
		expect(await name_von(l.id)).toBe('Cola');
	});

	it('lehnt leere und zu lange Namen ab', async () => {
		const l = await ding('X');
		await expect(lebensmittel_umbenennen(l.id, '   ')).rejects.toThrow();
		await expect(lebensmittel_umbenennen(l.id, 'a'.repeat(81))).rejects.toThrow();
	});

	it('geht über die Aktion der Vorratsseite', async () => {
		const l = await ding('1 Liter');
		const r = await aktion(vorrat_seite, 'umbenennen', { lebensmittel: l.id, name: 'Cola' });
		expect(r.ergebnis.art).toBe('umbenannt');
	});
});

describe('Zusammenführen', () => {
	it('hängt alles ans Ziel und löscht die Quelle', async () => {
		const q = await ding('Kartoffelknödel');
		const z = await ding('Semmelknödel');
		const p = await code('04005500325352', q.id);
		const [r] = await db.insert(rezept).values({ titel: 'Braten' }).returning();
		await db.insert(rezeptZutat).values({ rezeptId: r.id, lebensmittelId: q.id, menge: 6 });
		await db.insert(kauf).values({ lebensmittelId: q.id });
		const vq = await zeile(q.id, 1, 'Packung', { ort: 'hwr' });
		await buchen({ vorratId: vq.id, menge: 1, quelle: 'hand' });

		const e = await lebensmittel_zusammenfuehren(q.id, z.id, null);
		expect(e.name).toBe('Semmelknödel');
		expect(await name_von(q.id)).toBeUndefined();
		expect((await db.select().from(produkt).where(eq(produkt.id, p.id)))[0].lebensmittelId).toBe(z.id);
		expect((await db.select().from(rezeptZutat))[0].lebensmittelId).toBe(z.id);
		expect((await db.select().from(kauf))[0].lebensmittelId).toBe(z.id);
		expect((await db.select().from(vorratBuchung)).every((b) => b.lebensmittelId === z.id)).toBe(true);
		const zeilen = await db.select().from(vorrat);
		expect(zeilen).toHaveLength(1);
		expect(zeilen[0]).toMatchObject({ lebensmittelId: z.id, menge: 2 });
	});

	it('auch eine frühere Fassung nennt danach das Ziel und lässt sich zurückholen', async () => {
		const id = await rezept_aus_text({ titel: 'Braten', zutaten: ['6 Kartoffelknödel'] });
		const [q] = await db.select().from(lebensmittel);
		const z = await ding('Semmelknödel');
		const alt = (await dokument_lesen(id))!;
		const danach = Date.now() + 3_600_000;
		await dokument_sichern(id, { ...alt.dokument, zutaten: [] }, alt.version, null, 'bearbeitet', { jetzt: danach });

		await lebensmittel_zusammenfuehren(q.id, z.id, null);
		const [f] = await fassungen_lesen(id);
		expect(await fassung_zurueckholen(id, f.id, alt.version + 1, null)).toMatchObject({ art: 'gesichert' });
		expect((await dokument_lesen(id))!.dokument.zutaten).toMatchObject([{ lebensmittelId: z.id, name: 'Semmelknödel', menge: 6 }]);
		expect(await db.select().from(lebensmittel)).toHaveLength(1);
	});

	it('legt Zeilen mit gleichem Ort und gleicher Einheit zusammen, andere bleiben', async () => {
		const q = await ding('Dosentomate');
		const z = await ding('Dosentomaten');
		const tag = new Date('2027-03-01T00:00:00Z');
		await zeile(q.id, 2, 'Dosen', { ort: 'hwr', mindestmenge: 2, haltbarBis: tag });
		const vz = await zeile(z.id, 3, 'Dose', { ort: 'hwr' });
		await zeile(q.id, 1, 'Dose', { ort: 'keller' });
		await lebensmittel_zusammenfuehren(q.id, z.id, null);
		const zeilen = await db.select().from(vorrat).orderBy(vorrat.ort);
		expect(zeilen).toHaveLength(2);
		const hwr = zeilen.find((v) => v.ort === 'hwr')!;
		expect(hwr.id).toBe(vz.id);
		expect(hwr.menge).toBe(5);
		expect(hwr.mindestmenge).toBe(2);
		expect(hwr.haltbarBis?.toISOString()).toBe(tag.toISOString());
		expect(zeilen.find((v) => v.ort === 'keller')?.lebensmittelId).toBe(z.id);
		// Das Zusammenlegen steht im Journal.
		const j = await db.select().from(vorratBuchung).where(eq(vorratBuchung.vorratId, vz.id));
		expect(j.map((b) => b.menge)).toEqual([2]);
	});

	it('lässt nur einen offenen Posten auf der Liste', async () => {
		const q = await ding('Milch, frisch');
		const z = await ding('Milch');
		await db.insert(einkaufsposten).values([
			{ lebensmittelId: q.id },
			{ lebensmittelId: z.id },
			{ lebensmittelId: q.id, erledigt: true }
		]);
		await lebensmittel_zusammenfuehren(q.id, z.id, null);
		const posten = await db.select().from(einkaufsposten);
		expect(posten).toHaveLength(2);
		expect(posten.every((p) => p.lebensmittelId === z.id)).toBe(true);
		expect(posten.filter((p) => !p.erledigt)).toHaveLength(1);
	});

	it('übernimmt einen offenen Posten, wenn das Ziel keinen hat', async () => {
		const q = await ding('Cola Zero');
		const z = await ding('Cola');
		await db.insert(einkaufsposten).values({ lebensmittelId: q.id });
		await lebensmittel_zusammenfuehren(q.id, z.id, null);
		expect((await db.select().from(einkaufsposten))[0].lebensmittelId).toBe(z.id);
	});

	it('lehnt dasselbe Lebensmittel ab', async () => {
		const l = await ding('Cola');
		await expect(lebensmittel_zusammenfuehren(l.id, l.id, null)).rejects.toThrow();
	});
});

describe('Waisen', () => {
	it('löscht nur ohne Bezüge; zurückgenommene Buchungen zählen nicht', async () => {
		const l = await ding('1 Liter');
		const v = await zeile(l.id, 0);
		const b = await buchen({ vorratId: v.id, menge: 1, quelle: 'kamera' });
		expect(await waise_entfernen(l.id)).toBe(false);
		if (b.art !== 'gebucht') throw new Error();
		await zuruecknehmen(b.buchung.id);
		await db.delete(vorrat).where(eq(vorrat.id, v.id));
		expect(await waise_entfernen(l.id)).toBe(true);
		expect(await name_von(l.id)).toBeUndefined();
	});

	it('behält Lebensmittel mit Posten, Kauf oder Rezeptzutat', async () => {
		const a = await ding('A');
		const b = await ding('B');
		await db.insert(einkaufsposten).values({ lebensmittelId: a.id });
		await db.insert(kauf).values({ lebensmittelId: b.id });
		expect(await waise_entfernen(a.id)).toBe(false);
		expect(await waise_entfernen(b.id)).toBe(false);
	});

	it('Neuzuordnen eines Codes räumt das falsche Lebensmittel weg', async () => {
		const falsch = await ding('1 Liter');
		const p = await code('05449000017888', falsch.id);
		await produkt_zuordnen({ produktId: p.id, neuerName: 'Cola', menge: 1, einheit: 'l' });
		expect(await name_von(falsch.id)).toBeUndefined();
		const [l] = await db.select().from(lebensmittel);
		expect(l.name).toBe('Cola');
	});

	it('„Gehört zu“ an einem Code räumt ebenso auf, Löschen des Codes nicht', async () => {
		const falsch = await ding('Kartoffelknödel');
		const p = await code('04005500325352', falsch.id);
		await aktion(vorrat_seite, 'code_aendern', { id: p.id, je_scan: '1 Packung', name: 'Semmelknödel' });
		expect(await name_von(falsch.id)).toBeUndefined();

		const noch = await ding('Lakrimix');
		const p2 = await code('04001686011164', noch.id);
		await aktion(vorrat_seite, 'code_loeschen', { id: p2.id });
		expect(await name_von(noch.id)).toBe('Lakrimix');
	});
});

describe('Code gehört zu etwas anderem (Ergebniskarte im Scanner)', () => {
	it('nimmt die Buchung zurück, bucht beim Zuordnen neu und räumt das falsche Lebensmittel weg', async () => {
		const falsch = await ding('Kartoffelknödel', 'Packung');
		const p = await code('04005500325352', falsch.id);
		const r = await aktion(station_seite, 'scan', { code: '04005500325352', schluessel: 'kamera-aaaaaaaa1', richtung: 'ein', geraet: 'kamera' });
		expect(r.ergebnis.art).toBe('gebucht');

		const f = await aktion(station_seite, 'falsch', { buchung: r.ergebnis.buchung.id });
		expect(f.richtung).toBe('ein');
		expect(f.produkt.id).toBe(p.id);

		const z = await aktion(station_seite, 'zuordnen', {
			produkt: p.id,
			lebensmittel: '',
			neuer_name: 'Semmelknödel',
			je_scan: '1 Packung',
			ort: 'hwr',
			schluessel: 'kamera-aaaaaaaa2',
			richtung: f.richtung,
			zeit: new Date().toISOString(),
			faktor: String(f.faktor),
			geraet: 'kamera'
		});
		expect(z.ergebnis.art).toBe('gebucht');
		expect(z.ergebnis.buchung.name).toBe('Semmelknödel');
		expect(await name_von(falsch.id)).toBeUndefined();
		const zeilen = await db.select().from(vorrat);
		expect(zeilen).toHaveLength(1);
		expect(zeilen[0].menge).toBe(1);
	});
});

describe('Codes lesen', () => {
	it('zeigt alle zugeordneten Codes und ob etwas im Vorrat ist', async () => {
		const a = await ding('Cola');
		const b = await ding('Semmelknödel');
		await code('05449000017888', a.id);
		await code('04005500325352', b.id);
		await code('09520123456788', null);
		await zeile(a.id, 1, 'l');
		const c = await codes_lesen();
		expect(c.map((x) => [x.name, x.imVorrat])).toEqual([
			['Cola', true],
			['Semmelknödel', false]
		]);
	});
});
