/**
 * Beginnt eine Aufnahme (lib/server/aufnahme.ts): `POST` mit
 * `{ id, rezept? }`, ohne `rezept` ein neues Rezept, mit ihm das
 * Nachkochen. Zurück kommt die Id des Entwurfs. Dieselbe `id` noch einmal
 * beginnt nichts Neues.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aufnahme_beginnen, handlungs_id } from '#lib/server/aufnahme';
import { als_antwort } from '#lib/server/fehler';
import { ist_uuid } from '#lib/uuid';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	if (!handlungs_id(n?.id) || (n.rezept !== undefined && (typeof n.rezept !== 'string' || !ist_uuid(n.rezept)))) error(400, 'Unverständlich.');
	try {
		return json({ rezept: await aufnahme_beginnen({ id: n.id, rezept: n.rezept }, locals.benutzer.id) }, { status: 201 });
	} catch (f) {
		return als_antwort(f);
	}
};
