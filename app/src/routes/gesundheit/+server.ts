import type { RequestHandler } from './$types';
import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';

/** Schweigt die Datenbank, statt abzureißen, wartete der Wächter sonst ohne Grenze mit. */
const FRIST_MS = 3000;

/** Ziel fuer den Blackbox-Exporter. Siehe docs/betrieb.md. */
export const GET: RequestHandler = async () => {
	let uhr: ReturnType<typeof setTimeout> | undefined;
	const zu_lang = new Promise<never>((_, nein) => (uhr = setTimeout(() => nein(new Error('keine Antwort')), FRIST_MS)));
	try {
		await Promise.race([db.execute(sql`select 1`), zu_lang]);
		return new Response('ok\n', { headers: { 'content-type': 'text/plain' } });
	} catch {
		return new Response('datenbank nicht erreichbar\n', {
			status: 503,
			headers: { 'content-type': 'text/plain' }
		});
	} finally {
		clearTimeout(uhr);
	}
};
