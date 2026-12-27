/**
 * Wenn wirklich zwei zugleich einräumen: Bons, Station und Liste
 * (lib/server/bon_zeilen.ts › bon_sperren). PGlite kennt nur eine Verbindung,
 * dort sieht man das nicht. Läuft deshalb nur mit einem echten PostgreSQL,
 * dessen Datenbank „test“ im Namen trägt, denn sie wird geleert:
 *
 *   TEST_POSTGRES=postgres://postgres@127.0.0.1:5432/test npx vitest run tests/kassenbon_zugleich.test.ts
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { bonDeckung, bonZeile, kauf, vorrat, vorratBuchung } from '#lib/server/db/schema';

const URL_TEST = process.env.TEST_POSTGRES && /\/[^/?]*test[^/?]*(?:\?|$)/.test(process.env.TEST_POSTGRES) ? process.env.TEST_POSTGRES : null;

vi.mock('../src/lib/server/db/index.ts', async () => {
	const postgres = (await import('postgres')).default;
	const { drizzle } = await import('drizzle-orm/postgres-js');
	const schema = await import('../src/lib/server/db/schema');
	const client = postgres(process.env.TEST_POSTGRES ?? 'postgres://aus', { max: 10, onnotice: () => {} });
	return { db: drizzle(client, { schema }), schema, db_schliessen: () => client.end() };
});

describe.skipIf(!URL_TEST)('Zugleich', { timeout: 120_000 }, async () => {
	const { db, db_schliessen } = await import('#lib/server/db');
	const { bon_abgleichen, bon_einraeumen, bon_merken, bon_zuruecknehmen } = await import('#lib/server/kassenbon');
	const { einraeumen: liste_einraeumen } = await import('#lib/server/einraeumen');
	const { posten_eintragen_mit_id, posten_umschalten } = await import('#lib/server/liste');
	const { zuruecknehmen } = await import('#lib/server/vorrat');
	const { zeile_loeschen } = await import('#lib/server/bestand');
	const { leeren } = await import('./hilfe');
	const { auf_der_liste, bestand, bon, code, im_vorrat, scannen, z } = await import('./kassenbon_hilfe');

	beforeAll(async () => {
		const { migrate } = await import('drizzle-orm/postgres-js/migrator');
		await migrate(db as never, { migrationsFolder: './drizzle' });
	});
	afterAll(() => db_schliessen());
	beforeEach(leeren);

	const zwei = (beleg: string) => bon(['Milch', 'Sahne', 'Quark'].map((name, i) => z(i + 1, name.toUpperCase(), { name, anzahl: 2 })), { beleg });
	const drei = () => bestand({ Milch: [0, 'Packung'], Sahne: [0, 'Packung'], Quark: [0, 'Packung'] });
	const alles = (n: number) => ({ Milch: `${n} Packung`, Quark: `${n} Packung`, Sahne: `${n} Packung` });
	const zugleich = <T>(n: number, tun: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => tun(i)));
	/** Jede Zeile ist genau einmal da, und der Bestand ist, was im Journal steht. */
	const stimmig = async () => {
		const gilt = await db.select().from(vorratBuchung).where(isNull(vorratBuchung.zurueckgenommenAm));
		const deckung = (await db.select().from(bonDeckung)).filter((d) => gilt.some((b) => b.id === d.buchungId));
		for (const f of (await db.select().from(bonZeile)).filter((f) => f.menge > 0))
			expect(gilt.filter((b) => b.schluessel === `bon:${f.beleg}:${f.nr}`).reduce((s, b) => s + b.menge, 0) + deckung.filter((d) => d.beleg === f.beleg && d.nr === f.nr).reduce((s, d) => s + d.zaehlt, 0)).toBe(f.menge);
		for (const v of await db.select().from(vorrat)) expect(v.menge).toBe(gilt.filter((b) => b.vorratId === v.id).reduce((s, b) => s + b.menge, 0));
	};

	it('derselbe Bon, acht Tipps', async () => {
		await drei();
		for (const was of ['Milch', 'Sahne']) await posten_eintragen_mit_id(was, undefined);
		const r = await zugleich(8, () => bon_einraeumen(zwei('kvit:1')));
		expect(r.reduce((s, x) => s + x.gebucht, 0)).toBe(3);
		expect([await im_vorrat(), await auf_der_liste(), (await db.select().from(kauf)).length]).toEqual([alles(2), [], 3]);
		await stimmig();
	});

	it('fünf Bons und fünf Scans: Jeder Scan zählt einmal', async () => {
		const { Milch } = await drei();
		const gtin = await code(Milch, 1, 'Packung');
		await zugleich(10, (i): Promise<unknown> => (i % 2 ? bon_einraeumen(zwei(`kvit:${i}`)) : scannen(gtin)));
		expect(await im_vorrat()).toEqual(alles(10));
		await stimmig();
	});

	it('derselbe Bon, die Liste und die Station', async () => {
		const { Milch } = await drei();
		const gtin = await code(Milch, 2, 'Packung');
		for (const was of ['2 Packungen Milch', '2 Packungen Quark']) await posten_umschalten((await posten_eintragen_mit_id(was, undefined))!.id, null, true);
		await Promise.all([bon_einraeumen(zwei('kvit:1')), liste_einraeumen(undefined), bon_einraeumen(zwei('kvit:1'))]);
		expect([await im_vorrat(), await auf_der_liste()]).toEqual([alles(2), []]);
		await stimmig();
		// Der Scan danach ersetzt nur, was der Bon selbst gebucht hat.
		const vorher = (await im_vorrat()).Milch;
		const vom_bon = await db.$count(vorratBuchung, and(eq(vorratBuchung.schluessel, 'bon:kvit:1:1'), isNull(vorratBuchung.zurueckgenommenAm)));
		await scannen(gtin);
		expect((await im_vorrat()).Milch).toBe(vom_bon ? vorher : '4 Packung');
		await stimmig();
	});

	it('einräumen, berichtigen, scannen und zurücknehmen durcheinander', async () => {
		const { Milch } = await drei();
		const gtin = await code(Milch, 1, 'Packung');
		const erste = await scannen(gtin);
		const id = erste.art === 'gebucht' ? erste.buchung.id : '';
		await Promise.all([
			bon_einraeumen(zwei('kvit:1')),
			bon_zuruecknehmen('kvit:1'),
			bon_merken(zwei('kvit:1'), 1, { lebensmittel: 'Sahne', menge: '4 Packungen' }),
			zuruecknehmen(id),
			bon_einraeumen(zwei('kvit:2')),
			scannen(gtin),
			bon_merken(zwei('kvit:2'), 2, { lebensmittel: 'Butter', menge: '250 g', ort: 'kueche' }),
			bon_abgleichen(zwei('kvit:1'))
		]);
		await stimmig();
		for (const b of ['kvit:1', 'kvit:2']) await bon_zuruecknehmen(b);
		expect(await db.select().from(kauf)).toEqual([]);
		await stimmig();
	});

	it('jemand löscht die Vorratszeile, während jemand einen Scan zurücknimmt: Keiner wartet auf den anderen ohne Ende', async () => {
		const { Milch } = await drei();
		const gtin = await code(Milch, 1, 'Packung');
		await bon_einraeumen(zwei('kvit:1'));
		// Wann es sich überschneidet, hängt am Weg zur Datenbank. Einen Deadlock bricht PostgreSQL ab, und dann schlägt das hier fehl.
		for (const ms of [0, 1, 2, 4, 8, 15, 30, 60, 90, 120, 150, 200, 250, 300]) {
			const r = await scannen(gtin);
			const [v] = await db.select().from(vorrat).where(eq(vorrat.lebensmittelId, Milch));
			await Promise.all([zuruecknehmen(r.art === 'gebucht' ? r.buchung.id : ''), new Promise((weiter) => setTimeout(weiter, ms)).then(() => zeile_loeschen(v.id))]);
		}
		expect((await db.select().from(vorrat).where(eq(vorrat.lebensmittelId, Milch))).length).toBe(0);
	});
});
