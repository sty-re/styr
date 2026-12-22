/** Kein Geheimnis im Log (lib/server/log.ts). */
import { expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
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
it('anderes bleibt, wie es ist', () => {
	expect([grund(new Error('fetch failed')), grund('so nicht')]).toEqual(['fetch failed', 'so nicht']);
	expect(fuers_log(new Error('kaputt'))).toContain('kaputt');
});
