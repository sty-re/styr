import { error, json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { pushAnmeldung } from '#lib/server/db/schema';

/**
 * Traegt ein Geraet wieder aus. Geloescht wird ueber den Endpunkt und
 * nur die eigene Zeile – sonst koennte man anderen die
 * Mitteilungen abstellen.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');

	const { endpunkt } = ((await request.json().catch(() => null)) ?? {}) as { endpunkt?: unknown };
	if (typeof endpunkt !== 'string' || !endpunkt) error(400, 'Kein Endpunkt angegeben.');

	// Die Bedingung nennt beides: Ein fremder Endpunkt faellt damit
	// durch, statt dass man anderen die Mitteilungen abstellen koennte.
	await db
		.delete(pushAnmeldung)
		.where(
			and(
				eq(pushAnmeldung.endpunkt, endpunkt),
				eq(pushAnmeldung.benutzerId, locals.benutzer.id)
			)
		);

	return json({ erfolg: true });
};
