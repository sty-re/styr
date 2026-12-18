/**
 * Migration 0020: Aus `authentik_sub` wird `oidc_sub`. Eine laufende
 * Datenbank mit Personen und Sitzungen muss danach genauso weiterlaufen:
 * gleiche Werte, gleiche Sitzungen, Fremdschlüssel heil.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const ORDNER = './drizzle';
const dateien = readdirSync(ORDNER)
	.filter((d) => /^\d{4}_.*\.sql$/.test(d))
	.sort();

async function einspielen(pg: PGlite, datei: string) {
	const text = readFileSync(`${ORDNER}/${datei}`, 'utf8');
	for (const teil of text.split('--> statement-breakpoint')) {
		if (teil.trim()) await pg.exec(teil);
	}
}

describe('Migration 0020 (oidc_sub)', () => {
	it('behält Personen, Sitzungen und Fremdschlüssel', async () => {
		const pg = new PGlite();
		const bis_0019 = dateien.filter((d) => d < '0020');
		expect(bis_0019).toHaveLength(20);
		for (const d of bis_0019) await einspielen(pg, d);

		const {
			rows: [person]
		} = await pg.query<{ id: string }>(
			`insert into benutzer (authentik_sub, benutzername, anzeigename) values ('sub-anna', 'anna', 'Anna') returning id`
		);
		await pg.query(`insert into sitzung (id, benutzer_id, laeuft_ab_am, refresh_token) values ('s1', $1, now() + interval '90 days', 'rt')`, [
			person.id
		]);
		await pg.query(`insert into lebensmittel (name) values ('Milch')`);
		await pg.query(
			`insert into einkaufsposten (lebensmittel_id, hinzugefuegt_von) select id, $1 from lebensmittel`,
			[person.id]
		);

		await einspielen(pg, dateien.find((d) => d.startsWith('0020'))!);

		const { rows } = await pg.query<{ oidc_sub: string; passwort_hash: string | null }>(
			`select oidc_sub, passwort_hash from benutzer where id = $1`,
			[person.id]
		);
		expect(rows).toEqual([{ oidc_sub: 'sub-anna', passwort_hash: null }]);
		const sitzungen = await pg.query(`select id, refresh_token from sitzung where benutzer_id = $1`, [person.id]);
		expect(sitzungen.rows).toEqual([{ id: 's1', refresh_token: 'rt' }]);

		// Der Unique-Index heißt neu und greift weiter.
		const idx = await pg.query<{ indexname: string }>(
			`select indexname from pg_indexes where tablename = 'benutzer' order by indexname`
		);
		expect(idx.rows.map((r) => r.indexname)).toContain('benutzer_oidc_sub_idx');
		await expect(
			pg.query(`insert into benutzer (oidc_sub, benutzername, anzeigename) values ('sub-anna', 'x', 'X')`)
		).rejects.toThrow();
		// Lokale Konten brauchen kein sub mehr.
		await pg.query(`insert into benutzer (benutzername, anzeigename, passwort_hash) values ('ben', 'Ben', 'h')`);

		// Fremdschlüssel: Löschen der Person nimmt die Sitzung mit, der Posten bleibt ohne Urheber.
		await pg.query(`delete from benutzer where id = $1`, [person.id]);
		expect((await pg.query(`select * from sitzung`)).rows).toHaveLength(0);
		expect((await pg.query(`select hinzugefuegt_von from einkaufsposten`)).rows).toEqual([{ hinzugefuegt_von: null }]);
		await pg.close();
	});
});
