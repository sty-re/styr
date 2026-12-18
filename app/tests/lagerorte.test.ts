/**
 * Lagerorte einstellbar (2026-12-18): lib/server/lagerorte.ts und die
 * Seite Einstellungen › Lagerorte.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { lebensmittel, produkt, station, vorrat } from '#lib/server/db/schema';
import {
	erster_ort,
	lagerort_anlegen,
	lagerort_entfernen,
	lagerort_umbenennen,
	lagerort_vorauswahl,
	LagerortFehler,
	lagerorte_lesen,
	lagerorte_ordnen,
	lagerorte_zaehlen,
	schluessel_bilden
} from '#lib/server/lagerorte';
import { station_vorgabe } from '#lib/server/station';
import { ORTE_MAX } from '#lib/orte';
import { actions as seite } from '../src/routes/einstellungen/lagerorte/+page.server';
import { actions as vorrat_aktionen } from '../src/routes/vorrat/+page.server';
import { aktion, leeren } from './hilfe';

beforeEach(leeren);

const namen = async () => (await lagerorte_lesen()).map((o) => o.name);
const schluessel = async () => (await lagerorte_lesen()).map((o) => o.schluessel);

async function zeile(ort: string | null, menge = 1) {
	const [l] = await db.insert(lebensmittel).values({ name: `L${Math.random()}`, standardEinheit: 'Stück' }).returning();
	const [v] = await db.insert(vorrat).values({ lebensmittelId: l.id, menge, einheit: 'Stück', ort }).returning();
	return v;
}

describe('Lesen', () => {
	it('legt in einer leeren Tabelle die Startorte an, „Sonstiges“ zuletzt', async () => {
		expect(await namen()).toEqual(['Vorratsraum', 'Küche', 'Tiefkühler', 'Sonstiges']);
		expect((await lagerorte_lesen()).filter((o) => o.vorauswahl).map((o) => o.schluessel)).toEqual(['kueche']);
		expect(await erster_ort()).toBe('hwr');
	});

	it('zählt Sachen mit Bestand je Ort, ohne Ort bei „Sonstiges“', async () => {
		await zeile('kueche');
		await zeile('kueche');
		await zeile('kueche', 0);
		await zeile(null);
		expect(await lagerorte_zaehlen()).toEqual({ kueche: 2, sonstiges: 1 });
	});
});

describe('Ändern', () => {
	it('legt an: Schlüssel aus dem Namen, kein Name doppelt, höchstens ORTE_MAX', async () => {
		const k = await lagerort_anlegen('  Kühlschrank   Keller ');
		expect(k).toMatchObject({ schluessel: 'kuehlschrank-keller', name: 'Kühlschrank Keller' });
		expect((await schluessel()).at(-2)).toBe('kuehlschrank-keller');
		await expect(lagerort_anlegen('küche')).rejects.toThrow('gibt es schon');
		await expect(lagerort_anlegen('')).rejects.toThrow(LagerortFehler);
		while ((await lagerorte_lesen()).length < ORTE_MAX) await lagerort_anlegen(`Ort ${Math.random()}`);
		await expect(lagerort_anlegen('Noch einer')).rejects.toThrow(`Mehr als ${ORTE_MAX}`);
	});

	it('vergibt keinen Schlüssel doppelt und keinen der Abschnitte', () => {
		expect(schluessel_bilden('Keller', ['keller'])).toBe('keller-2');
		expect(schluessel_bilden('Süßigkeiten', [])).toBe('suessigkeiten-2');
		expect(schluessel_bilden('Sonstiges', [])).toBe('sonstiges-2');
		expect(schluessel_bilden('!!!', [])).toBe('ort');
	});

	it('benennt um, der Schlüssel und alles darin bleiben', async () => {
		const v = await zeile('hwr');
		await lagerort_umbenennen('hwr', 'HWR');
		expect((await namen())[0]).toBe('HWR');
		expect((await db.select().from(vorrat).where(eq(vorrat.id, v.id)))[0].ort).toBe('hwr');
		await expect(lagerort_umbenennen('kueche', 'hwr')).rejects.toThrow('gibt es schon');
		await lagerort_umbenennen('hwr', 'hwr'); // nur andere Schreibweise ist erlaubt
	});

	it('ordnet um; „Sonstiges“ bleibt zuletzt, der erste Ort gilt für die Station', async () => {
		await lagerorte_ordnen(['kueche', 'tiefkuehler', 'hwr']);
		expect(await schluessel()).toEqual(['kueche', 'tiefkuehler', 'hwr', 'sonstiges']);
		expect(await station_vorgabe()).toEqual({ name: 'Station', ort: 'kueche' });
		await expect(lagerorte_ordnen(['kueche', 'hwr'])).rejects.toThrow('geändert');
		await expect(lagerorte_ordnen(['kueche', 'kueche', 'hwr'])).rejects.toThrow('geändert');
	});

	it('Vorauswahl: genau ein Ort, gilt beim Eintragen ohne Ort', async () => {
		await lagerort_vorauswahl('tiefkuehler');
		expect((await lagerorte_lesen()).filter((o) => o.vorauswahl).map((o) => o.schluessel)).toEqual(['tiefkuehler']);
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 Brot' });
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 Apfel', ort: 'gibtsnicht' });
		expect((await db.select({ ort: vorrat.ort }).from(vorrat)).map((z) => z.ort)).toEqual(['tiefkuehler', 'tiefkuehler']);
	});
});

describe('Entfernen', () => {
	it('ein leerer Ort geht sofort, „Sonstiges“ nie', async () => {
		await lagerort_entfernen('tiefkuehler');
		expect(await schluessel()).toEqual(['hwr', 'kueche', 'sonstiges']);
		await expect(lagerort_entfernen('sonstiges')).rejects.toThrow('bleibt immer');
	});

	it('mit Inhalt nur mit Ziel: Vorrat, Codes und Stationen wandern, die Vorauswahl auch', async () => {
		const v = await zeile('kueche');
		const [p] = await db.insert(produkt).values({ code: '09520123456788', ort: 'kueche' }).returning();
		const [s] = await db.insert(station).values({ name: 'Küche', ort: 'kueche' }).returning();

		const f = await lagerort_entfernen('kueche').catch((e) => e);
		expect(f).toBeInstanceOf(LagerortFehler);
		expect(f.belegt).toBe(1);
		await expect(lagerort_entfernen('kueche', 'kueche')).rejects.toThrow('Ziel');

		await lagerort_entfernen('kueche', 'hwr');
		expect(await schluessel()).toEqual(['hwr', 'tiefkuehler', 'sonstiges']);
		expect((await db.select().from(vorrat).where(eq(vorrat.id, v.id)))[0].ort).toBe('hwr');
		expect((await db.select().from(produkt).where(eq(produkt.id, p.id)))[0].ort).toBe('hwr');
		expect((await db.select().from(station).where(eq(station.id, s.id)))[0].ort).toBe('hwr');
		expect((await lagerorte_lesen()).find((o) => o.vorauswahl)?.schluessel).toBe('hwr');
	});

	it('ein Code ohne Vorrat zählt auch: die Seite fragt nach dem Ziel (409)', async () => {
		await db.insert(produkt).values({ code: '09520123456788', ort: 'tiefkuehler' });
		const r: any = await seite.entfernen({
			request: new Request('http://styr.test/', { method: 'POST', body: new URLSearchParams({ schluessel: 'tiefkuehler' }) }),
			locals: { benutzer: { id: 'x' } }
		} as any);
		expect(r.status).toBe(409);
		expect(r.data).toMatchObject({ ziel_fuer: 'tiefkuehler', belegt: 1 });
		expect(await schluessel()).toContain('tiefkuehler');
	});

	it('die Seite: anlegen, umbenennen, ordnen und Fehler als Meldung; ohne Anmeldung nichts', async () => {
		const mit = (felder: Record<string, string>) => ({
			request: new Request('http://styr.test/', { method: 'POST', body: new URLSearchParams(felder) }),
			locals: { benutzer: { id: 'x' } }
		});
		expect(await seite.anlegen(mit({ name: 'Keller' }) as any)).toEqual({ erfolg: true });
		expect(await seite.umbenennen(mit({ schluessel: 'keller', name: 'Kellerregal' }) as any)).toEqual({ erfolg: true });
		expect(await seite.ordnen(mit({ reihe: 'keller,hwr,kueche,tiefkuehler' }) as any)).toEqual({ erfolg: true });
		expect(await namen()).toEqual(['Kellerregal', 'Vorratsraum', 'Küche', 'Tiefkühler', 'Sonstiges']);
		const doppelt: any = await seite.anlegen(mit({ name: 'küche' }) as any);
		expect(doppelt.status).toBe(400);
		expect(doppelt.data.fehler).toContain('gibt es schon');
		const ohne: any = await aktion(seite, 'anlegen', { name: 'Garage' });
		expect(ohne.status).toBe(401);
	});
});
