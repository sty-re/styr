/**
 * Haltbarkeit zeigen und pflegen (2026-12-18, styr-intern #84): Wortlaut je Art,
 * Packungen im Blatt „Vorrat ändern“ und was Station und Kamera nach dem
 * Scan zum Datum sagen.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { asc, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { lebensmittel, vorrat, vorratBuchung, vorratCharge } from '#lib/server/db/schema';
import { buchen } from '#lib/server/vorrat';
import { buchung_anzeigen } from '#lib/server/station';
import type { Merkmale } from '#lib/server/chargen';
import {
	anteil_text,
	datum_kurz,
	datum_lang,
	datum_zeigen,
	haltbar_meldung,
	haltbarkeit_text,
	stufe,
	type Haltbar
} from '#lib/haltbarkeit';
import { aktion, leeren } from './hilfe';
import { actions as vorrat_seite, load as vorrat_laden } from '../src/routes/vorrat/+page.server';

beforeEach(leeren);

/** Mittags, damit die Zeitzone den Tag nicht verschiebt. */
const HEUTE = new Date('2026-12-18T12:00:00');
const h = (bis: string, art: Haltbar['art'] = 'mhd', nurMonat = false): Haltbar => ({ bis, art, nurMonat });

describe('Wortlaut', () => {
	it('MHD und von Hand: wie bisher, danach „MHD … über“', () => {
		for (const art of ['mhd', null] as const) {
			expect(haltbarkeit_text(h('2026-12-26', art), HEUTE)).toBeNull();
			expect(haltbarkeit_text(h('2026-12-25', art), HEUTE)).toBe('noch 7 Tage');
			expect(haltbarkeit_text(h('2026-12-19', art), HEUTE)).toBe('noch bis morgen');
			expect(haltbarkeit_text(h('2026-12-18', art), HEUTE)).toBe('läuft heute ab');
			expect(haltbarkeit_text(h('2026-12-17', art), HEUTE)).toBe('MHD seit gestern über');
			expect(haltbarkeit_text(h('2026-12-15', art), HEUTE)).toBe('MHD seit 3 Tagen über');
		}
	});

	it('Verbrauchsdatum: „verbrauchen“, danach „abgelaufen“', () => {
		expect(haltbarkeit_text(h('2026-12-26', 'verbrauch'), HEUTE)).toBeNull();
		expect(haltbarkeit_text(h('2026-12-23', 'verbrauch'), HEUTE)).toBe('in 5 Tagen verbrauchen');
		expect(haltbarkeit_text(h('2026-12-19', 'verbrauch'), HEUTE)).toBe('bis morgen verbrauchen');
		expect(haltbarkeit_text(h('2026-12-18', 'verbrauch'), HEUTE)).toBe('heute verbrauchen');
		expect(haltbarkeit_text(h('2026-12-17', 'verbrauch'), HEUTE)).toBe('seit gestern abgelaufen');
		expect(haltbarkeit_text(h('2026-12-16', 'verbrauch'), HEUTE)).toBe('seit 2 Tagen abgelaufen');
	});

	it('nur der Monat: „bis Ende Dezember“ statt der Tage', () => {
		expect(haltbarkeit_text(h('2026-12-31', 'mhd', true), new Date('2026-12-26T12:00:00'))).toBe('bis Ende Dezember');
		expect(haltbarkeit_text(h('2026-12-31', 'mhd', true), HEUTE)).toBeNull();
		expect(haltbarkeit_text(h('2026-11-30', 'mhd', true), HEUTE)).toBe('MHD seit 18 Tagen über');
	});

	it('Stufen für Farbe und Ton', () => {
		expect(stufe(null, HEUTE)).toBe('ruhig');
		expect(stufe(h('2026-12-21'), HEUTE)).toBe('ruhig');
		expect(stufe(h('2026-12-20'), HEUTE)).toBe('bald');
		expect(stufe(h('2026-12-17'), HEUTE)).toBe('ueber');
		expect(stufe(h('2026-12-17', null), HEUTE)).toBe('ueber');
		expect(stufe(h('2026-12-17', 'verbrauch'), HEUTE)).toBe('abgelaufen');
	});

	it('Datum im Blatt und an der Station', () => {
		expect(datum_zeigen(h('2027-03-14T00:00:00.000Z'))).toBe('14.03.2027');
		expect(datum_zeigen(h('2026-12-31T00:00:00.000Z', 'mhd', true))).toBe('Ende 12/2026');
		expect(datum_kurz(h('2027-03-14'))).toBe('MHD 14.03.2027');
		expect(datum_kurz(h('2027-03-14', 'verbrauch'))).toBe('verbrauchen bis 14.03.2027');
		expect(datum_kurz(h('2027-03-14', null))).toBe('bis 14.03.2027');
		expect(datum_lang(h('2027-03-14'))).toBe('haltbar bis 14.03.2027');
		expect(datum_lang(h('2026-12-22', 'verbrauch'))).toBe('zu verbrauchen bis 22.12.2026');
		expect(anteil_text(2, 6)).toBe('2 von 6 · ');
		expect(anteil_text(6, 6)).toBe('');
	});

	it('Meldung nach dem Scan', () => {
		const menge = (n: number) => `${n} Dosen`;
		expect(haltbar_meldung({ richtung: 'aus', haltbar: null, aelter: null }, menge, HEUTE)).toBeNull();
		expect(haltbar_meldung({ richtung: 'ein', haltbar: h('2027-03-14'), aelter: null }, menge, HEUTE)).toEqual({
			stufe: 'ruhig',
			warnung: null,
			datum: 'haltbar bis 14.03.2027',
			aelter: null
		});
		expect(haltbar_meldung({ richtung: 'aus', haltbar: h('2026-12-16', 'verbrauch'), aelter: null }, menge, HEUTE)).toEqual({
			stufe: 'abgelaufen',
			warnung: 'Seit 2 Tagen abgelaufen',
			datum: 'zu verbrauchen bis 16.12.2026 · trotzdem ausgebucht',
			aelter: null
		});
		expect(haltbar_meldung({ richtung: 'aus', haltbar: h('2026-12-15'), aelter: null }, menge, HEUTE)?.warnung).toBe(
			'MHD seit 3 Tagen über'
		);
		expect(
			haltbar_meldung({ richtung: 'aus', haltbar: h('2027-03-14'), aelter: { ...h('2026-12-31', 'mhd', true), menge: 2 } }, menge, HEUTE)
		).toMatchObject({ datum: 'diese: haltbar bis 14.03.2027', aelter: 'Im Vorrat steht noch eine ältere: 2 Dosen MHD Ende 12/2026' });
		// Beim Einräumen interessiert die ältere nicht.
		expect(haltbar_meldung({ richtung: 'ein', haltbar: null, aelter: { ...h('2026-12-31'), menge: 2 } }, menge, HEUTE)).toBeNull();
	});
});

/* ------------------------------------------------------------------ */

const tag = (t: string) => new Date(t);
const mit = (haltbarBis: string | null, extra: Partial<Merkmale> = {}): Merkmale => ({
	haltbarBis: haltbarBis ? tag(haltbarBis) : null,
	datumArt: haltbarBis ? 'mhd' : null,
	nurMonat: false,
	los: null,
	serie: null,
	...extra
});

async function zeile(name = 'Tomaten', ort = 'hwr') {
	const [l] = await db.insert(lebensmittel).values({ name, standardEinheit: 'Dose' }).returning();
	const [v] = await db.insert(vorrat).values({ lebensmittelId: l.id, menge: 0, einheit: 'Dose', ort }).returning();
	return v;
}

const ein = (vorratId: string, menge: number, charge: Merkmale | null = null) =>
	buchen({ vorratId, menge, quelle: 'station', charge });

async function chargen(vorratId: string) {
	return db
		.select()
		.from(vorratCharge)
		.where(eq(vorratCharge.vorratId, vorratId))
		.orderBy(sql`${vorratCharge.haltbarBis} asc nulls last`, asc(vorratCharge.eingeraeumtAm));
}

async function stand(vorratId: string) {
	const [z] = await db.select().from(vorrat).where(eq(vorrat.id, vorratId));
	return { menge: z.menge, bis: z.haltbarBis?.toISOString().slice(0, 10) ?? null };
}

describe('Packungen im Blatt', () => {
	it('die Seite liefert die Packungen in Entnahme-Reihenfolge', async () => {
		const v = await zeile();
		await ein(v.id, 1);
		await ein(v.id, 3, mit('2027-03-14'));
		await ein(v.id, 2, mit('2026-12-31', { nurMonat: true, los: 'L42' }));
		const seite = (await vorrat_laden({ cookies: { get: () => '' } } as never)) as any;
		const z = seite.bestand.find((b: { id: string }) => b.id === v.id);
		expect(z.chargen.map((c: any) => [c.menge, c.haltbarBis?.slice(0, 10) ?? null, c.los])).toEqual([
			[2, '2026-12-31', 'L42'],
			[3, '2027-03-14', null],
			[1, null, null]
		]);
		expect(z.chargen[0]).toMatchObject({ datumArt: 'mhd', nurMonat: true });
	});

	it('Datum nachtragen, Art und nur der Monat', async () => {
		const v = await zeile();
		await ein(v.id, 1);
		const [c] = await chargen(v.id);
		await aktion(vorrat_seite, 'charge_sichern', { id: c.id, vorrat: v.id, datum: '2027-02-10', art: 'verbrauch', menge: '1' });
		let [neu] = await chargen(v.id);
		expect(neu).toMatchObject({ id: c.id, datumArt: 'verbrauch', nurMonat: false, menge: 1 });
		expect(await stand(v.id)).toEqual({ menge: 1, bis: '2027-02-10' });
		// Nur der Monat: das Monatsende.
		await aktion(vorrat_seite, 'charge_sichern', { id: c.id, vorrat: v.id, datum: '2027-02-10', art: 'mhd', nur_monat: '1', menge: '1' });
		[neu] = await chargen(v.id);
		expect(neu).toMatchObject({ datumArt: 'mhd', nurMonat: true });
		expect(await stand(v.id)).toEqual({ menge: 1, bis: '2027-02-28' });
		// Datum wieder weg: ohne Art und ohne Monatsmerker.
		await aktion(vorrat_seite, 'charge_sichern', { id: c.id, vorrat: v.id, datum: '', art: 'mhd', nur_monat: '1', menge: '1' });
		[neu] = await chargen(v.id);
		expect(neu).toMatchObject({ haltbarBis: null, datumArt: null, nurMonat: false });
		expect(await stand(v.id)).toEqual({ menge: 1, bis: null });
	});

	it('gleiches Datum wie eine andere Packung: beide werden eine, Los bleibt', async () => {
		const v = await zeile();
		await ein(v.id, 2, mit('2027-03-14'));
		await ein(v.id, 1);
		const [, ohne] = await chargen(v.id);
		await aktion(vorrat_seite, 'charge_sichern', { id: ohne.id, vorrat: v.id, datum: '2027-03-14', art: 'mhd', menge: '1' });
		expect((await chargen(v.id)).map((c) => c.menge)).toEqual([3]);

		const w = await zeile('Mais');
		await ein(w.id, 1, mit('2027-01-01', { los: 'A' }));
		const [mit_los] = await chargen(w.id);
		await aktion(vorrat_seite, 'charge_sichern', { id: mit_los.id, vorrat: w.id, datum: '2027-05-01', art: 'mhd', menge: '1' });
		expect((await chargen(w.id))[0]).toMatchObject({ los: 'A', datumArt: 'mhd' });
	});

	it('Menge ändern bucht auf genau diese Packung, mit Journal', async () => {
		const v = await zeile();
		await ein(v.id, 2, mit('2027-01-01'));
		await ein(v.id, 4, mit('2027-06-01'));
		const [, spaet] = await chargen(v.id);
		await aktion(vorrat_seite, 'charge_sichern', { id: spaet.id, vorrat: v.id, datum: '2027-06-01', art: 'mhd', menge: '1' });
		expect((await chargen(v.id)).map((c) => c.menge)).toEqual([2, 1]);
		expect(await stand(v.id)).toEqual({ menge: 3, bis: '2027-01-01' });
		const [b] = await db.select().from(vorratBuchung).where(eq(vorratBuchung.quelle, 'hand'));
		expect(b.menge).toBe(-3);
		expect(b.chargen).toEqual([expect.objectContaining({ chargeId: spaet.id, menge: -3 })]);
		// Mehr geht in dieselbe Packung, nicht in eine neue.
		await aktion(vorrat_seite, 'charge_sichern', { id: spaet.id, vorrat: v.id, datum: '2027-06-01', art: 'mhd', menge: '5' });
		expect((await chargen(v.id)).map((c) => c.menge)).toEqual([2, 5]);
	});

	it('falsche Eingaben', async () => {
		const v = await zeile();
		await ein(v.id, 1);
		const [c] = await chargen(v.id);
		const r1 = await aktion(vorrat_seite, 'charge_sichern', { id: c.id, vorrat: v.id, datum: '2027-02-31', menge: '1' });
		expect(r1.status).toBe(400);
		const r2 = await aktion(vorrat_seite, 'charge_sichern', { id: c.id, vorrat: v.id, datum: '', menge: 'viel' });
		expect(r2.status).toBe(400);
		const w = await zeile('Mais');
		const r3 = await aktion(vorrat_seite, 'charge_sichern', { id: c.id, vorrat: w.id, datum: '', menge: '1' });
		expect(r3.status).toBe(404);
		expect(await stand(v.id)).toEqual({ menge: 1, bis: null });
	});

	it('Löschen und Rückgängig bringen die Packung mit ihrer Id zurück', async () => {
		const v = await zeile();
		await ein(v.id, 2, mit('2026-12-31', { nurMonat: true, los: 'L42' }));
		await ein(v.id, 3, mit('2027-03-14'));
		const vorher = await chargen(v.id);
		const r = await aktion(vorrat_seite, 'charge_loeschen', { id: vorher[0].id, vorrat: v.id });
		expect(typeof r.buchung).toBe('string');
		expect((await chargen(v.id)).map((c) => c.menge)).toEqual([3]);
		expect(await stand(v.id)).toEqual({ menge: 3, bis: '2027-03-14' });
		await aktion(vorrat_seite, 'charge_zurueck', { buchung: r.buchung });
		const nachher = await chargen(v.id);
		expect(nachher.map(({ eingeraeumtAm: _, ...c }) => c)).toEqual(vorher.map(({ eingeraeumtAm: _, ...c }) => c));
		expect(await stand(v.id)).toEqual({ menge: 5, bis: '2026-12-31' });
	});

	it('Sichern ohne Datumsfeld lässt das Datum stehen', async () => {
		const v = await zeile();
		await ein(v.id, 2, mit('2027-03-14'));
		await aktion(vorrat_seite, 'bearbeiten', { id: v.id, mindestmenge: '1', ort: 'hwr' });
		expect(await stand(v.id)).toEqual({ menge: 2, bis: '2027-03-14' });
	});
});

describe('Station und Kamera nach dem Scan', () => {
	it('Einräumen zeigt das Datum der Packung', async () => {
		const v = await zeile();
		const r = await ein(v.id, 1, mit('2027-03-14'));
		if (r.art !== 'gebucht') throw new Error(r.art);
		const a = await buchung_anzeigen(r.buchung);
		expect(a.haltbar).toEqual({ bis: '2027-03-14T00:00:00.000Z', art: 'mhd', nurMonat: false });
		expect(a.aelter).toBeNull();
	});

	it('Entnehmen der gescannten Packung meldet eine ältere, auch an einem anderen Ort', async () => {
		const v = await zeile();
		await ein(v.id, 2, mit('2027-03-14'));
		const [kueche] = await db
			.insert(vorrat)
			.values({ lebensmittelId: v.lebensmittelId, menge: 0, einheit: 'Dose', ort: 'kueche' })
			.returning();
		await ein(kueche.id, 1, mit('2026-12-31', { nurMonat: true }));
		const r = await buchen({ vorratId: v.id, menge: -1, quelle: 'station', charge: mit('2027-03-14') });
		if (r.art !== 'gebucht') throw new Error(r.art);
		const a = await buchung_anzeigen(r.buchung);
		expect(a.haltbar?.bis).toBe('2027-03-14T00:00:00.000Z');
		expect(a.aelter).toEqual({ bis: '2026-12-31T00:00:00.000Z', art: 'mhd', nurMonat: true, menge: 1 });
	});

	it('Entnehmen per EAN nimmt die älteste: keine ältere zu melden', async () => {
		const v = await zeile();
		await ein(v.id, 2, mit('2027-03-14'));
		await ein(v.id, 2, mit('2026-12-31', { datumArt: 'verbrauch' }));
		const r = await buchen({ vorratId: v.id, menge: -1, quelle: 'station' });
		if (r.art !== 'gebucht') throw new Error(r.art);
		const a = await buchung_anzeigen(r.buchung);
		expect(a.haltbar).toEqual({ bis: '2026-12-31T00:00:00.000Z', art: 'verbrauch', nurMonat: false });
		expect(a.aelter).toBeNull();
	});
});
