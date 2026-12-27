/** GET /api/v1/info – Version, stabile Instanz-ID, Haushaltsname, aktive Dienste und was der benutzte Schlüssel darf. */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { instanz_info } from '#lib/server/haushalt';

export const GET: RequestHandler = async ({ locals }) => {
	const zugang = v1_zugang(locals, { klopfen: true });
	if (!zugang.ok) return zugang.antwort;
	return json({ ...(await instanz_info()), bereich: locals.apiBereich ?? null });
};
