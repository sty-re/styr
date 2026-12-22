/**
 * POST /api/v1/vorrat/buchen – Einräumen oder Entnehmen über `buchen()`
 * (schreibt das Journal `vorrat_buchung` und meldet `vorrat_geaendert()`).
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { bestand_buchen } from '#lib/server/bestand';
import { als_antwort } from '#lib/server/fehler';

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const koerper = await json_objekt(request);
	if (!koerper.ok) return koerper.antwort;
	try {
		return json(await bestand_buchen(koerper.daten, zugang.benutzerId));
	} catch (f) {
		return als_antwort(f);
	}
};
