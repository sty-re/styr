/**
 * Drizzle spielt nur Migrationen ein, deren Zeitstempel (`when`) neuer ist
 * als der letzte in der Datenbank. Bringt ein Zweig eine ältere mit, lief
 * sie auf schon aktualisierten Instanzen still nie. Dann hilft
 * `npm run db:generate` auf dem aktuellen Stand statt eines Zusammenführens
 * von Hand.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { sitzungs_hash } from '#lib/server/auth';

const { entries } = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };

it('Zeitstempel und Nummern der Migrationen steigen', () => {
	entries.forEach((e, i) => {
		expect(e.idx, e.tag).toBe(i);
		if (i > 0) expect(e.when, `${e.tag} ist älter als ${entries[i - 1].tag}`).toBeGreaterThan(entries[i - 1].when);
	});
});

it('jede Migration steht im Verzeichnis und umgekehrt', () => {
	const dateien = readdirSync('drizzle').filter((d) => d.endsWith('.sql')).map((d) => d.slice(0, -4));
	expect(dateien.sort()).toEqual(entries.map((e) => e.tag).sort());
});

/** Migration 0030 rechnet die Sitzungs-IDs in Hashes um: Wer angemeldet ist, bleibt es. */
it('eine Sitzung von vorher gilt nach 0030 mit demselben Cookie', async () => {
	const pg = new PGlite();
	const einspielen = async (tag: string) => {
		for (const teil of readFileSync(`drizzle/${tag}.sql`, 'utf8').split('--> statement-breakpoint')) if (teil.trim()) await pg.exec(teil);
	};
	const stelle = entries.findIndex((e) => e.tag === '0030_nach_pruefung');
	for (const e of entries.slice(0, stelle)) await einspielen(e.tag);
	const id = crypto.randomUUID() + crypto.randomUUID().replaceAll('-', '');
	const { rows } = await pg.query<{ id: string }>(`insert into benutzer (benutzername, anzeigename) values ('anna', 'Anna') returning id`);
	await pg.query(`insert into sitzung (id, benutzer_id, laeuft_ab_am, refresh_token) values ($1, $2, now() + interval '90 days', 'rt')`, [id, rows[0].id]);
	await einspielen(entries[stelle].tag);
	expect((await pg.query(`select id, refresh_token from sitzung`)).rows).toEqual([{ id: sitzungs_hash(id), refresh_token: 'rt' }]);
});

/** Migration 0031 vermerkt am Schlüssel selbst, dass er zu Pleje gehört. */
it('der Schlüssel, den Pleje schon hat, gehört nach 0031 weiter zur Verbindung', async () => {
	const pg = new PGlite();
	const einspielen = async (tag: string) => {
		for (const teil of readFileSync(`drizzle/${tag}.sql`, 'utf8').split('--> statement-breakpoint')) if (teil.trim()) await pg.exec(teil);
	};
	const stelle = entries.findIndex((e) => e.tag === '0031_nach_gegenlesen');
	for (const e of entries.slice(0, stelle)) await einspielen(e.tag);
	await pg.query(`insert into api_schluessel (system, name, hash, anfang, bereich) values (true, 'Pleje', 'h1', 'styr_a', 'haushalt'), (true, 'Home Assistant', 'h2', 'styr_b', 'haushalt')`);
	await pg.query(`insert into verbindung (app, url, schluessel, gegenseitig, schluessel_id) select 'pleje', 'http://pleje', 'x', true, id from api_schluessel where hash = 'h1'`);
	// Alle zusammen in einer Transaktion, wie Drizzle es tut.
	await pg.exec('begin');
	await einspielen(entries[stelle].tag);
	await pg.exec('commit');
	expect((await pg.query(`select name, fuer from api_schluessel order by hash`)).rows).toEqual([{ name: 'Pleje', fuer: 'pleje' }, { name: 'Home Assistant', fuer: null }]);
});

/** Migration 0036 macht aus dem Titelbild ein Feld des Rezepts, seine Bytes ziehen zu den Schrittfotos. */
it('jedes Titelbild hängt nach 0036 mit denselben Bytes und derselben Id am Rezept', async () => {
	const pg = new PGlite();
	const einspielen = async (tag: string) => {
		for (const teil of readFileSync(`drizzle/${tag}.sql`, 'utf8').split('--> statement-breakpoint')) if (teil.trim()) await pg.exec(teil);
	};
	const stelle = entries.findIndex((e) => e.tag === '0036_rezept_titelbild');
	for (const e of entries.slice(0, stelle)) await einspielen(e.tag);
	const rezepte = (await pg.query<{ id: string }>(`insert into rezept (titel) values ('Lasagne'), ('Suppe'), ('Ohne Bild') returning id`)).rows.map((r) => r.id);
	const bilder: string[] = [];
	for (const [i, id] of rezepte.slice(0, 2).entries()) {
		const daten = new Uint8Array(300_000).fill(i + 1);
		const { rows } = await pg.query<{ id: string }>(`insert into rezept_bild (rezept_id, daten, typ, groesse, angelegt_am) values ($1, $2, $3, 300000, '2026-01-02T03:04:05Z') returning id`, [id, daten, i ? 'image/webp' : 'image/jpeg']);
		bilder.push(rows[0].id);
	}
	const { rows: [schrittfoto] } = await pg.query<{ id: string }>(`insert into rezept_schritt_bild (rezept_id, daten, groesse) values ($1, '\\x09', 1) returning id`, [rezepte[0]]);
	await pg.query(`insert into rezept_schritt (rezept_id, text, bild_id) values ($1, 'Schichten.', $2)`, [rezepte[0], schrittfoto.id]);
	for (const id of rezepte) await pg.query(`insert into rezept_fassung (rezept_id, nr, anlass, inhalt) values ($1, 1, 'bearbeitet', '{"titel":"Früher","schritte":[],"zutaten":[]}')`, [id]);

	await pg.exec('begin');
	await einspielen(entries[stelle].tag);
	await pg.exec('commit');

	const { rows } = await pg.query(`select r.titel, r.bild_id, b.typ, b.groesse, get_byte(b.daten, 299999) as letztes, octet_length(b.daten) as laenge, b.nr, f.inhalt ->> 'bildId' as in_fassung, f.inhalt ->> 'titel' as frueher
		from rezept r left join rezept_schritt_bild b on b.id = r.bild_id join rezept_fassung f on f.rezept_id = r.id order by r.titel`);
	const mit = (titel: string, i: number, typ: string) => ({ titel, bild_id: bilder[i], typ, groesse: 300_000, letztes: i + 1, laenge: 300_000, nr: null, in_fassung: bilder[i], frueher: 'Früher' });
	expect(rows).toEqual([
		mit('Lasagne', 0, 'image/jpeg'),
		{ titel: 'Ohne Bild', bild_id: null, typ: null, groesse: null, letztes: null, laenge: null, nr: null, in_fassung: null, frueher: 'Früher' },
		mit('Suppe', 1, 'image/webp')
	]);
	expect((await pg.query(`select bild_id from rezept_schritt`)).rows).toEqual([{ bild_id: schrittfoto.id }]);
	expect((await pg.query(`select to_regclass('rezept_bild') as weg`)).rows).toEqual([{ weg: null }]);
	// Ein gelöschtes Rezept nimmt seine Fotos mit, trotz des Verweises zurück.
	await pg.query(`delete from rezept where id = $1`, [rezepte[0]]);
	expect((await pg.query(`select count(*)::int as n from rezept_schritt_bild`)).rows).toEqual([{ n: 1 }]);
});
