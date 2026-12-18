/**
 * Produktfotos (2026-12-06): von Open Food Facts beim Nachschlagen, eigene
 * über /produktbild/[id], Nachziehen für ältere Produkte, und wo sie
 * angezeigt werden.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, lebensmittel, produkt, produktBild, scanEingang } from '#lib/server/db/schema';
import {
	antwort_lesen,
	drossel_leeren,
	nachschlagen,
	off_setzen,
	produkt_nachschlagen,
	produktbilder_nachziehen
} from '#lib/server/open_food_facts';
import { bildadresse_pruefen, fotos_von, produktbild_holen, produktbild_speichern } from '#lib/server/produktbild';
import { eingang_lesen, produkt_anzeigen, scan_verarbeiten } from '#lib/server/station';
import { station_darf } from '#lib/server/station_geraet';
import { AbrufFehler } from '#lib/server/abruf';
import { DELETE, GET, POST } from '../src/routes/produktbild/[id]/+server';
import { leeren } from './hilfe';

beforeEach(leeren);
beforeEach(() => off_setzen(true));
afterEach(drossel_leeren);

const GTIN = '09520123456788';
const DE = 'https://images.openfoodfacts.org/images/products/952/012/345/6788/front_de.12.400.jpg';
const EN = 'https://images.openfoodfacts.org/images/products/952/012/345/6788/front_en.3.400.jpg';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

const json = (j: unknown) => async () => ({
	daten: new TextEncoder().encode(JSON.stringify(j)),
	url: new URL('https://world.openfoodfacts.org/')
});
const gefunden = (extra: Record<string, unknown> = {}) =>
	json({ status: 'success', product: { product_name_de: 'Tomaten gehackt', ...extra } });

/** Bildabruf-Attrappe: merkt sich die Adressen. */
function bilder(typ = 'image/jpeg', daten = JPEG) {
	const geholt: string[] = [];
	const abruf = async (u: URL) => {
		geholt.push(u.href);
		return { daten, typ };
	};
	return { geholt, abruf };
}

async function neues_produkt(extra: Partial<typeof produkt.$inferInsert> = {}) {
	const [p] = await db.insert(produkt).values({ code: GTIN, ...extra }).returning();
	return p;
}

async function person() {
	const [b] = await db.insert(benutzer).values({ oidcSub: 't:ben', benutzername: 'ben', anzeigename: 'Ben' }).returning();
	return b;
}

describe('Adresse des Fotos', () => {
	it('nimmt die deutsche Vorderseite, sonst das Hauptfoto', () => {
		const mit_de = antwort_lesen({
			product: { product_name: 'X', image_front_url: EN, selected_images: { front: { display: { de: DE, en: EN } } } }
		});
		expect(mit_de).toMatchObject({ status: 'gefunden', bild: DE });
		const ohne_de = antwort_lesen({
			product: { product_name: 'X', image_front_url: EN, selected_images: { front: { display: { fi: EN } } } }
		});
		expect(ohne_de).toMatchObject({ bild: EN });
		expect(antwort_lesen({ product: { product_name: 'X' } })).toMatchObject({ bild: null });
	});

	it('nur HTTPS von den Bildservern der Open-…-Facts-Familie', () => {
		expect(bildadresse_pruefen(DE)).toBe(DE);
		expect(bildadresse_pruefen('https://images.openproductsfacts.org/a.jpg')).not.toBeNull();
		expect(bildadresse_pruefen('http://images.openfoodfacts.org/a.jpg')).toBeNull();
		expect(bildadresse_pruefen('https://images.openfoodfacts.org.boese.de/a.jpg')).toBeNull();
		expect(bildadresse_pruefen('https://10.0.0.1/a.jpg')).toBeNull();
		expect(bildadresse_pruefen('kein url')).toBeNull();
		expect(bildadresse_pruefen(42)).toBeNull();
	});
});

describe('Foto von Open Food Facts', () => {
	it('kommt beim Nachschlagen mit und steht dann am Produkt', async () => {
		const p = await neues_produkt();
		const b = bilder();
		const neu = await produkt_nachschlagen(p, gefunden({ image_front_url: DE }), b.abruf);
		expect(b.geholt).toEqual([DE]);
		const [z] = await db.select().from(produktBild);
		expect(z).toMatchObject({ produktId: p.id, quelle: 'off', typ: 'image/jpeg', groesse: JPEG.byteLength });
		expect([...z.daten]).toEqual([...JPEG]);
		const [q] = await db.select().from(produkt).where(eq(produkt.id, p.id));
		expect(q.bildNachschlag).toBe('gefunden');
		expect((await produkt_anzeigen(neu)).foto).toEqual({ id: z.id, quelle: 'off' });
	});

	it('ohne Foto: keins; kaputt oder kein Bild: fehler', async () => {
		const p = await neues_produkt();
		await produkt_nachschlagen(p, gefunden(), bilder().abruf);
		expect((await db.select().from(produkt))[0].bildNachschlag).toBe('keins');

		expect(await produktbild_holen(p.id, DE, 'test', bilder('image/svg+xml').abruf)).toBe('fehler');
		expect(await produktbild_holen(p.id, DE, 'test', bilder('image/jpeg', new Uint8Array()).abruf)).toBe('fehler');
		expect(
			await produktbild_holen(p.id, DE, 'test', async () => {
				throw new AbrufFehler('Zeit');
			})
		).toBe('fehler');
		expect(await db.select().from(produktBild)).toHaveLength(0);
	});

	it('überschreibt nie ein eigenes Foto', async () => {
		const p = await neues_produkt();
		const eigen = await produktbild_speichern(p.id, new Uint8Array([9, 9]), 'image/jpeg', 'eigen');
		expect(await produktbild_holen(p.id, DE, 'test', bilder().abruf)).toBe('gefunden');
		const [z] = await db.select().from(produktBild);
		expect(z.id).toBe(eigen.id);
		expect(z.quelle).toBe('eigen');
	});

	it('zieht fehlende Fotos nach, aber nur bei gefundenen Produkten ohne Foto', async () => {
		const ohne = await neues_produkt({ nachschlag: 'gefunden' });
		const fehler = await neues_produkt({ code: '09520123457990', nachschlag: 'gefunden', bildNachschlag: 'fehler' });
		const mit = await neues_produkt({ code: '04008400401621', nachschlag: 'gefunden' });
		await produktbild_speichern(mit.id, JPEG, 'image/jpeg', 'eigen');
		await neues_produkt({ code: '04000000000003', nachschlag: 'unbekannt' });
		await neues_produkt({ code: '04000000000010', nachschlag: 'gefunden', bildNachschlag: 'keins' });

		const gefragt: string[] = [];
		const api = async (u: URL) => {
			gefragt.push(u.pathname);
			return gefunden({ image_front_url: DE })();
		};
		const b = bilder();
		expect(await produktbilder_nachziehen(api, b.abruf, 1)).toBe(2);
		expect(gefragt).toHaveLength(2);
		const fotos = await fotos_von([ohne.id, fehler.id, mit.id]);
		expect(fotos.get(ohne.id)?.quelle).toBe('off');
		expect(fotos.get(fehler.id)?.quelle).toBe('off');
		expect(fotos.get(mit.id)?.quelle).toBe('eigen');
		// Zweiter Lauf: nichts mehr zu tun.
		expect(await produktbilder_nachziehen(api, b.abruf, 1)).toBe(0);
	});
});

describe('Anzeige', () => {
	it('Buchung, Eingang und Zuordnen tragen das Foto', async () => {
		const [t] = await db.insert(lebensmittel).values({ name: 'Tomaten', standardEinheit: 'Dose' }).returning();
		const p = await neues_produkt({ lebensmittelId: t.id, einheit: 'Dose' });
		const f = await produktbild_speichern(p.id, JPEG, 'image/jpeg', 'off');
		const r = await scan_verarbeiten({ gtin: GTIN, schluessel: 'f-1', richtung: 'ein' });
		expect(r.art === 'gebucht' && r.buchung.foto).toEqual({ id: f.id, quelle: 'off' });

		const u = await neues_produkt({ code: '09520123457990' });
		await db.insert(scanEingang).values({ produktId: u.id, richtung: 'ein', anzahl: 1 });
		const g = await produktbild_speichern(u.id, JPEG, 'image/jpeg', 'eigen');
		const [e] = await eingang_lesen();
		expect(e.foto).toEqual({ id: g.id, quelle: 'eigen' });
	});

	it('die Station darf Fotos laden, mehr nicht', () => {
		expect(station_darf('/produktbild/0b9c6c38-1f1e-4d39-8c43-1f1c8c3a0d11')).toBe(true);
		expect(station_darf('/produktbild/x/y')).toBe(false);
		expect(station_darf('/produktbild')).toBe(false);
	});
});

describe('/produktbild/[id]', () => {
	const anfrage = (methode: string, body?: BodyInit, typ = 'image/jpeg', kopf: Record<string, string> = {}) =>
		new Request('https://styr.test/produktbild/x', { method: methode, body, headers: { 'content-type': typ, ...kopf } });

	it('liefert aus, mit Cache je Fassung', async () => {
		const p = await neues_produkt();
		const leer = GET({ params: { id: p.id }, url: new URL('https://styr.test/'), request: anfrage('GET') } as any);
		await expect(leer).rejects.toMatchObject({ status: 404 });

		const f = await produktbild_speichern(p.id, JPEG, 'image/jpeg', 'off');
		const a = await GET({ params: { id: p.id }, url: new URL(`https://styr.test/?v=${f.id}`), request: anfrage('GET') } as any);
		expect(a.status).toBe(200);
		expect(a.headers.get('content-type')).toBe('image/jpeg');
		expect(a.headers.get('x-content-type-options')).toBe('nosniff');
		expect(a.headers.get('cache-control')).toContain('immutable');
		expect(new Uint8Array(await a.arrayBuffer())).toEqual(JPEG);

		const alt = await GET({ params: { id: p.id }, url: new URL('https://styr.test/?v=alt'), request: anfrage('GET') } as any);
		expect(alt.headers.get('cache-control')).toContain('must-revalidate');
		const gleich = await GET({
			params: { id: p.id },
			url: new URL('https://styr.test/'),
			request: anfrage('GET', undefined, '', { 'if-none-match': `"${f.id}"` })
		} as any);
		expect(gleich.status).toBe(304);
	});

	it('eigenes Foto nur mit Person, nur Pixelformate; Entfernen fragt nicht neu', async () => {
		const p = await neues_produkt();
		const b = await person();
		await expect(POST({ params: { id: p.id }, request: anfrage('POST', JPEG), locals: {} } as any)).rejects.toMatchObject({ status: 401 });
		await expect(
			POST({ params: { id: p.id }, request: anfrage('POST', '<svg/>', 'image/svg+xml'), locals: { benutzer: b } } as any)
		).rejects.toMatchObject({ status: 415 });
		await expect(
			POST({ params: { id: '0b9c6c38-1f1e-4d39-8c43-1f1c8c3a0d11' }, request: anfrage('POST', JPEG), locals: { benutzer: b } } as any)
		).rejects.toMatchObject({ status: 404 });

		await produktbild_speichern(p.id, new Uint8Array([1]), 'image/jpeg', 'off');
		const r = await POST({ params: { id: p.id }, request: anfrage('POST', JPEG), locals: { benutzer: b } } as any);
		const { foto } = await r.json();
		expect(foto.quelle).toBe('eigen');
		const zeilen = await db.select().from(produktBild);
		expect(zeilen).toHaveLength(1);
		expect(zeilen[0].id).toBe(foto.id);

		await DELETE({ params: { id: p.id }, locals: { benutzer: b } } as any);
		expect(await db.select().from(produktBild)).toHaveLength(0);
		expect((await db.select().from(produkt))[0].bildNachschlag).toBe('keins');
	});

	it('mit dem Produkt geht das Foto', async () => {
		const p = await neues_produkt();
		await produktbild_speichern(p.id, JPEG, 'image/jpeg', 'off');
		await db.delete(produkt).where(eq(produkt.id, p.id));
		expect(await db.select().from(produktBild)).toHaveLength(0);
	});
});

describe('ohne OPEN_FOOD_FACTS=an', () => {
	it('fragt Open Food Facts nie an', async () => {
		off_setzen(false);
		const netz = vi.spyOn(globalThis, 'fetch');
		try {
			const p = await neues_produkt();
			const b = bilder();
			const zurueck = await produkt_nachschlagen(p, undefined, b.abruf);
			expect(zurueck.nachschlag).toBe(p.nachschlag);
			expect(await nachschlagen(GTIN)).toEqual({ status: 'fehler' });
			expect(await produktbilder_nachziehen(undefined, b.abruf, 0)).toBe(0);
			expect(netz).not.toHaveBeenCalled();
			expect(b.geholt).toEqual([]);
			const [gespeichert] = await db.select().from(produkt).where(eq(produkt.id, p.id));
			expect(gespeichert.nachschlag).toBeNull();
		} finally {
			netz.mockRestore();
		}
	});
});
