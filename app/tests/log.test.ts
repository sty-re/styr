/** Kein Geheimnis im Log (lib/server/log.ts). */
import { expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { handleError } from '../src/hooks.server';
import { fuers_log, grund } from '#lib/server/log';

it('eine gescheiterte Abfrage steht ohne ihre Werte da, aber mit Ursache und Stelle', async () => {
	const e = await db.execute(sql`select * from gibt_es_nicht where schluessel = ${'GEHEIM'}`).then(
		() => null,
		(x: Error) => x
	);
	expect(e!.message).toContain('GEHEIM');
	for (const text of [fuers_log(e), grund(e)]) {
		expect(text).not.toContain('GEHEIM');
		expect(text).toContain('gibt_es_nicht');
	}
	expect(fuers_log(e)).toMatch(/\n\s+at /);
});
it('ein Fehler nennt den Weg, nicht den Token aus der Adresse', () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const event = { request: new Request('http://styr.test/'), url: new URL('http://styr.test/einladung/GEHEIM'), route: { id: '/einladung/[token]' } };
	void handleError({ kind: 'unknown', error: new Error('Datenbank weg'), event } as never);
	expect(log.mock.calls.flat().join(' ')).toMatch(/GET \/einladung\/\[token\]: .*Datenbank weg/);
	expect(JSON.stringify(log.mock.calls)).not.toContain('GEHEIM');
	log.mockRestore();
});
it('anderes bleibt, wie es ist', () => {
	expect([grund(new Error('fetch failed')), grund('so nicht')]).toEqual(['fetch failed', 'so nicht']);
	expect(fuers_log(new Error('kaputt'))).toContain('kaputt');
});
