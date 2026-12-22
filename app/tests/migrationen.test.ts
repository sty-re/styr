/**
 * Drizzle spielt nur Migrationen ein, deren Zeitstempel (`when`) neuer ist
 * als der letzte in der Datenbank. Bringt ein Zweig eine ältere mit, lief
 * sie auf schon aktualisierten Instanzen still nie. Dann hilft
 * `npm run db:generate` auf dem aktuellen Stand statt eines Zusammenführens
 * von Hand.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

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
