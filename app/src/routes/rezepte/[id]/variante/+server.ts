/** Eine Kopie zum Abwandeln (`variante_anlegen()`). Zurück kommt ihre Id. */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rezept_weg } from '#lib/server/rezept_weg';
import { variante_anlegen } from '#lib/server/rezept_dokument';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const id = await variante_anlegen(params.id, locals.benutzer.id);
	if (!id) return rezept_weg(params.id);
	return json({ id }, { status: 201 });
};
