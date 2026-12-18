/**
 * Scanstation (2026-12-06, styr-intern #57–#73): Journal (lib/server/vorrat.ts),
 * Abläufe an der Station (lib/server/station.ts), Namen aus Open Food
 * Facts (lib/produktname.ts) und das Nachschlagen selbst.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import {
	einkaufsposten,
	kauf,
	lebensmittel,
	produkt,
	scanEingang,
	vorrat,
	vorratBuchung
} from '#lib/server/db/schema';
import { buchen, zuruecknehmen, anzahl_aendern } from '#lib/server/vorrat';
import {
	eingang_lesen,
	eingang_zuordnen,
	in_den_eingang,
	produkt_zuordnen,
	scan_verarbeiten,
	station_rueckgaengig,
	type ScanErgebnis
} from '#lib/server/station';
import { einraeumen } from '#lib/server/einraeumen';
import { zaehler } from '#lib/server/zaehler';
import { zuhoeren } from '#lib/server/live';
import { antwort_lesen, drossel_frei, drossel_leeren, nachschlagen, off_setzen, produkt_nachschlagen } from '#lib/server/open_food_facts';
import { AbrufFehler } from '#lib/server/abruf';
import { name_bereinigen, neuer_name, packung_lesen, packung_zeigen, vorschlaege_finden } from '#lib/produktname';
import { aktion, leeren } from './hilfe';
import { hauscode_anlegen } from '#lib/server/codes';
import { actions as vorrat_seite } from '../src/routes/vorrat/+page.server';
import { actions as station_seite } from '../src/routes/vorrat/station/+page.server';

beforeEach(leeren);
// Diese Tests prüfen das Nachschlagen; in Betrieb ist es ohne OPEN_FOOD_FACTS=an aus.
off_setzen(true);

let abmelden: (() => void)[] = [];
afterEach(() => {
	abmelden.forEach((f) => f());
	abmelden = [];
	drossel_leeren();
});

const GTIN = '09520123456788';
const ANDERE = '09520123457990';

async function ding(name: string, standardEinheit = 'Stück') {
	const [l] = await db.insert(lebensmittel).values({ name, standardEinheit }).returning();
	return l;
}

async function zeile(lebensmittelId: string, menge: number, einheit = 'Dose', extra: Partial<typeof vorrat.$inferInsert> = {}) {
	const [v] = await db.insert(vorrat).values({ lebensmittelId, menge, einheit, ...extra }).returning();
	return v;
}

async function code(gtin: string, lebensmittelId: string | null, menge = 1, einheit = 'Dose') {
	const [p] = await db.insert(produkt).values({ code: gtin, lebensmittelId, menge, einheit }).returning();
	return p;
}

const menge_von = async (id: string) =>
	(await db.select({ m: vorrat.menge }).from(vorrat).where(eq(vorrat.id, id)))[0]?.m;

let n = 0;
const scan = (gtin: string, mehr: Partial<Parameters<typeof scan_verarbeiten>[0]> = {}) =>
	scan_verarbeiten({ gtin, schluessel: `test-${++n}-${Date.now()}`, richtung: 'auto', ...mehr });

function gebucht(r: ScanErgebnis) {
	if (r.art !== 'gebucht') throw new Error(`erwartet gebucht, war ${r.art}`);
	return r;
}

describe('Journal', () => {
	it('bucht nie unter null und nimmt genau das zurück', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 3);
		const r = await buchen({ vorratId: v.id, menge: -5, quelle: 'hand' });
		expect(r.art).toBe('gebucht');
		if (r.art !== 'gebucht') return;
		expect(r.buchung.menge).toBe(-3);
		expect(await menge_von(v.id)).toBe(0);

		expect((await zuruecknehmen(r.buchung.id)).art).toBe('zurueck');
		expect(await menge_von(v.id)).toBe(3);
		expect((await zuruecknehmen(r.buchung.id)).art).toBe('schon');
		expect(await menge_von(v.id)).toBe(3);
	});

	it('bucht denselben Schlüssel nur einmal', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 1);
		const a = await buchen({ vorratId: v.id, menge: 2, quelle: 'station', schluessel: 'abc12345' });
		const b = await buchen({ vorratId: v.id, menge: 2, quelle: 'station', schluessel: 'abc12345' });
		expect(a.art === 'gebucht' && !a.doppelt).toBe(true);
		expect(b.art === 'gebucht' && b.doppelt).toBe(true);
		expect(await menge_von(v.id)).toBe(3);
		expect(await db.select().from(vorratBuchung)).toHaveLength(1);
	});

	it('Entnahme aus leerer Zeile bucht nichts', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 0);
		expect((await buchen({ vorratId: v.id, menge: -1, quelle: 'hand' })).art).toBe('leer');
		expect(await db.select().from(vorratBuchung)).toHaveLength(0);
	});

	it('eine angelegte Zeile geht beim Zurücknehmen wieder weg', async () => {
		const t = await ding('Tomaten');
		const r = await buchen({ neu: { lebensmittelId: t.id, einheit: 'Dose', ort: 'hwr' }, menge: 2, quelle: 'station' });
		if (r.art !== 'gebucht') throw new Error();
		expect(r.buchung.zeileAngelegt).toBe(true);
		await zuruecknehmen(r.buchung.id);
		expect(await db.select().from(vorrat)).toHaveLength(0);
	});

	it('Stepper bucht nur die Differenz', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 5);
		const r = await buchen({ vorratId: v.id, menge: -1, quelle: 'station', anzahl: 1, jeScan: 1 });
		if (r.art !== 'gebucht') throw new Error();
		await anzahl_aendern(r.buchung.id, 3);
		expect(await menge_von(v.id)).toBe(2);
		await anzahl_aendern(r.buchung.id, 9); // mehr als da ist: bis null
		expect(await menge_von(v.id)).toBe(0);
		await zuruecknehmen(r.buchung.id);
		expect(await menge_von(v.id)).toBe(5);
	});

	it('Plus und Minus auf der Vorratsseite schreiben das Journal', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 2);
		await aktion(vorrat_seite, 'aendern', { id: v.id, schritt: '1' });
		await aktion(vorrat_seite, 'aendern', { id: v.id, schritt: '-1' });
		const b = await db.select().from(vorratBuchung);
		expect(b.map((x) => x.quelle)).toEqual(['hand', 'hand']);
		expect(await menge_von(v.id)).toBe(2);
	});
});

describe('Station', () => {
	it('entnimmt im Ruhezustand, die Zeile im HWR zuerst (styr-intern #57, #59)', async () => {
		const t = await ding('Tomaten');
		const kueche = await zeile(t.id, 2, 'Dose', { ort: 'kueche' });
		const hwr = await zeile(t.id, 4, 'Dose', { ort: 'hwr', geaendertAm: new Date(Date.now() - 86_400_000) });
		await code(GTIN, t.id);

		const r = gebucht(await scan(GTIN));
		expect(r.buchung.richtung).toBe('aus');
		expect(r.buchung.jetzt).toBe(5);
		expect(await menge_von(hwr.id)).toBe(3);
		expect(await menge_von(kueche.id)).toBe(2);
	});

	it('sagt „leer“, wenn nichts mehr da ist, und legt beim Einräumen eine Zeile an', async () => {
		const t = await ding('Tomaten');
		await code(GTIN, t.id);
		expect((await scan(GTIN)).art).toBe('leer');

		const r = gebucht(await scan(GTIN, { richtung: 'ein', faktor: 6 }));
		expect(r.buchung.menge).toBe(6);
		const [v] = await db.select().from(vorrat);
		expect(v).toMatchObject({ menge: 6, einheit: 'Dose', ort: 'hwr' });
	});

	it('trifft nur dieselbe Einheit, sonst neue Zeile daneben (styr-intern #59)', async () => {
		const t = await ding('Nudeln', 'g');
		const g = await zeile(t.id, 500, 'g');
		await code(GTIN, t.id, 1, 'Packung');
		gebucht(await scan(GTIN, { richtung: 'ein' }));
		expect(await menge_von(g.id)).toBe(500);
		expect(await db.select().from(vorrat)).toHaveLength(2);
	});

	it('frischer Kauf: räumt ein und nimmt den Posten aus dem Wagen (styr-intern #58, #69)', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 1);
		await code(GTIN, t.id);
		const [p] = await db
			.insert(einkaufsposten)
			.values({ lebensmittelId: t.id, menge: 2, einheit: 'Dose', erledigt: true, erledigtAm: new Date() })
			.returning();
		await db.insert(kauf).values({ lebensmittelId: t.id, postenId: p.id, menge: 2, einheit: 'Dose' });

		const r = gebucht(await scan(GTIN));
		expect(r.runde).toBe(true);
		expect(r.ausDemWagen).toBe(true);
		expect(await menge_von(v.id)).toBe(2);
		expect(await db.select().from(einkaufsposten)).toHaveLength(0);
		const [k] = await db.select().from(kauf);
		expect(k.eingeraeumtDurch).toBe('station');

		// Rückgängig: Posten zurück in den Wagen, Kauf wieder offen.
		await station_rueckgaengig(r.buchung.id);
		expect(await db.select().from(einkaufsposten)).toHaveLength(1);
		expect((await db.select().from(kauf))[0].eingeraeumtAm).toBeNull();
		expect(await menge_von(v.id)).toBe(1);
	});

	it('über die Liste eingeräumt: bucht nichts und sagt es (styr-intern #58)', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 1);
		await code(GTIN, t.id);
		await db.insert(einkaufsposten).values({ lebensmittelId: t.id, menge: 2, einheit: 'Dose', erledigt: true, erledigtAm: new Date() });
		await db.insert(kauf).values({ lebensmittelId: t.id, menge: 2, einheit: 'Dose' });
		const [p] = await db.select().from(einkaufsposten);
		await db.update(kauf).set({ postenId: p.id });

		await einraeumen(undefined);
		expect(await menge_von(v.id)).toBe(3);
		expect((await db.select().from(kauf))[0].eingeraeumtDurch).toBe('liste');

		expect((await scan(GTIN)).art).toBe('schon_eingeraeumt');
		expect(await menge_von(v.id)).toBe(3);
		// „Trotzdem entnehmen“
		gebucht(await scan(GTIN, { richtung: 'aus' }));
		expect(await menge_von(v.id)).toBe(2);
	});

	it('Mindestmenge: auf die Liste nur beim Unterschreiten, nicht wenn im Wagen (styr-intern #70)', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 3, 'Dose', { mindestmenge: 2 });
		await code(GTIN, t.id);

		expect(gebucht(await scan(GTIN)).aufDieListe).toBe(false); // 3 → 2
		const r = gebucht(await scan(GTIN)); // 2 → 1
		expect(r.aufDieListe).toBe(true);
		const posten = await db.select().from(einkaufsposten);
		expect(posten).toHaveLength(1);
		expect(posten[0]).toMatchObject({ lebensmittelId: t.id, menge: 3, einheit: 'Dose', erledigt: false });

		expect(gebucht(await scan(GTIN)).aufDieListe).toBe(false); // 1 → 0, schon drauf
		await station_rueckgaengig(null); // die letzte
		await station_rueckgaengig(r.buchung.id); // die mit dem Posten
		expect(await db.select().from(einkaufsposten)).toHaveLength(0);
		expect(await menge_von(v.id)).toBe(2);

		// Abgehakt im Wagen: nichts Neues
		await db.insert(einkaufsposten).values({ lebensmittelId: t.id, erledigt: true, erledigtAm: new Date() });
		expect(gebucht(await scan(GTIN)).aufDieListe).toBe(false);
	});

	it('setzt Süßigkeiten nicht von selbst auf die Liste', async () => {
		const t = await ding('Schokolade');
		await db.update(lebensmittel).set({ kategorie: 'suessigkeiten' }).where(eq(lebensmittel.id, t.id));
		const v = await zeile(t.id, 2, 'Dose', { mindestmenge: 2 });
		await code(GTIN, t.id);
		expect(gebucht(await scan(GTIN)).aufDieListe).toBe(false);
		expect(await menge_von(v.id)).toBe(1);
		expect(await db.select().from(einkaufsposten)).toHaveLength(0);
	});

	it('Mindestmenge zählt über alle Zeilen derselben Einheit (styr-intern #59)', async () => {
		const t = await ding('Nudeln');
		await zeile(t.id, 6, 'Dose', { ort: 'hwr' });
		await zeile(t.id, 1, 'Dose', { ort: 'kueche', mindestmenge: 2 });
		await code(GTIN, t.id);
		expect(gebucht(await scan(GTIN)).aufDieListe).toBe(false);
		expect(await db.select().from(einkaufsposten)).toHaveLength(0);
	});

	it('derselbe Scan zweimal gesendet zählt einmal (styr-intern #73)', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 5);
		await code(GTIN, t.id);
		const e = { gtin: GTIN, schluessel: 'gleich-123', richtung: 'auto' as const };
		gebucht(await scan_verarbeiten(e));
		expect(gebucht(await scan_verarbeiten(e)).doppelt).toBe(true);
		expect(await menge_von(v.id)).toBe(4);
	});

	it('nachgesendet bucht mit der Zeit des Scans, Unbekanntes geht in den Eingang (styr-intern #73)', async () => {
		const t = await ding('Tomaten');
		await zeile(t.id, 5);
		await code(GTIN, t.id);
		const zeit = new Date(Date.now() - 3600_000);
		const r = gebucht(await scan(GTIN, { zeit, nachgesendet: true }));
		expect(new Date(r.buchung.zeitpunkt).getTime()).toBe(zeit.getTime());

		const zukunft = gebucht(await scan(GTIN, { zeit: new Date(Date.now() + 86_400_000) }));
		expect(new Date(zukunft.buchung.zeitpunkt).getTime()).toBeLessThanOrEqual(Date.now());

		expect((await scan(ANDERE, { nachgesendet: true })).art).toBe('eingang');
		expect(await db.select().from(scanEingang)).toHaveLength(1);
	});

	it('Rückgängig ohne Buchung nimmt die letzte der Station, nicht älter als 10 Minuten', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 5);
		await code(GTIN, t.id);
		gebucht(await scan(GTIN, { zeit: new Date(Date.now() - 20 * 60_000) }));
		expect(await station_rueckgaengig(null)).toBeNull();
		gebucht(await scan(GTIN));
		expect(await menge_von(v.id)).toBe(3);
		expect((await station_rueckgaengig(null))?.zurueckgenommen).toBe(true);
		expect(await menge_von(v.id)).toBe(4);
	});

	it('meldet jede Buchung live als Vorrat, mit Liste nur wenn nötig', async () => {
		const gehoert: string[] = [];
		abmelden.push(zuhoeren((b) => gehoert.push(b)));
		const t = await ding('Tomaten');
		await zeile(t.id, 3, 'Dose', { mindestmenge: 3 });
		await code(GTIN, t.id);
		gebucht(await scan(GTIN));
		expect(gehoert).toEqual(['vorrat', 'liste']);
		gebucht(await scan(GTIN));
		expect(gehoert).toEqual(['vorrat', 'liste', 'vorrat']);
	});
});

describe('Unbekannte Codes und Eingang', () => {
	it('unbekannt: Produkt angelegt, Zuordnen bucht den wartenden Scan (styr-intern #66)', async () => {
		const t = await ding('Tomaten');
		const r = await scan(ANDERE);
		expect(r.art).toBe('unbekannt');
		if (r.art !== 'unbekannt') return;
		expect(r.produkt.code).toBe('9520123457990');

		await produkt_zuordnen({ produktId: r.produkt.id, lebensmittelId: t.id, menge: 1, einheit: 'Dose' });
		const b = gebucht(await scan(ANDERE, { richtung: 'ein' }));
		expect(b.buchung.name).toBe('Tomaten');
		expect(b.buchung.jetzt).toBe(1);
	});

	it('neues Lebensmittel per Name', async () => {
		const r = await scan(ANDERE);
		if (r.art !== 'unbekannt') throw new Error();
		const p = await produkt_zuordnen({ produktId: r.produkt.id, neuerName: 'Kokosmilch', menge: 1, einheit: 'Dose' });
		const [l] = await db.select().from(lebensmittel).where(eq(lebensmittel.id, p.lebensmittelId!));
		expect(l.name).toBe('Kokosmilch');
	});

	it('Eingang: Zugänge werden gebucht, Entnahmen nur zugeordnet (styr-intern #71)', async () => {
		const t = await ding('Tomaten');
		await zeile(t.id, 2);
		const r = await scan(ANDERE);
		if (r.art !== 'unbekannt') throw new Error();
		await in_den_eingang(r.produkt.id, 'ein', 6, 'e-1aaaaaaa');
		await in_den_eingang(r.produkt.id, 'aus', 1, 'e-2aaaaaaa');
		await in_den_eingang(r.produkt.id, 'auto', 1, 'e-3aaaaaaa'); // kein Kauf → wäre Entnahme

		expect(await eingang_lesen()).toMatchObject([{ scans: 3, code: '9520123457990' }]);
		expect((await zaehler()).vorrat).toBe(1);

		const n = await eingang_zuordnen({ produktId: r.produkt.id, lebensmittelId: t.id, menge: 1, einheit: 'Dose' }, null);
		expect(n).toBe(1);
		const [v] = await db.select().from(vorrat);
		expect(v.menge).toBe(8);
		expect(await db.select().from(scanEingang)).toHaveLength(0);
		expect((await zaehler()).vorrat).toBe(0);
	});
});

describe('Kamera am iPhone (styr-intern #76)', () => {
	it('bucht mit Quelle „kamera“, ohne Station, und bevorzugt beim Entnehmen nicht den HWR', async () => {
		const t = await ding('Tomaten');
		const kueche = await zeile(t.id, 2, 'Dose', { ort: 'kueche' });
		const hwr = await zeile(t.id, 4, 'Dose', { ort: 'hwr', geaendertAm: new Date(Date.now() - 86_400_000) });
		await code(GTIN, t.id);

		const r = gebucht(await scan(GTIN, { richtung: 'aus', geraet: 'kamera' }));
		expect(await menge_von(kueche.id)).toBe(1);
		expect(await menge_von(hwr.id)).toBe(4);
		const [b] = await db.select().from(vorratBuchung).where(eq(vorratBuchung.id, r.buchung.id));
		expect(b.quelle).toBe('kamera');
		expect(b.station).toBeNull();
	});

	it('„Rückgängig“ von der Befehlskarte lässt Kamera-Buchungen in Ruhe, per Id geht es', async () => {
		const t = await ding('Tomaten');
		const v = await zeile(t.id, 5);
		await code(GTIN, t.id);
		const r = gebucht(await scan(GTIN, { richtung: 'aus', geraet: 'kamera' }));
		expect(await station_rueckgaengig(null)).toBeNull();
		expect((await station_rueckgaengig(r.buchung.id))?.zurueckgenommen).toBe(true);
		expect(await menge_von(v.id)).toBe(5);
	});

	it('Aktionen der Station: Kamera-Scan, Zuordnen mit „je Scan“ bucht gleich, auch eine Entnahme', async () => {
		const t = await ding('Kokosmilch', 'Dose');
		const v = await zeile(t.id, 3);
		const r = await aktion(station_seite, 'scan', { code: ANDERE, schluessel: 'kamera-1aaaaaaa', richtung: 'aus', geraet: 'kamera' });
		expect(r.ergebnis.art).toBe('unbekannt');

		const z = await aktion(station_seite, 'zuordnen', {
			produkt: r.ergebnis.produkt.id,
			lebensmittel: t.id,
			je_scan: '1 Dose',
			schluessel: 'kamera-1aaaaaaa',
			richtung: 'aus',
			geraet: 'kamera'
		});
		expect(z.ergebnis.art).toBe('gebucht');
		expect(await menge_von(v.id)).toBe(2);
		const [p] = await db.select().from(produkt).where(eq(produkt.code, ANDERE));
		expect([p.menge, p.einheit]).toEqual([1, 'Dose']);
		const [b] = await db.select().from(vorratBuchung);
		expect(b.quelle).toBe('kamera');
	});

	it('„Später zuordnen“ aus der Kamera: Eingang ohne Station, Nachbuchen als Kamera', async () => {
		const t = await ding('Tomaten');
		const r = await scan(ANDERE, { geraet: 'kamera' });
		if (r.art !== 'unbekannt') throw new Error();
		await aktion(station_seite, 'spaeter', { produkt: r.produkt.id, richtung: 'ein', schluessel: 'kamera-2aaaaaaa', geraet: 'kamera' });
		const [e] = await db.select().from(scanEingang);
		expect(e.station).toBeNull();

		expect(await eingang_zuordnen({ produktId: r.produkt.id, lebensmittelId: t.id, menge: 1, einheit: 'Dose' }, null)).toBe(1);
		const [b] = await db.select().from(vorratBuchung);
		expect(b.quelle).toBe('kamera');
	});
});

describe('Codes auf der Vorratsseite', () => {
	it('Code ändern und löschen, Löschen lässt sich zurücknehmen', async () => {
		const t = await ding('Tomaten');
		const p = await code(GTIN, t.id);
		await aktion(vorrat_seite, 'code_aendern', { id: p.id, je_scan: '2 Dose' });
		expect((await db.select().from(produkt))[0]).toMatchObject({ menge: 2, einheit: 'Dose' });

		const r = await aktion(vorrat_seite, 'code_loeschen', { id: p.id });
		expect(await db.select().from(produkt)).toHaveLength(0);
		await aktion(vorrat_seite, 'code_wiederherstellen', { zeilen: JSON.stringify(r.geloescht) });
		expect((await db.select().from(produkt))[0]).toMatchObject({ code: GTIN, lebensmittelId: t.id, menge: 2 });
	});
});

describe('Produktnamen', () => {
	it('liest Packungsgrößen', () => {
		expect(packung_lesen('500 g')).toEqual({ menge: 500, einheit: 'g' });
		expect(packung_lesen('1,5 l')).toEqual({ menge: 1.5, einheit: 'l' });
		expect(packung_lesen('6 x 1 l')).toEqual({ menge: 6, einheit: 'Packung' });
		expect(packung_lesen('40 Stück')).toEqual({ menge: 40, einheit: 'Stück' });
		expect(packung_lesen('etwas')).toBeNull();
		expect(packung_lesen(null)).toBeNull();
	});

	it('bereinigt Namen', () => {
		expect(name_bereinigen('Bio Tomaten gehackt 400 g', 'Gut & Günstig')).toBe('Tomaten gehackt');
		expect(name_bereinigen('Gut & Günstig Bio Tomaten gehackt 400g', 'Gut & Günstig')).toBe('Tomaten gehackt');
		expect(name_bereinigen('Barilla Spaghetti n.5', 'Barilla')).toBe('Spaghetti n.5');
		// 2026-12-06: ausgeschriebene Einheiten, und nur die Marke übrig
		expect(name_bereinigen('Coca-Cola 1 Liter', 'Coca-Cola')).toBe('Coca-Cola');
		expect(name_bereinigen('Milch 1,5 Liter', 'Weihenstephan')).toBe('Milch');
		expect(name_bereinigen('Mehl Type 405 1 Kilogramm', null)).toBe('Mehl Type 405');
		expect(name_bereinigen('500 g', null)).toBe('');
		expect(packung_zeigen('6pcs')).toBe('6 Stück');
		expect(packung_zeigen('500g')).toBe('500 g');
		expect(packung_zeigen('240.0 g')).toBe('240.0 g');
		expect(neuer_name('Tomaten gehackt')).toBe('Tomaten, gehackt');
		expect(neuer_name('kokosmilch')).toBe('Kokosmilch');
		expect(neuer_name('')).toBe('');
	});

	it('schlägt Bekanntes vor, auch in der Einzahl', () => {
		const bekannte = [
			{ id: '1', name: 'Tomate', standardEinheit: 'Stück' },
			{ id: '2', name: 'Tomatenmark', standardEinheit: 'Tube' },
			{ id: '3', name: 'Milch', standardEinheit: 'l' }
		] as never[];
		const v = vorschlaege_finden('Tomaten gehackt', bekannte);
		expect(v.map((x: { id: string }) => x.id)).toContain('1');
		expect(v.map((x: { id: string }) => x.id)).not.toContain('3');
	});
});

describe('Open Food Facts', () => {
	const antwort = (json: unknown) => async () => ({
		daten: new TextEncoder().encode(JSON.stringify(json)),
		url: new URL('https://world.openfoodfacts.org/')
	});

	it('liest eine Antwort', async () => {
		const r = await nachschlagen(
			GTIN,
			antwort({ status: 'success', product: { product_name_de: 'Tomaten gehackt', brands: 'Gut & Günstig, Edeka', quantity: '400 g' } })
		);
		expect(r).toEqual({ status: 'gefunden', bezeichnung: 'Tomaten gehackt', marke: 'Gut & Günstig', packung: '400 g', bild: null });
		expect(antwort_lesen({ status: 'failure' })).toEqual({ status: 'unbekannt' });
	});

	it('404 heißt unbekannt, Zeitüberschreitung Fehler', async () => {
		expect(
			await nachschlagen(GTIN, async () => {
				throw new AbrufFehler('weg', 404);
			})
		).toEqual({ status: 'unbekannt' });
		expect(
			await nachschlagen(GTIN, async () => {
				throw new AbrufFehler('Zeit');
			})
		).toEqual({ status: 'fehler' });
	});

	it('fragt jeden Code einmal, nach Fehler wieder', async () => {
		let fragen = 0;
		const [p] = await db.insert(produkt).values({ code: GTIN }).returning();
		const fehler = async () => {
			fragen++;
			throw new AbrufFehler('Zeit');
		};
		const p2 = await produkt_nachschlagen(p, fehler);
		expect(p2.nachschlag).toBe('fehler');
		const zaehlend = async () => {
			fragen++;
			return antwort({ product: { product_name: 'Tomaten' } })();
		};
		const p3 = await produkt_nachschlagen(p2, zaehlend);
		expect(p3).toMatchObject({ nachschlag: 'gefunden', bezeichnung: 'Tomaten' });
		await produkt_nachschlagen(p3, zaehlend);
		expect(fragen).toBe(2);
	});

	it('drosselt auf 10 je Minute', () => {
		const t = 1_000_000;
		for (let i = 0; i < 10; i++) expect(drossel_frei(t + i)).toBe(true);
		expect(drossel_frei(t + 100)).toBe(false);
		expect(drossel_frei(t + 61_000)).toBe(true);
	});
});

describe('Hauscodes (2026-12-07)', () => {
	it('zählen hoch und buchen ohne Open Food Facts', async () => {
		const brot = await ding('Brot');
		const eier = await ding('Eier');
		const v = await zeile(brot.id, 1, 'Stück');
		const a = await hauscode_anlegen({ lebensmittelId: brot.id, menge: 1, einheit: 'Stück' });
		const b = await hauscode_anlegen({ lebensmittelId: eier.id, menge: 6, einheit: 'Stück' });
		expect([a.code, b.code]).toEqual(['STRH0001', 'STRH0002']);
		expect(a).toMatchObject({ bezeichnung: 'Brot', nachschlag: 'unbekannt', bildNachschlag: 'keins' });

		const r = gebucht(await scan('STRH0001', { richtung: 'ein' }));
		expect(r.buchung.name).toBe('Brot');
		expect(await menge_von(v.id)).toBe(2);
		gebucht(await scan('STRH0001', { richtung: 'aus' }));
		expect(await menge_von(v.id)).toBe(1);
	});

	it('eine Lücke füllt Styr nicht, es zählt vom höchsten weiter', async () => {
		const brot = await ding('Brot');
		await code('STRH0041', brot.id, 1, 'Stück');
		const neu = await hauscode_anlegen({ lebensmittelId: brot.id, menge: 1, einheit: 'Stück' });
		expect(neu.code).toBe('STRH0042');
	});

	it('Open Food Facts wird für einen Hauscode nie gefragt', async () => {
		let gefragt = false;
		const r = await nachschlagen('STRH0003', async () => {
			gefragt = true;
			throw new Error('nicht fragen');
		});
		expect(r).toEqual({ status: 'unbekannt' });
		expect(gefragt).toBe(false);
	});

	it('„Ohne Code“ mit Hauscode: ein Scan zählt die eingetragene Menge, je Packungsgröße ein Code', async () => {
		const r1 = await aktion(vorrat_seite, 'hinzufuegen', { eingabe: '6 Eier', ort: 'kueche', hauscode: '1' });
		expect(r1).toMatchObject({ erfolg: true, hauscode: 'STRH0001' });
		const [p] = await db.select().from(produkt).where(eq(produkt.code, 'STRH0001'));
		expect(p).toMatchObject({ menge: 6, einheit: 'Stück' });
		const r2 = await aktion(vorrat_seite, 'hinzufuegen', { eingabe: '6 Eier', ort: 'kueche', hauscode: '1' });
		expect(r2).toMatchObject({ erfolg: true, hauscode: 'STRH0001' });
		expect((await db.select().from(produkt)).length).toBe(1);
		const r3 = await aktion(vorrat_seite, 'hinzufuegen', { eingabe: '12 Eier', ort: 'kueche', hauscode: '1' });
		expect(r3).toMatchObject({ erfolg: true, hauscode: 'STRH0002' });
		const [p12] = await db.select().from(produkt).where(eq(produkt.code, 'STRH0002'));
		expect(p12).toMatchObject({ menge: 12, einheit: 'Stück' });
	});

	it('Aktion hauscode_neu prüft die Menge', async () => {
		const brot = await ding('Brot');
		const schlecht = await aktion(vorrat_seite, 'hauscode_neu', { lebensmittel: brot.id, je_scan: 'Brot' });
		expect(schlecht.status).toBe(400);
		const gut = await aktion(vorrat_seite, 'hauscode_neu', { lebensmittel: brot.id, je_scan: '1 Brot' });
		expect(gut).toMatchObject({ erfolg: true, hauscode: 'STRH0001' });
	});
});
