/**
 * Aufnehmen am Telefon (lib/server/aufnahme_weg.ts): `GET` holt den Stand,
 * `POST` schickt eine Handlung und bekommt den Stand danach. Beides
 * antwortet mit `{ ende }`, sobald die Aufnahme vorbei ist.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aufnahme_holen, aufnahme_nachricht, type Aufnahmeantwort } from '#lib/server/aufnahme_weg';
import { rezept_weg } from '#lib/server/rezept_weg';
import { als_antwort } from '#lib/server/fehler';

const antwort = (a: Aufnahmeantwort | null, rezeptId: string) =>
	a ? json(a, { headers: { 'cache-control': 'no-store' } }) : rezept_weg(rezeptId);

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	return antwort(await aufnahme_holen(params.id), params.id);
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	try {
		return antwort(await aufnahme_nachricht(params.id, await request.json().catch(() => null), locals.benutzer.id), params.id);
	} catch (f) {
		return als_antwort(f);
	}
};
