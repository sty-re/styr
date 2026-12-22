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
	const stelle = entries.findIndex((e) => e.tag.endsWith('nach_pruefung'));
	for (const e of entries.slice(0, stelle)) await einspielen(e.tag);
	const id = crypto.randomUUID() + crypto.randomUUID().replaceAll('-', '');
	const { rows } = await pg.query<{ id: string }>(`insert into benutzer (benutzername, anzeigename) values ('anna', 'Anna') returning id`);
	await pg.query(`insert into sitzung (id, benutzer_id, laeuft_ab_am, refresh_token) values ($1, $2, now() + interval '90 days', 'rt')`, [id, rows[0].id]);
	await einspielen(entries[stelle].tag);
	expect((await pg.query(`select id, refresh_token from sitzung`)).rows).toEqual([{ id: sitzungs_hash(id), refresh_token: 'rt' }]);
});
