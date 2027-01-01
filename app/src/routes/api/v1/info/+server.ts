/** GET /api/v1/info – Version, stabile Instanz-ID, Haushaltsname, aktive Dienste und was der benutzte Schlüssel darf, bei dem vom Anklopfen auch, bei wem es klopft. */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { instanz_info } from '#lib/server/haushalt';
import { klopft_bei } from '#lib/server/klopfen';

export const GET: RequestHandler = async ({ locals }) => {
	const zugang = v1_zugang(locals, { verbund: true });
	if (!zugang.ok) return zugang.antwort;
	const klopft = locals.apiBereich === 'klopfen' ? { klopft_bei: klopft_bei(locals.apiSchluessel!.id) } : {};
	return json({ ...(await instanz_info()), bereich: locals.apiBereich ?? null, ...klopft, ...(locals.haFreigaben ? { freigaben: locals.haFreigaben } : {}) });
};
