/** Eine Kopie zum Abwandeln (`variante_anlegen()`). Zurück kommt ihre Id. Mit `{ id }` vergibt sie der Editor, ein zweites Mal schadet dann nicht. */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DokumentFehler } from '#lib/rezept_dokument';
import { rezept_weg } from '#lib/server/rezept_weg';
import { variante_anlegen } from '#lib/server/rezept_dokument';
import { ist_uuid } from '#lib/uuid';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	const eigene = typeof n?.id === 'string' ? n.id.toLowerCase() : undefined;
	if (eigene !== undefined && !ist_uuid(eigene)) error(400, 'Unverständlich.');
	try {
		const id = await variante_anlegen(params.id, locals.benutzer.id, undefined, eigene);
		if (!id) return rezept_weg(params.id);
		return json({ id }, { status: 201 });
	} catch (f) {
		if (f instanceof DokumentFehler) return json({ fehler: f.message }, { status: 400 });
		throw f;
	}
};
