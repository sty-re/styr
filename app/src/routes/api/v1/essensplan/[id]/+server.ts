/**
 * /api/v1/essensplan/[id] – geplantes Essen ändern (verschieben, Rezept oder
 * Freitext wechseln, für wie viele) oder entfernen.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { als_antwort } from '#lib/server/fehler';
import { essen_aendern, essen_entfernen } from '#lib/server/plan';
import { ist_uuid } from '#lib/uuid';

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Eintrags-ID.' }, { status: 400 });

	const koerper = await json_objekt(request);
	if (!koerper.ok) return koerper.antwort;
	try {
		return json({ eintrag: await essen_aendern(params.id, koerper.daten) });
	} catch (f) {
		return als_antwort(f);
	}
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Eintrags-ID.' }, { status: 400 });

	if (!(await essen_entfernen(params.id))) return json({ fehler: 'Diesen Eintrag gibt es nicht.' }, { status: 404 });
	return json({ geloescht: true, id: params.id });
};
