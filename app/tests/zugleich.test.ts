/**
 * Zwei im selben Moment (2026-12-27): dieselbe Ware eintragen, dieselbe Packung
 * sichern, derselbe Schlüssel. PGlite kennt nur eine Verbindung, dort sieht man
 * das nicht. Läuft deshalb nur mit einem echten PostgreSQL, dessen Datenbank
 * „test“ im Namen trägt, denn sie wird geleert:
 *
 *   TEST_POSTGRES=postgres://postgres@127.0.0.1:5432/test npx vitest run tests/zugleich.test.ts
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { einkaufsposten, lebensmittel, produkt, produktBild, vorrat, vorratBuchung, vorratCharge } from '#lib/server/db/schema';

const URL_TEST = process.env.TEST_POSTGRES && /\/[^/?]*test[^/?]*(?:\?|$)/.test(process.env.TEST_POSTGRES) ? process.env.TEST_POSTGRES : null;

vi.mock('../src/lib/server/db/index.ts', async () => {
	const postgres = (await import('postgres')).default;
	const { drizzle } = await import('drizzle-orm/postgres-js');
	const schema = await import('../src/lib/server/db/schema');
	const client = postgres(process.env.TEST_POSTGRES ?? 'postgres://aus', { max: 10, onnotice: () => {} });
	return { db: drizzle(client, { schema }), schema, db_schliessen: () => client.end() };
});

describe.skipIf(!URL_TEST)('Zugleich', { timeout: 60_000 }, async () => {
	const { db, db_schliessen } = await import('#lib/server/db');
	const { bestand_buchen, mehrere_nachkaufen, packung_aendern, vorrat_eintragen, zeile_bearbeiten } = await import('#lib/server/bestand');
	const { hauscode_anlegen } = await import('#lib/server/codes');
	const { posten_eintragen } = await import('#lib/server/liste');
	const { produktbild_speichern } = await import('#lib/server/produktbild');
	const { buchen, nachkaufen } = await import('#lib/server/vorrat');
	const { verbrauch_abbuchen, verbrauch_oeffnen } = await import('#lib/server/verbrauch');
	const { lebensmittel_zusammenfuehren } = await import('#lib/server/zusammenfuehren');
	const { lebensmittel_sperren } = await import('#lib/server/sperre');
	const { leeren, rezept_aus_text } = await import('./hilfe');
	const { bestand, bon, scannen, z } = await import('./kassenbon_hilfe');
	const { bon_einraeumen, bon_merken } = await import('#lib/server/kassenbon');

	beforeAll(async () => {
		const { migrate } = await import('drizzle-orm/postgres-js/migrator');
		await migrate(db as never, { migrationsFolder: './drizzle' });
	});
	afterAll(() => db_schliessen());
	beforeEach(leeren);

	const zugleich = <T>(n: number, tun: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => tun(i)));
	const da = async () => (await db.select().from(vorrat)).map((v) => `${v.menge} ${v.einheit}`).sort();

	it('acht tragen dieselbe neue Ware ein: eine Zeile, richtig gezählt', async () => {
		await zugleich(8, () => vorrat_eintragen({ eingabe: '2 Eier', ort: 'kueche' }, undefined));
		expect(await da()).toEqual(['16 Stück']);
		await zugleich(8, () => bestand_buchen({ name: 'Mehl', einheit: 'g', menge: 100, ort: 'kueche' }, undefined));
		expect(await da()).toEqual(['16 Stück', '800 g']);
	});

	it('dieselbe Packung zweimal zugleich gesichert steht einmal da', async () => {
		await vorrat_eintragen({ eingabe: '1000 g Mehl', ort: 'kueche' }, undefined);
		const [c] = await db.select().from(vorratCharge);
		for (const menge of [900, 700, 500]) {
			await zugleich(4, () => packung_aendern(c.vorratId, c.id, { menge }, undefined));
			expect(await da()).toEqual([`${menge} g`]);
		}
	});

	it('zwei Zeilen zugleich an denselben Ort: am Ende eine, und nichts fehlt', async () => {
		for (const [menge, ort] of [[1, 'hwr'], [2, 'kueche'], [4, 'tiefkuehler']] as const) await vorrat_eintragen({ eingabe: `${menge} Dosen Mais`, ort }, undefined);
		const zeilen = await db.select().from(vorrat);
		await Promise.allSettled(zeilen.map((z) => zeile_bearbeiten(z.id, { ort: 'sonstiges' }, undefined)));
		expect((await db.select().from(vorrat)).reduce((s, z) => s + z.menge, 0)).toBe(7);
		expect(await da()).toHaveLength(1);
	});

	it('„Auf die Liste“ und Siri: einmal', async () => {
		await vorrat_eintragen({ eingabe: '1 l Milch', ort: 'kueche' }, undefined);
		await vorrat_eintragen({ eingabe: '6 Eier', ort: 'kueche' }, undefined);
		const zeilen = await db.select().from(vorrat);
		await zugleich<unknown>(8, (i) => (i % 2 ? nachkaufen(zeilen[0].id, undefined) : mehrere_nachkaufen(i % 4 ? zeilen.map((z) => z.id) : zeilen.map((z) => z.id).reverse(), undefined)));
		await zugleich(8, () => posten_eintragen('Milch', undefined, { doppelt: false }));
		expect(await db.select().from(einkaufsposten)).toHaveLength(2);
	});

	it('derselbe Schlüssel bucht einmal, und jeder bekommt dieselbe Antwort', async () => {
		await vorrat_eintragen({ eingabe: '6 Eier', ort: 'kueche' }, undefined);
		const [z] = await db.select().from(vorrat);
		const r = await zugleich(8, () => buchen({ vorratId: z.id, menge: -1, quelle: 'hand', schluessel: 'einer' }));
		expect(r.map((x) => (x.art === 'gebucht' ? x.doppelt : x.art)).sort()).toEqual([false, true, true, true, true, true, true, true]);
		expect(await da()).toEqual(['5 Stück']);
		expect((await db.select().from(vorratBuchung)).filter((b) => b.schluessel === 'einer')).toHaveLength(1);
	});

	it('gescannt und im selben Moment von Hand eingetragen: eine Zeile', async () => {
		for (let i = 0; i < 12; i++) {
			await leeren();
			const ids = await bestand({ Milch: null });
			await db.insert(produkt).values({ code: '04001234567893', lebensmittelId: ids.Milch, menge: 1, einheit: 'Packung', ort: 'kueche' });
			await Promise.all([scannen('04001234567893'), vorrat_eintragen({ eingabe: '1 Packung Milch', ort: 'kueche' }, undefined)]);
			expect(await da()).toEqual(['2 Packung']);
		}
	});

	it('der Kassenbon wartet, solange jemand dieselbe Ware von Hand einträgt: eine Zeile', async () => {
		// Schon einmal bestätigt, gerade steht aber keine Milch im Vorrat: Der Bon legt die Zeile an.
		const [milch] = await db.insert(lebensmittel).values({ name: 'Milch', standardEinheit: 'l' }).returning();
		const b = bon([z(1, 'MILCH', { packung: { menge: 1, einheit: 'l' } })]);
		await bon_merken(b, 1, { lebensmittel: 'Milch', menge: '1 l', ort: 'kueche' });
		let einraeumen: Promise<unknown> | undefined;
		await db.transaction(async (tx) => {
			await lebensmittel_sperren(tx, [milch.id]);
			await tx.insert(vorrat).values({ lebensmittelId: milch.id, ort: 'kueche', menge: 1, einheit: 'l' });
			einraeumen = bon_einraeumen(b);
			await new Promise((r) => setTimeout(r, 300));
		});
		await einraeumen;
		expect(await da()).toEqual(['2 l']);
	});

	it('eine Bonzeile berichtigen, während jemand dieselbe Ware einträgt: Keiner verklemmt sich', async () => {
		await bestand({ Milch: [3, 'Packung'], Sahne: [2, 'Becher'] });
		const b = bon([z(1, 'JA MILCH', { name: 'Milch' }), z(2, 'SAHNE', { name: 'Sahne' })]);
		for (const [nr, lebensmittel, menge] of [[1, 'Milch', '1 Packung'], [2, 'Sahne', '1 Becher']] as const) await bon_merken(b, nr, { lebensmittel, menge, ort: 'kueche' });
		await bon_einraeumen(b);
		let berichtigen: Promise<unknown> | undefined;
		// Jemand hat die Milch gerade in der Hand: Er hält die Ware fest und nimmt als Nächstes ihre Zeile.
		await db.transaction(async (tx) => {
			const [zeile] = await tx.select().from(vorrat).where(eq(vorrat.einheit, 'Packung'));
			await lebensmittel_sperren(tx, [zeile.lebensmittelId]);
			berichtigen = bon_merken(b, 1, { lebensmittel: 'Sahne', menge: '1 Becher', ort: 'kueche' });
			await new Promise((r) => setTimeout(r, 300));
			await tx.update(vorrat).set({ menge: zeile.menge + 1 }).where(eq(vorrat.id, zeile.id));
		});
		await berichtigen;
		expect(await da()).toEqual(['4 Becher', '4 Packung']);
	});

	it('ein Rezept anlegen, während jemand eine Zutat daraus mit einer anderen zusammenlegt', async () => {
		for (let i = 0; i < 8; i++) {
			await leeren();
			const ids = await bestand({ Milch: [1, 'l'], 'H-Milch': [1, 'l'] });
			const [r] = await Promise.all([
				rezept_aus_text({ titel: 'Pudding', zutaten: ['1 l H-Milch', '2 Eier'], anleitung: 'H-Milch kochen.' }),
				lebensmittel_zusammenfuehren(ids['H-Milch'], ids.Milch, null)
			]);
			expect(r).toBeTypeOf('string');
		}
	});

	it('eintragen, während es jemand mit einem anderen zusammenlegt: Nichts geht verloren, nichts scheitert', async () => {
		for (let i = 0; i < 12; i++) {
			await leeren();
			const ids = await bestand({ Milch: [1, 'l'], 'H-Milch': [1, 'l'] });
			await Promise.all([
				lebensmittel_zusammenfuehren(ids['H-Milch'], ids.Milch, null),
				vorrat_eintragen({ eingabe: '1 l H-Milch', ort: 'kueche' }, undefined),
				bestand_buchen({ name: 'H-Milch', einheit: 'l', menge: 1, ort: 'kueche' }, undefined),
				posten_eintragen('H-Milch', undefined),
				posten_eintragen('H-Milch', undefined, { doppelt: false })
			]);
			expect((await db.select().from(vorrat)).reduce((s, z) => s + z.menge, 0)).toBe(4);
			expect((await db.select().from(einkaufsposten)).length).toBeGreaterThan(0);
		}
	});

	it('eine Zeile an einen anderen Ort legen, während daraus abgebucht wird: Keiner verklemmt sich, der Bestand stimmt', async () => {
		for (let i = 0; i < 12; i++) {
			await leeren();
			await vorrat_eintragen({ eingabe: '500 g Mehl', ort: 'kueche' }, undefined);
			await vorrat_eintragen({ eingabe: '500 g Mehl', ort: 'hwr' }, undefined);
			const r = await rezept_aus_text({ titel: 'Brot', zutaten: ['800 g Mehl'], anleitung: 'Mehl backen.' });
			const o = await verbrauch_oeffnen(r, null, true);
			if (o.art !== 'offen') throw new Error(o.art);
			const [p] = o.verbrauch.posten;
			const zeile = (await db.select().from(vorrat)).find((x) => x.ort === (i % 2 ? 'hwr' : 'kueche'))!;
			const [gebucht] = await Promise.all([
				verbrauch_abbuchen(r, o.verbrauch.id, null, [{ lebensmittelId: p.lebensmittelId, einheit: p.einheit, menge: 800 }], []),
				zeile_bearbeiten(zeile.id, { ort: i % 2 ? 'kueche' : 'hwr' }, undefined)
			]);
			expect(gebucht).toMatchObject({ art: 'gebucht' });
			expect((await db.select().from(vorrat)).reduce((s, x) => s + x.menge, 0)).toBe(200);
		}
	});

	it('Hauscodes und Produktfotos: jeder bekommt seine Nummer, das letzte Foto bleibt', async () => {
		await vorrat_eintragen({ eingabe: '2 Brot', ort: 'kueche' }, undefined);
		const [l] = await db.select().from(lebensmittel);
		const codes = await zugleich(12, () => hauscode_anlegen({ lebensmittelId: l.id, menge: 1, einheit: 'Stück' }));
		expect(new Set(codes.map((c) => c.code)).size).toBe(12);
		const [p] = await db.select().from(produkt);
		await zugleich(6, (i) => produktbild_speichern(p.id, new Uint8Array([i]), 'image/jpeg', i === 3 ? 'eigen' : 'off'));
		const bilder = await db.select().from(produktBild);
		expect(bilder.map((b) => b.quelle)).toEqual(['eigen']);
	});
});
