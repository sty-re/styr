/** Die Schritte eines Rezepts mit allem, was in ihm steckt, so knapp, wie der Zeitplan im Editor sie braucht. */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ablauf_von } from '#lib/server/rezept_entfalten';
import { ist_uuid } from '#lib/uuid';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	const ablauf = ist_uuid(params.id) ? (await ablauf_von([params.id]))[params.id] : undefined;
	if (!ablauf) error(404, 'Dieses Rezept gibt es nicht.');
	return json(ablauf, { headers: { 'cache-control': 'no-store' } });
};
