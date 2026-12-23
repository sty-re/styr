/**
 * Mitkochen: Jedes Gerät im Kochmodus schickt hier seine Handlungen hin
 * und bekommt den gemeinsamen Stand zurück (lib/server/kochen.ts).
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { Fachfehler } from '#lib/server/fehler';
import { rezept_vorhanden } from '#lib/server/rezepte';
import { kochnachricht } from '#lib/server/verbrauch';
import { ist_uuid } from '#lib/uuid';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	if (!ist_uuid(params.id)) error(404, 'Dieses Rezept gibt es nicht.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	if (!n || typeof n !== 'object' || Array.isArray(n)) error(400, 'Unverständlich.');

	try {
		await rezept_vorhanden(params.id);
	} catch (f) {
		if (f instanceof Fachfehler) error(404, f.message);
		throw f;
	}

	const antwort = await kochnachricht(params.id, locals.benutzer, n as Record<string, unknown>);
	if (!antwort) error(400, 'Unverständlich.');
	return json(antwort, { headers: { 'cache-control': 'no-store' } });
};
