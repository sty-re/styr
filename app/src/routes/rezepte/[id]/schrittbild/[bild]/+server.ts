import { error, json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { rezeptSchrittBild } from '#lib/server/db/schema';
import { bild_koepfe } from '#lib/server/bildtyp';
import { ist_uuid } from '#lib/uuid';

/**
 * Liefert ein Schrittfoto aus. Ein neues Foto bekommt eine neue Id,
 * unter einer Id ändert sich also nie etwas – der Browser darf es
 * behalten. Hängt wie alles an der Sitzung.
 */
export const GET: RequestHandler = async ({ params }) => {
	if (!ist_uuid(params.id) || !ist_uuid(params.bild)) error(404, 'Kein Bild.');
	const [bild] = await db
		.select({ daten: rezeptSchrittBild.daten, typ: rezeptSchrittBild.typ, groesse: rezeptSchrittBild.groesse })
		.from(rezeptSchrittBild)
		.where(and(eq(rezeptSchrittBild.id, params.bild), eq(rezeptSchrittBild.rezeptId, params.id)))
		.limit(1);
	if (!bild) error(404, 'Kein Bild.');
	return new Response(new Uint8Array(bild.daten), {
		headers: { ...bild_koepfe(bild.typ, bild.groesse), 'cache-control': 'private, max-age=31536000, immutable' }
	});
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!ist_uuid(params.id) || !ist_uuid(params.bild)) error(404, 'Kein Bild.');
	await db
		.delete(rezeptSchrittBild)
		.where(and(eq(rezeptSchrittBild.id, params.bild), eq(rezeptSchrittBild.rezeptId, params.id)));
	return json({ erfolg: true });
};
