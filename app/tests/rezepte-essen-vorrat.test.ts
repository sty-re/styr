/**
 * Rezepte, Essensplan und Vorrat – die Fälle aus der Prüfung vom
 * 2026-12-05 (styr-intern #16, #19, #21–#24).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db';
import { essensplan, rezept, rezeptSchrittBild, rezeptZutat, vorrat } from '#lib/server/db/schema';
import { kochschritte } from '#lib/kochschritte';
import { rezept_aus_html } from '#lib/rezept_lesen';
import { tag_gueltig } from '#lib/termine';
import { bild_koepfe, bildtyp } from '#lib/server/bildtyp';
import { ist_uuid } from '#lib/uuid';
import { zaehler } from '#lib/server/zaehler';
import { neue_zutat } from '#lib/rezept_dokument';
import { aktion, leeren, rezept_aus_text } from './hilfe';
import { actions as vorrat_aktionen } from '../src/routes/vorrat/+page.server';
import { rezept_loeschen } from '#lib/server/rezept_dokument';
import { actions as rezept_aktionen } from '../src/routes/rezepte/[id]/+page.server';
import { actions as essen_aktionen, load as essen_laden } from '../src/routes/essen/+page.server';
import { PUT as dokument_senden } from '../src/routes/rezepte/[id]/dokument/+server';
import { GET as bild_holen } from '../src/routes/rezepte/[id]/bild/+server';
import { POST as bild_senden } from '../src/routes/rezepte/[id]/schrittbild/+server';

beforeEach(leeren);

const ben = { id: '00000000-0000-4000-8000-000000000001', name: 'Ben' };

/** Ruft einen Endpunkt auf; `error()` von SvelteKit wird zum Status. */
async function status_von(aufruf: () => Response | Promise<Response>): Promise<number> {
	try {
		return (await aufruf()).status;
	} catch (e) {
		return (e as { status?: number }).status ?? 0;
	}
}

describe('Zahl mit Punkt am Anfang eines Schritts (styr-intern #16)', () => {
	it('bleibt in der Anzeige stehen', () => {
		expect(kochschritte('1.5 l Milch erwärmen.')[0].text).toBe('1.5 l Milch erwärmen.');
		expect(kochschritte('1. Milch erwärmen.\n\n2. Rühren.').map((s) => s.text)).toEqual([
			'Milch erwärmen.',
			'Rühren.'
		]);
		expect(kochschritte('1.Milch erwärmen.')[0].text).toBe('Milch erwärmen.');
	});

	it('bleibt beim Import stehen', () => {
		const ld = {
			'@context': 'https://schema.org',
			'@type': 'Recipe',
			name: 'Milchreis',
			recipeIngredient: ['1 l Milch'],
			recipeInstructions: ['1.5 l Milch erwärmen.', 'Reis einrühren.']
		};
		const html = `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head></html>`;
		const r = rezept_aus_html(html, 'https://koch.example/milchreis')!;
		expect(r.anleitung).toBe('1. 1.5 l Milch erwärmen.\n\n2. Reis einrühren.');
		expect(kochschritte(r.anleitung)[0].text).toBe('1.5 l Milch erwärmen.');
	});
});

describe('Aufmerksamkeit zählt jede Sache einmal (styr-intern #19)', () => {
	it('auch wenn sie knapp ist und bald abläuft', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 l Milch', ort: 'kuehlschrank' });
		const morgen = new Date();
		morgen.setDate(morgen.getDate() + 1);
		await db.update(vorrat).set({ mindestmenge: 2, haltbarBis: morgen });
		expect((await zaehler()).vorrat).toBe(1);
	});
});

describe('Vorrat bearbeiten prüft, was ankommt (styr-intern #21)', () => {
	async function milch() {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 l Milch', ort: 'kuehlschrank' });
		const [v] = await db.select().from(vorrat);
		return v;
	}

	it.each(['2 l', 'abc', '1,5,5', '-2'])('Mindestmenge „%s“ wird abgelehnt', async (wert) => {
		const v = await milch();
		const antwort = await aktion(vorrat_aktionen, 'bearbeiten', { id: v.id, mindestmenge: wert, ort: v.ort ?? '' });
		expect(antwort).toMatchObject({ status: 400, data: { fehler: 'Bitte eine Zahl eintragen.' } });
		const [nachher] = await db.select().from(vorrat);
		expect(nachher.mindestmenge).toBe(v.mindestmenge);
	});

	it('nimmt „1,5“ als Zahl', async () => {
		const v = await milch();
		await aktion(vorrat_aktionen, 'bearbeiten', { id: v.id, mindestmenge: '1,5', ort: 'kueche' });
		const [nachher] = await db.select().from(vorrat);
		expect(nachher.mindestmenge).toBe(1.5);
	});

	it.each(['kein-datum', '2026-02-31', '9999-99-99'])('Haltbar bis „%s“ wird abgelehnt', async (wert) => {
		const v = await milch();
		const antwort = await aktion(vorrat_aktionen, 'bearbeiten', { id: v.id, haltbar_bis: wert, ort: 'kuehlschrank' });
		expect(antwort).toMatchObject({ status: 400, data: { fehler: 'Das ist kein gültiges Datum.' } });
	});

	it('kennt nur die eigenen Orte', async () => {
		const v = await milch();
		expect(await aktion(vorrat_aktionen, 'bearbeiten', { id: v.id, ort: 'mond' })).toMatchObject({ status: 400, data: { fehler: 'Diesen Lagerort gibt es nicht mehr.' } });
		const [nachher] = await db.select().from(vorrat);
		expect(nachher.ort).toBe(v.ort);
	});
});

describe('Gelöschtes Rezept (styr-intern #22)', () => {
	it('nimmt keine Zutat und keine Änderung mehr an, statt mit 500 abzubrechen', async () => {
		const id = await rezept_aus_text({ titel: 'Dal' });
		await rezept_loeschen(id);
		const dokument = { titel: 'Dal', portionen: 2, zutaten: [neue_zutat({ name: 'Zwiebel', menge: 1 })] };
		const request = new Request('http://styr.test/', {
			method: 'PUT',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ version: 1, dokument })
		});
		expect(await status_von(() => dokument_senden({ params: { id }, request, url: new URL('http://styr.test/'), locals: { benutzer: ben } } as any))).toBe(410);
		const einkaufen = await aktion(rezept_aktionen, 'einkaufen', {}, { id });
		expect(einkaufen).toMatchObject({ status: 404, data: { fehler: 'Dieses Rezept gibt es nicht mehr.' } });
		expect(await db.select().from(rezeptZutat)).toHaveLength(0);
	});
});

describe('Rezeptbild (styr-intern #23)', () => {
	it('nimmt nur Pixelformate an', () => {
		expect(bildtyp('image/jpeg')).toBe('image/jpeg');
		expect(bildtyp('image/PNG; charset=binary')).toBe('image/png');
		expect(bildtyp('image/svg+xml')).toBeNull();
		expect(bildtyp('image/x-irgendwas')).toBeNull();
		expect(bildtyp(null)).toBeNull();
	});

	it('liefert mit nosniff aus, Altes als Download', () => {
		expect(bild_koepfe('image/jpeg', 3)).toMatchObject({ 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff' });
		expect(bild_koepfe('image/svg+xml', 3)).toMatchObject({
			'content-type': 'application/octet-stream',
			'content-disposition': 'attachment'
		});
	});

	it('lehnt SVG beim Hochladen ab', async () => {
		const [r] = await db.insert(rezept).values({ titel: 'Dal' }).returning();
		const request = new Request('http://styr.test/', {
			method: 'POST',
			headers: { 'content-type': 'image/svg+xml' },
			body: '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'
		});
		expect(await status_von(() => bild_senden({ params: { id: r.id }, request, url: new URL('http://styr.test/'), locals: { benutzer: ben } } as any))).toBe(415);
		expect(await db.select().from(rezeptSchrittBild)).toHaveLength(0);
	});

	it('gibt 404 oder 410 statt 500 für eine kaputte oder unbekannte Id', async () => {
		const request = () =>
			new Request('http://styr.test/', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: new Uint8Array([1, 2, 3]) });
		expect(await status_von(() => bild_holen({ params: { id: 'abc' }, request: request() } as any))).toBe(404);
		expect(await status_von(() => bild_senden({ params: { id: 'abc' }, request: request(), url: new URL('http://styr.test/'), locals: { benutzer: ben } } as any))).toBe(404);
		expect(
			await status_von(() =>
				bild_senden({ params: { id: crypto.randomUUID() }, request: request(), url: new URL('http://styr.test/'), locals: { benutzer: ben } } as any)
			)
		).toBe(410);
		expect(ist_uuid('------------------------------------')).toBe(false);
	});
});

describe('Woche aus der Adresse (styr-intern #24)', () => {
	it('kennt nur Tage, die es gibt', () => {
		expect(tag_gueltig('2026-12-07')).toBe(true);
		expect(tag_gueltig('2028-02-29')).toBe(true);
		for (const t of ['9999-99-99', '2026-13-45', '2026-02-29', '2026-02-31', 'abc', '']) expect(tag_gueltig(t), t).toBe(false);
	});

	it.each(['9999-99-99', '2026-13-45', 'abc'])('„%s“ zeigt die Tage ab heute', async (woche) => {
		const daten = (await essen_laden({ url: new URL(`http://styr.test/essen?woche=${woche}`) } as any)) as { tage: string[] };
		const heute = new Date();
		const heute_text = `${heute.getFullYear()}-${String(heute.getMonth() + 1).padStart(2, '0')}-${String(heute.getDate()).padStart(2, '0')}`;
		expect(daten.tage[0]).toBe(heute_text);
	});

	it('plant keinen Tag, den es nicht gibt', async () => {
		const antwort = await aktion(essen_aktionen, 'planen', { datum: '2026-02-30', freitext: 'Reste' });
		expect(antwort).toMatchObject({ status: 400 });
		expect(await db.select().from(essensplan)).toHaveLength(0);
	});
});
