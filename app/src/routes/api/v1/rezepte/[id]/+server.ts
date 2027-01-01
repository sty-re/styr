/** GET /api/v1/rezepte/[id] – vollständige Angaben zu einem Rezept. */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { als_antwort } from '#lib/server/fehler';
import { rezept_lesen } from '#lib/server/rezepte';
import { ist_uuid } from '#lib/uuid';

export const GET: RequestHandler = async ({ params, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Rezept-ID.' }, { status: 400 });
	try {
		return json({ rezept: await rezept_lesen(params.id, { mit_liste: !locals.haFreigaben || locals.haFreigaben.liste }) });
	} catch (f) {
		return als_antwort(f);
	}
};
