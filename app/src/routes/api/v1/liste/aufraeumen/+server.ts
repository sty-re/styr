/** POST /api/v1/liste/aufraeumen – entfernt alle abgehakten Posten. */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { liste_aufraeumen } from '#lib/server/liste';

export const POST: RequestHandler = async ({ locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	return json({ geloescht: (await liste_aufraeumen()).length });
};
