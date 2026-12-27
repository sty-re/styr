/**
 * Chargen im Vorrat (2026-12-18, styr-intern #80 und #81): Datum je Packung
 * statt je Zeile, Entnahme die älteste zuerst, Rückgängig über Chargen.
 * Die Testfälle aus styr-intern #81 stehen in „Buchen“.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { asc, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { lebensmittel, produkt, vorrat, vorratBuchung, vorratCharge } from '#lib/server/db/schema';
import { anzahl_aendern, buchen, zuruecknehmen, type Gebucht } from '#lib/server/vorrat';
import { merkmale_aus_code, type Merkmale } from '#lib/server/chargen';
import { charge_lesen, gs1_datum, gs1_lesen } from '#lib/gs1';
import { scan_verarbeiten } from '#lib/server/station';
import { lebensmittel_zusammenfuehren } from '#lib/server/zusammenfuehren';
import { aktion, leeren } from './hilfe';
import { actions as vorrat_seite } from '../src/routes/vorrat/+page.server';
import { actions as station_seite } from '../src/routes/vorrat/station/+page.server';

beforeEach(leeren);

const GTIN = '09520123456788';
const tag = (t: string) => new Date(t);

async function ding(name = 'Tomaten') {
	const [l] = await db.insert(lebensmittel).values({ name, standardEinheit: 'Dose' }).returning();
	return l;
}

/** Eine leere Zeile, ganz ohne Chargen. */
async function zeile(lebensmittelId: string, extra: Partial<typeof vorrat.$inferInsert> = {}) {
	const [v] = await db.insert(vorrat).values({ lebensmittelId, menge: 0, einheit: 'Dose', ...extra }).returning();
	return v;
}

const mit = (haltbarBis: string | null, extra: Partial<Merkmale> = {}): Merkmale => ({
	haltbarBis: haltbarBis ? tag(haltbarBis) : null,
	datumArt: haltbarBis ? 'mhd' : null,
	nurMonat: false,
	los: null,
	serie: null,
	...extra
});

const ein = (vorratId: string, menge: number, charge: Merkmale | null = null) =>
	buchen({ vorratId, menge, quelle: 'station', charge });

const raus = (vorratId: string, menge: number, charge: Merkmale | null = null) =>
	buchen({ vorratId, menge: -menge, quelle: 'station', charge });

function gebucht(r: Gebucht) {
	if (r.art !== 'gebucht') throw new Error(`erwartet gebucht, war ${r.art}`);
	return r;
}

/** Chargen der Zeile: [Menge, Tag oder null], früheste zuerst. */
async function chargen(vorratId: string) {
	const cs = await db
		.select()
		.from(vorratCharge)
		.where(eq(vorratCharge.vorratId, vorratId))
		.orderBy(sql`${vorratCharge.haltbarBis} asc nulls last`, asc(vorratCharge.eingeraeumtAm));
	return cs.map((c) => [c.menge, c.haltbarBis ? c.haltbarBis.toISOString().slice(0, 10) : null]);
}

/** Die Regel aus styr-intern #80: Menge ist die Summe, Datum das früheste mit Bestand. */
async function stimmt(vorratId: string) {
	const [z] = await db.select().from(vorrat).where(eq(vorrat.id, vorratId));
	const cs = await db.select().from(vorratCharge).where(eq(vorratCharge.vorratId, vorratId));
	const summe = Math.round(cs.reduce((s, c) => s + c.menge, 0) * 1000) / 1000;
	const daten = cs.filter((c) => c.menge > 0 && c.haltbarBis).map((c) => c.haltbarBis!.getTime());
	expect(z.menge).toBe(summe);
	expect(z.haltbarBis?.getTime() ?? null).toBe(daten.length ? Math.min(...daten) : null);
	expect(cs.every((c) => c.menge > 0)).toBe(true);
	return z;
}

describe('GS1: Datum, Los und Seriennummer', () => {
	const heute = tag('2026-12-18');

	it('liest das Datum mit Jahrhundert und Tag 00', () => {
		expect(gs1_datum('271231', heute)).toEqual({ tag: '2027-12-31', nurMonat: false });
		expect(gs1_datum('270200', heute)).toEqual({ tag: '2027-02-28', nurMonat: true });
		expect(gs1_datum('280200', heute)).toEqual({ tag: '2028-02-29', nurMonat: true });
		// Mehr als 50 Jahre voraus: voriges Jahrhundert.
		expect(gs1_datum('990101', heute)?.tag).toBe('1999-01-01');
		expect(gs1_datum('760101', heute)?.tag).toBe('2076-01-01');
		expect(gs1_datum('771301', heute)).toBeNull();
		expect(gs1_datum('270231', heute)).toBeNull();
	});

	it('nimmt das Verbrauchsdatum vor dem MHD', () => {
		expect(charge_lesen({ '01': GTIN, '15': '270101', '17': '261231' }, heute)).toEqual({
			haltbarBis: '2026-12-31',
			datumArt: 'verbrauch',
			nurMonat: false,
			los: null,
			serie: null
		});
		expect(charge_lesen({ '01': GTIN, '15': '271200' }, heute)).toMatchObject({ haltbarBis: '2027-12-31', datumArt: 'mhd', nurMonat: true });
	});

	it('liest Los und Seriennummer, ohne alles: null', () => {
		const g = gs1_lesen(`https://id.gs1.org/01/${GTIN}/10/aB1/21/X9?17=271231`);
		expect(g?.art).toBe('gs1');
		if (g?.art !== 'gs1') return;
		expect(charge_lesen(g.gs1.felder, heute)).toMatchObject({ los: 'aB1', serie: 'X9', datumArt: 'verbrauch' });
		expect(charge_lesen({ '01': GTIN }, heute)).toBeNull();
		// Ein kaputtes Datum fällt weg, das Los bleibt.
		expect(charge_lesen({ '01': GTIN, '17': '279999', '10': 'L1' }, heute)).toMatchObject({ haltbarBis: null, los: 'L1' });
	});
});

describe('Buchen mit Chargen', () => {
	it('gleiches Datum und Los wird eine Charge, anderes eine zweite', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 2, mit('2027-03-14'));
		await ein(v.id, 1, mit('2027-03-14'));
		await ein(v.id, 4, mit('2027-11-01'));
		await ein(v.id, 1, mit('2027-03-14', { los: 'L2' }));
		expect(await chargen(v.id)).toEqual([
			[3, '2027-03-14'],
			[1, '2027-03-14'],
			[4, '2027-11-01']
		]);
		const z = await stimmt(v.id);
		expect(z.menge).toBe(8);
	});

	it('zwei Chargen: Entnahme ohne Datum nimmt die mit dem früheren Datum', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 4, mit('2027-11-01'));
		await ein(v.id, 2, mit('2027-03-14'));
		await raus(v.id, 1);
		expect(await chargen(v.id)).toEqual([
			[1, '2027-03-14'],
			[4, '2027-11-01']
		]);
		await stimmt(v.id);
	});

	it('Chargen ohne Datum kommen nach denen mit Datum, die ältere zuerst', async () => {
		const v = await zeile((await ding()).id);
		await buchen({ vorratId: v.id, menge: 1, quelle: 'hand', zeitpunkt: tag('2026-12-01') });
		await ein(v.id, 1, mit('2027-11-01'));
		await raus(v.id, 1);
		expect(await chargen(v.id)).toEqual([[1, null]]);
		const z = await stimmt(v.id);
		expect(z.haltbarBis).toBeNull();
	});

	it('Entnahme mit Datum im Code nimmt diese Charge, auch wenn eine ältere da ist', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 2, mit('2027-03-14'));
		await ein(v.id, 4, mit('2027-11-01'));
		await raus(v.id, 1, mit('2027-11-01'));
		expect(await chargen(v.id)).toEqual([
			[2, '2027-03-14'],
			[3, '2027-11-01']
		]);
	});

	it('gibt es die Charge aus dem Code nicht, zuerst die ohne Datum', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 2, mit('2027-03-14'));
		await ein(v.id, 1); // nur die EAN gelesen
		await raus(v.id, 1, mit('2027-05-05'));
		expect(await chargen(v.id)).toEqual([[2, '2027-03-14']]);
	});

	it('−3 über zwei Chargen und Rückgängig als Ganzes', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 2, mit('2027-03-14', { los: 'A' }));
		await ein(v.id, 4, mit('2027-11-01'));
		const [vorher_a] = await db.select().from(vorratCharge).where(eq(vorratCharge.los, 'A'));

		const r = gebucht(await raus(v.id, 3));
		expect(r.buchung.menge).toBe(-3);
		expect(await chargen(v.id)).toEqual([[3, '2027-11-01']]);
		await stimmt(v.id);

		expect((await zuruecknehmen(r.buchung.id)).art).toBe('zurueck');
		expect(await chargen(v.id)).toEqual([
			[2, '2027-03-14'],
			[4, '2027-11-01']
		]);
		// Die geleerte Charge kommt mit Id, Los, Art und Einräumdatum wieder.
		const [a] = await db.select().from(vorratCharge).where(eq(vorratCharge.los, 'A'));
		expect(a).toEqual(vorher_a);
		const z = await stimmt(v.id);
		expect(z.haltbarBis?.toISOString().slice(0, 10)).toBe('2027-03-14');
	});

	it('nie unter null, auch über alle Chargen', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 1, mit('2027-03-14'));
		await ein(v.id, 1);
		const r = gebucht(await raus(v.id, 5));
		expect(r.buchung.menge).toBe(-2);
		expect(await chargen(v.id)).toEqual([]);
		const z = await stimmt(v.id);
		expect(z.menge).toBe(0);
		expect((await raus(v.id, 1)).art).toBe('leer');
	});

	it('dieselbe Seriennummer zweimal eingeräumt bucht einmal', async () => {
		const v = await zeile((await ding()).id);
		const s = mit('2027-03-14', { serie: 'S1' });
		gebucht(await ein(v.id, 1, s));
		expect((await ein(v.id, 1, s)).art).toBe('schon_da');
		// Eine andere Seriennummer mit gleichem Datum ist eine eigene Charge.
		gebucht(await ein(v.id, 1, mit('2027-03-14', { serie: 'S2' })));
		expect(await chargen(v.id)).toHaveLength(2);
		expect((await stimmt(v.id)).menge).toBe(2);
		expect(await db.select().from(vorratBuchung)).toHaveLength(2);
	});

	it('Rückgängig eines Zugangs nimmt aus seiner Charge, sonst den Rest von der ältesten', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 2, mit('2027-03-14'));
		const r = gebucht(await ein(v.id, 2, mit('2027-11-01')));
		await raus(v.id, 1, mit('2027-11-01'));
		await zuruecknehmen(r.buchung.id);
		expect(await chargen(v.id)).toEqual([[1, '2027-03-14']]);
		await stimmt(v.id);
	});

	it('Stepper: mehr derselben Charge, weniger zurück in die Charge', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 3, mit('2027-03-14'));
		const r = gebucht(
			await buchen({ vorratId: v.id, menge: 1, quelle: 'station', jeScan: 1, anzahl: 1, charge: mit('2027-11-01', { serie: 'S1' }) })
		);
		await anzahl_aendern(r.buchung.id, 3);
		// Die zwei weiteren tragen Datum, aber nicht die Seriennummer der einen Packung.
		expect(await chargen(v.id)).toEqual([
			[3, '2027-03-14'],
			[1, '2027-11-01'],
			[2, '2027-11-01']
		]);
		await stimmt(v.id);

		const raus_r = gebucht(await buchen({ vorratId: v.id, menge: -1, quelle: 'station', jeScan: 1, anzahl: 1 }));
		await anzahl_aendern(raus_r.buchung.id, 4);
		// März ganz, dann die eingeräumte Packung S1 (früher eingeräumt als die zwei weiteren).
		expect(await chargen(v.id)).toEqual([[2, '2027-11-01']]);
		const b = await anzahl_aendern(raus_r.buchung.id, 2);
		expect(b?.buchung.menge).toBe(-2);
		expect(await chargen(v.id)).toEqual([
			[1, '2027-03-14'],
			[1, '2027-11-01'],
			[2, '2027-11-01']
		]);
		await stimmt(v.id);
		await zuruecknehmen(raus_r.buchung.id);
		expect((await stimmt(v.id)).menge).toBe(6);
	});

	it('Stepper zweimal weniger, obwohl die gescannte Packung schon leer ist: Der Bestand geht nicht hoch', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 5);
		const r = gebucht(await buchen({ vorratId: v.id, menge: 4, quelle: 'station', jeScan: 1, anzahl: 4, charge: mit('2027-03-14') }));
		await raus(v.id, 4);
		expect(await chargen(v.id)).toEqual([[5, null]]);
		// Was wegfällt, kommt jetzt aus der Packung daneben, beide Male.
		expect((await anzahl_aendern(r.buchung.id, 3))?.nachher).toBe(4);
		expect((await anzahl_aendern(r.buchung.id, 2))?.nachher).toBe(3);
		await zuruecknehmen(r.buchung.id);
		expect((await stimmt(v.id)).menge).toBe(1);
	});
});

describe('Zeilen von vor den Chargen', () => {
	it('bekommt beim ersten Buchen eine Charge mit ihrem Datum', async () => {
		const [v] = await db
			.insert(vorrat)
			.values({ lebensmittelId: (await ding()).id, menge: 5, einheit: 'Dose', haltbarBis: tag('2027-01-31') })
			.returning();
		await ein(v.id, 2, mit('2026-12-24'));
		expect(await chargen(v.id)).toEqual([
			[2, '2026-12-24'],
			[5, '2027-01-31']
		]);
		await stimmt(v.id);
	});

	it('Rückgängig einer Buchung ohne Chargen im Journal bucht die Menge', async () => {
		const v = await zeile((await ding()).id);
		const r = gebucht(await ein(v.id, 3, mit('2027-03-14')));
		await db.update(vorratBuchung).set({ chargen: null }).where(eq(vorratBuchung.id, r.buchung.id));
		await zuruecknehmen(r.buchung.id);
		expect((await stimmt(v.id)).menge).toBe(0);
	});

	it('die Migration legt je Zeile mit Bestand eine Charge an und leert das Datum leerer Zeilen', async () => {
		const l = await ding();
		const [voll] = await db
			.insert(vorrat)
			.values({ lebensmittelId: l.id, menge: 6, einheit: 'Dose', haltbarBis: tag('2027-03-14') })
			.returning();
		const [leer] = await db
			.insert(vorrat)
			.values({ lebensmittelId: l.id, menge: 0, einheit: 'Packung', haltbarBis: tag('2026-01-01') })
			.returning();
		const datei = readFileSync('drizzle/0019_chargen.sql', 'utf8');
		const daten = datei
			.split('--> statement-breakpoint')
			.map((t) => t.replace(/^\s*--.*$/gm, '').trim())
			.filter((t) => /^(INSERT|UPDATE)/.test(t));
		expect(daten).toHaveLength(2);
		for (const t of daten) await db.execute(sql.raw(t));
		expect(await chargen(voll.id)).toEqual([[6, '2027-03-14']]);
		expect(await chargen(leer.id)).toEqual([]);
		await stimmt(voll.id);
		await stimmt(leer.id);
	});
});

describe('Station', () => {
	async function mit_code() {
		const l = await ding();
		await db.insert(produkt).values({ code: GTIN, lebensmittelId: l.id, menge: 1, einheit: 'Dose', ort: 'hwr' });
		return l;
	}
	let n = 0;
	const scan = (gs1: string | null, richtung: 'ein' | 'aus') =>
		aktion(station_seite, 'scan', {
			code: GTIN,
			schluessel: `charge-${++n}-${Date.now()}`,
			richtung,
			...(gs1 ? { gs1 } : {})
		});

	it('bucht Datum, Art und Los aus dem Digital Link', async () => {
		const l = await mit_code();
		const r = await scan(`https://id.gs1.org/01/${GTIN}/10/L7?17=271231`, 'ein');
		expect(r.ergebnis.art).toBe('gebucht');
		const [c] = await db.select().from(vorratCharge);
		expect(c).toMatchObject({ menge: 1, los: 'L7', datumArt: 'verbrauch', nurMonat: false });
		expect(c.haltbarBis?.toISOString().slice(0, 10)).toBe('2027-12-31');
		const [z] = await db.select().from(vorrat).where(eq(vorrat.lebensmittelId, l.id));
		await stimmt(z.id);
	});

	it('ein GS1-Text zu einer anderen GTIN zählt nicht', async () => {
		await mit_code();
		await scan('https://id.gs1.org/01/09520123457990?17=271231', 'ein');
		const [c] = await db.select().from(vorratCharge);
		expect(c.haltbarBis).toBeNull();
	});

	it('meldet eine Packung mit bekannter Seriennummer und bucht nichts', async () => {
		await mit_code();
		const code = `https://id.gs1.org/01/${GTIN}/21/S1?17=271231`;
		expect((await scan(code, 'ein')).ergebnis.art).toBe('gebucht');
		expect((await scan(code, 'ein')).ergebnis.art).toBe('schon_da');
		expect(await db.select().from(vorratBuchung)).toHaveLength(1);
	});

	it('entnimmt genau die gescannte Charge, auch aus einer anderen Zeile', async () => {
		const l = await mit_code();
		// Zwei Zeilen derselben Einheit: in der Küche das November-Datum.
		const kueche = await zeile(l.id, { ort: 'kueche' });
		const hwr = await zeile(l.id, { ort: 'hwr' });
		await ein(hwr.id, 2, mit('2027-03-14'));
		await ein(kueche.id, 2, merkmale_aus_code({ haltbarBis: '2027-11-30', datumArt: 'verbrauch', nurMonat: false, los: null, serie: null }));
		await scan(`https://id.gs1.org/01/${GTIN}?17=271130`, 'aus');
		expect(await chargen(kueche.id)).toEqual([[1, '2027-11-30']]);
		expect(await chargen(hwr.id)).toEqual([[2, '2027-03-14']]);
	});
});

describe('Vorratsseite', () => {
	it('das Datumsfeld setzt das Datum der nächsten Charge', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 2, mit('2027-03-14'));
		await ein(v.id, 4, mit('2027-11-01', { datumArt: null }));
		await aktion(vorrat_seite, 'bearbeiten', { id: v.id, haltbar_bis: '2027-04-01', ort: 'hwr' });
		expect(await chargen(v.id)).toEqual([
			[2, '2027-04-01'],
			[4, '2027-11-01']
		]);
		// Unverändert abgeschickt bleibt alles, wie es ist.
		await aktion(vorrat_seite, 'bearbeiten', { id: v.id, haltbar_bis: '2027-04-01', ort: 'hwr' });
		expect(await chargen(v.id)).toHaveLength(2);
		// Trifft es eine gleiche Charge (Datum, Art, Los), werden beide eine.
		await aktion(vorrat_seite, 'bearbeiten', { id: v.id, haltbar_bis: '2027-11-01', ort: 'hwr' });
		expect(await chargen(v.id)).toEqual([[6, '2027-11-01']]);
		const [c] = await db.select().from(vorratCharge).where(eq(vorratCharge.vorratId, v.id));
		expect(c.datumArt).toBeNull();
		await stimmt(v.id);
	});

	it('ohne Bestand gibt es kein Datum', async () => {
		const v = await zeile((await ding()).id);
		await aktion(vorrat_seite, 'bearbeiten', { id: v.id, haltbar_bis: '2027-04-01', ort: 'hwr' });
		const z = await stimmt(v.id);
		expect(z.haltbarBis).toBeNull();
	});

	it('Entfernen und Rückgängig bringen die Chargen zurück', async () => {
		const v = await zeile((await ding()).id);
		await ein(v.id, 2, mit('2027-03-14'));
		await ein(v.id, 4, mit('2027-11-01', { los: 'X' }));
		const vorher = await db.select().from(vorratCharge);
		const r = await aktion(vorrat_seite, 'entfernen', { id: v.id });
		expect(await db.select().from(vorratCharge)).toHaveLength(0);
		// Der Browser schickt die gelöschten Zeilen als JSON zurück.
		await aktion(vorrat_seite, 'wiederherstellen', { zeilen: JSON.stringify(r.geloescht) });
		expect(await db.select().from(vorratCharge)).toEqual(expect.arrayContaining(vorher));
		await stimmt(v.id);
	});
});

describe('Zusammenführen', () => {
	it('nimmt die Chargen mit ihren Daten mit', async () => {
		const ziel = await ding('Tomaten');
		const quelle = await ding('Tomate');
		const a = await zeile(ziel.id, { ort: 'hwr' });
		const b = await zeile(quelle.id, { ort: 'hwr' });
		await ein(a.id, 1, mit('2027-11-01'));
		await ein(b.id, 2, mit('2027-03-14'));
		await ein(b.id, 1, mit('2027-11-01'));
		await lebensmittel_zusammenfuehren(quelle.id, ziel.id, null);
		expect(await chargen(a.id)).toEqual([
			[2, '2027-03-14'],
			[2, '2027-11-01']
		]);
		const z = await stimmt(a.id);
		expect(z.menge).toBe(4);
	});
});
