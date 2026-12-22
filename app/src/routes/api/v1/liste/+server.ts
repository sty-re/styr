/**
 * /api/v1/liste – Einkaufsliste lesen und Einträge hinzufügen.
 *
 * GET  – offene (in Ladenreihenfolge) und abgehakte Posten mit stabilen IDs.
 *        Optional `?laden=<schluessel>` filtert offene Posten für einen Laden.
 * POST – trägt über `posten_eintragen_mit_id()` ein und meldet `liste_geaendert()`.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { als_antwort } from '#lib/server/fehler';
import { liste_lesen, posten_eintragen_daten } from '#lib/server/liste';

export const GET: RequestHandler = async ({ locals, url }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	try {
		return json(await liste_lesen(url.searchParams.get('laden')));
	} catch (f) {
		return als_antwort(f);
	}
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const koerper = await json_objekt(request);
	if (!koerper.ok) return koerper.antwort;
	try {
		const r = await posten_eintragen_daten(koerper.daten, zugang.benutzerId);
		return json(r, { status: r.schon_drauf ? 200 : 201 });
	} catch (f) {
		return als_antwort(f);
	}
};
