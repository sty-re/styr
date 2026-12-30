/**
 * Zahlen nach VictoriaMetrics (lib/server/metriken.ts, 2026-12-04).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, vorrat } from '#lib/server/db/schema';
import { als_text, metrik_ziel, sammeln, tag_schluessel } from '#lib/server/metriken';
import { leeren } from './hilfe';

beforeEach(leeren);

const TAG = 86_400_000;
const wert = (reihen: Awaited<ReturnType<typeof sammeln>>, name: string) =>
	reihen.find((r) => r.name === name)?.wert;

describe('Metriken', () => {
	it('zählt Liste und Vorrat nach dem Berliner Kalendertag', async () => {
		// 0:30 Uhr in Berlin ist in UTC noch gestern. "Heute" muss trotzdem
		// der 5. sein (TZ=Europe/Berlin in vitest.config.ts wie im Container).
		const jetzt = new Date(2026, 11, 5, 0, 30);
		expect(tag_schluessel(jetzt).toISOString()).toBe('2026-12-05T00:00:00.000Z');
		const heute = tag_schluessel(jetzt);

		const [milch, mehl] = await db
			.insert(lebensmittel)
			.values([
				{ name: 'Milch', kategorie: 'molkerei' },
				{ name: 'Mehl', kategorie: 'backen' }
			])
			.returning();
		await db.insert(einkaufsposten).values([
			{ lebensmittelId: milch.id },
			{ lebensmittelId: mehl.id, erledigt: true },
			{ freitext: 'Blumen' }
		]);
		await db.insert(vorrat).values([
			{ lebensmittelId: milch.id, menge: 0, einheit: 'l' },
			{ lebensmittelId: mehl.id, menge: 200, einheit: 'g', mindestmenge: 500, haltbarBis: new Date(heute.getTime() - TAG) },
			{ lebensmittelId: mehl.id, menge: 1000, einheit: 'g', mindestmenge: 500, haltbarBis: new Date(heute.getTime() + TAG) }
		]);
		const r = await sammeln(jetzt);
		expect(wert(r, 'styr_liste_offen')).toBe(2);
		expect(wert(r, 'styr_liste_im_wagen')).toBe(1);
		expect(wert(r, 'styr_liste_freitext')).toBe(1);
		expect(wert(r, 'styr_vorrat_posten')).toBe(3);
		expect(wert(r, 'styr_vorrat_leer')).toBe(1);
		expect(wert(r, 'styr_vorrat_knapp')).toBe(1);
		expect(wert(r, 'styr_vorrat_abgelaufen')).toBe(1);
		expect(wert(r, 'styr_vorrat_bald_ablaufend')).toBe(1);
		expect(wert(r, 'styr_lebensmittel')).toBe(2);
		expect(wert(r, 'styr_metriken_zeitstempel')).toBe(Math.floor(jetzt.getTime() / 1000));
	});

	it('schreibt gültiges Prometheus-Textformat', () => {
		const text = als_text([
			{ name: 'styr_a', hilfe: 'A', wert: 2 },
			{ name: 'styr_b', hilfe: 'B', labels: { ort: 'Keller "unten"' }, wert: Number.NaN }
		]);
		expect(text).toBe(
			'# HELP styr_a A\n# TYPE styr_a gauge\nstyr_a 2\n' +
				'# HELP styr_b B\n# TYPE styr_b gauge\nstyr_b{ort="Keller \\"unten\\""} 0\n'
		);
	});
});

it('METRIK_URL mit Zugangsdaten: Sie gehen als Kopfzeile mit und stehen in keiner Adresse', () => {
	expect(metrik_ziel('http://schreiber:ge%20heim@vm:8428/api/v1/import/prometheus')).toEqual({ url: 'http://vm:8428/api/v1/import/prometheus', kopf: { authorization: `Basic ${Buffer.from('schreiber:ge heim').toString('base64')}` } });
	expect(metrik_ziel('http://vm:8428/x')).toEqual({ url: 'http://vm:8428/x', kopf: {} });
});
