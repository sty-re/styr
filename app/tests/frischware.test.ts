/**
 * Frischware mit Gewicht aus dem Code (2026-12-18, styr-intern #83): Lesen
 * (lib/gs1.ts, lib/scan.ts), Umrechnen (lib/menge.ts) und Buchen an der
 * Station (lib/server/station.ts).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { lebensmittel, produkt, vorrat, vorratBuchung, vorratCharge } from '#lib/server/db/schema';
import { charge_lesen, gs1_lesen, menge_aus_code } from '#lib/gs1';
import { code_lesen, sperr_schluessel } from '#lib/scan';
import { gleiche_einheit, in_einheit } from '#lib/menge';
import { scan_menge, scan_verarbeiten, type ScanErgebnis } from '#lib/server/station';
import { anzahl_aendern } from '#lib/server/vorrat';
import { PRUEF_GTIN_GEWICHT } from '#lib/pruefbogen';
import { mit_pruefziffer } from '#lib/strichcode';
import { aktion, leeren } from './hilfe';
import { actions as station_seite } from '../src/routes/vorrat/station/+page.server';

const G = PRUEF_GTIN_GEWICHT; // 99520123456781
const link = (abfrage: string) => `https://example.com/01/${G}?${abfrage}`;
const felder = (text: string) => {
	const r = gs1_lesen(text);
	if (r?.art !== 'gs1') throw new Error('kein GS1');
	return r.gs1.felder;
};

describe('Gewicht, Volumen und Stückzahl lesen', () => {
	it('Gewicht mit 0, 2 und 3 Nachkommastellen', () => {
		expect(menge_aus_code({ '3100': '000002' })).toEqual({ inhalt: { menge: 2, einheit: 'kg' }, stueck: null });
		expect(menge_aus_code({ '3102': '000125' })).toEqual({ inhalt: { menge: 1.25, einheit: 'kg' }, stueck: null });
		expect(menge_aus_code({ '3103': '000195' })).toEqual({ inhalt: { menge: 0.195, einheit: 'kg' }, stueck: null });
	});

	it('das Beispiel aus dem Issue: 0,195 kg, Preis überlesen', () => {
		expect(menge_aus_code(felder('https://example.com/01/09520123456788?3103=000195&3922=0299&17=201225'))).toEqual({
			inhalt: { menge: 0.195, einheit: 'kg' },
			stueck: null
		});
	});

	it('Volumen in l, Stückzahl aus Feld 30, auch als Elementfolge', () => {
		expect(menge_aus_code({ '3151': '000015' })).toEqual({ inhalt: { menge: 1.5, einheit: 'l' }, stueck: null });
		expect(menge_aus_code(felder(`(01)${G}(30)6`))).toEqual({ inhalt: null, stueck: 6 });
		expect(menge_aus_code(felder(`01${G}3103000500\x1d306`))).toEqual({ inhalt: { menge: 0.5, einheit: 'kg' }, stueck: 6 });
	});

	it('ohne Gewicht, mit null Gramm oder kaputtem Wert: nichts', () => {
		expect(menge_aus_code({ '01': G, '3922': '0299' })).toBeNull();
		expect(menge_aus_code({ '3103': '000000' })).toBeNull();
		expect(menge_aus_code({ '3103': '0001x5' })).toBeNull();
		expect(menge_aus_code({ '30': '0' })).toBeNull();
	});
});

describe('Variables Maß im Leser', () => {
	it('mit Gewicht oder Stückzahl ein Produkt, ohne eine Frischware', () => {
		expect(code_lesen(link('3103=000195'))).toEqual({ art: 'produkt', gtin: G, quelle: 'digital_link' });
		expect(code_lesen(`(01)${G}(30)6`)).toEqual({ art: 'produkt', gtin: G, quelle: 'elementfolge' });
		expect(code_lesen(link('3922=0299'))).toEqual({ art: 'waage' });
		expect(code_lesen(G)).toEqual({ art: 'waage' });
	});

	it('alte Waage-Etiketten mit 2 vorn bleiben Frischware', () => {
		expect(code_lesen(mit_pruefziffer('212345601995'))).toEqual({ art: 'waage' });
	});

	it('Doppelsperre: zwei Stücke derselben Ware zählen zweimal, EAN und QR einer Dose einmal', () => {
		const a = link('3103=000195');
		const b = link('3103=000210');
		const ga = code_lesen(a);
		const gb = code_lesen(b);
		if (ga.art !== 'produkt' || gb.art !== 'produkt') throw new Error();
		expect(sperr_schluessel(ga, a)).not.toBe(sperr_schluessel(gb, b));
		const dose = code_lesen('https://id.gs1.org/01/09520123456788?17=271231');
		if (dose.art !== 'produkt') throw new Error();
		expect(sperr_schluessel(dose, 'x')).toBe('09520123456788');
	});
});

describe('kg und g', () => {
	it('rechnet nur das Komma, nur zwischen kg und g, l und ml', () => {
		expect(in_einheit(0.195, 'kg', 'g')).toBe(195);
		expect(in_einheit(1.5, 'l', 'ml')).toBe(1500);
		expect(in_einheit(0.195, 'kg', 'kg')).toBe(0.195);
		expect(in_einheit(250, 'g', 'kg')).toBe(0.25);
		expect(in_einheit(0.5, 'kg', 'Packung')).toBeNull();
		expect(in_einheit(0.5, 'kg', 'ml')).toBeNull();
	});

	it('sonst bleiben g und kg zwei Einheiten', () => {
		expect(gleiche_einheit('g', 'kg')).toBe(false);
	});

	it('was ein Scan bucht', () => {
		const kg = { inhalt: { menge: 0.195, einheit: 'kg' as const }, stueck: null };
		expect(scan_menge({ menge: 500, einheit: 'g' }, 1, kg)).toEqual({ menge: 195, anzahl: 1, jeScan: null });
		expect(scan_menge({ menge: 1, einheit: 'kg' }, 3, kg)).toEqual({ menge: 0.195, anzahl: 1, jeScan: null });
		expect(scan_menge({ menge: 1, einheit: 'Packung' }, 2, kg)).toEqual({ menge: 2, anzahl: 2, jeScan: 1 });
		expect(scan_menge({ menge: 1, einheit: 'Stück' }, 1, { inhalt: null, stueck: 6 })).toEqual({ menge: 6, anzahl: 6, jeScan: 1 });
		expect(scan_menge({ menge: 500, einheit: 'g' }, 1, null)).toEqual({ menge: 500, anzahl: 1, jeScan: 500 });
	});
});

describe('Buchen an der Station', () => {
	beforeEach(leeren);

	let n = 0;
	const scan = (text: string, mehr: Partial<Parameters<typeof scan_verarbeiten>[0]> = {}) => {
		const f = felder(text);
		return scan_verarbeiten({
			gtin: G,
			schluessel: `frisch-${++n}-${Date.now()}`,
			richtung: 'ein',
			mengeAusCode: menge_aus_code(f),
			charge: charge_lesen(f),
			...mehr
		});
	};
	const gebucht = (r: ScanErgebnis) => {
		if (r.art !== 'gebucht') throw new Error(`erwartet gebucht, war ${r.art}`);
		return r.buchung;
	};
	async function hack(einheit = 'g') {
		const [l] = await db.insert(lebensmittel).values({ name: 'Hackfleisch', standardEinheit: einheit }).returning();
		await db.insert(produkt).values({ code: G, lebensmittelId: l.id, menge: 500, einheit });
		return l;
	}
	const zeilen = async (id: string) => db.select().from(vorrat).where(eq(vorrat.lebensmittelId, id));

	it('bucht das Gewicht aus dem Code auf eine Zeile in g, ohne Stepper', async () => {
		const l = await hack('g');
		const b = gebucht(await scan(link('3103=000195&17=271225')));
		expect([b.menge, b.einheit, b.anzahl, b.jeScan]).toEqual([195, 'g', 1, null]);
		gebucht(await scan(link('3103=000210&17=271227')));
		const [z] = await zeilen(l.id);
		expect(z.menge).toBe(405);
		const cs = await db.select().from(vorratCharge).where(eq(vorratCharge.vorratId, z.id));
		expect(cs.map((c) => c.menge).sort()).toEqual([195, 210]);
		const [j] = await db.select().from(vorratBuchung).limit(1);
		expect(await anzahl_aendern(j.id, 2)).toBeNull();
	});

	it('auf eine Zeile in kg ohne Umrechnung', async () => {
		const l = await hack('kg');
		gebucht(await scan(link('3102=000125')));
		const [z] = await zeilen(l.id);
		expect([z.menge, z.einheit]).toEqual([1.25, 'kg']);
	});

	it('Entnehmen bucht die Charge mit diesem Datum und Gewicht aus', async () => {
		const l = await hack('g');
		gebucht(await scan(link('3103=000195&17=271225')));
		gebucht(await scan(link('3103=000210&17=271220')));
		const b = gebucht(await scan(link('3103=000195&17=271225'), { richtung: 'aus' }));
		expect(b.menge).toBe(-195);
		expect(b.haltbar?.bis).toMatch(/^2027-12-25/);
		const [z] = await zeilen(l.id);
		expect(z.menge).toBe(210);
	});

	it('Produkt in Packungen: das Gewicht zählt nicht, es bleibt bei der Menge je Scan', async () => {
		const [l] = await db.insert(lebensmittel).values({ name: 'Wurst', standardEinheit: 'Packung' }).returning();
		await db.insert(produkt).values({ code: G, lebensmittelId: l.id, menge: 1, einheit: 'Packung' });
		gebucht(await scan(link('3103=000195')));
		const [z] = await zeilen(l.id);
		expect([z.menge, z.einheit]).toEqual([1, 'Packung']);
	});

	it('Stückzahl aus dem Code: der Scan zählt so viele', async () => {
		const [l] = await db.insert(lebensmittel).values({ name: 'Brötchen', standardEinheit: 'Stück' }).returning();
		await db.insert(produkt).values({ code: G, lebensmittelId: l.id, menge: 1, einheit: 'Stück' });
		const b = gebucht(await scan(`(01)${G}(30)6`));
		expect([b.menge, b.anzahl, b.jeScan]).toEqual([6, 6, 1]);
	});

	it('über die Aktion: Gewicht aus dem mitgeschickten Text, unbekannt schlägt es im Dialog vor', async () => {
		const [l] = await db.insert(lebensmittel).values({ name: 'Käse', standardEinheit: 'g' }).returning();
		const text = link('3103=000195');
		const r = await aktion(station_seite, 'scan', { code: G, schluessel: 'frisch-aktion-1', richtung: 'ein', gs1: text });
		expect(r.ergebnis.art).toBe('unbekannt');
		expect(r.ergebnis.produkt.inhaltImCode).toEqual({ menge: 195, einheit: 'g' });
		expect([r.ergebnis.produkt.menge, r.ergebnis.produkt.einheit]).toEqual([195, 'g']);

		const z = await aktion(station_seite, 'zuordnen', {
			produkt: r.ergebnis.produkt.id,
			lebensmittel: l.id,
			je_scan: '195 g',
			schluessel: 'frisch-aktion-1',
			richtung: 'ein',
			gs1: text
		});
		expect(z.ergebnis.art).toBe('gebucht');
		const weiter = await aktion(station_seite, 'scan', { code: G, schluessel: 'frisch-aktion-2', richtung: 'ein', gs1: link('3103=000320') });
		expect(weiter.ergebnis.buchung.menge).toBe(320);
		expect((await zeilen(l.id))[0].menge).toBe(515);
	});
});
