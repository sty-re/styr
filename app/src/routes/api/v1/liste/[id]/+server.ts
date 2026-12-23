/**
 * /api/v1/liste/[id] – Einkaufsposten ändern (Name, Menge, Einheit, Notiz,
 * Abhaken) oder löschen.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { als_antwort } from '#lib/server/fehler';
import { posten_aendern, posten_loeschen } from '#lib/server/liste';
import { ist_uuid } from '#lib/uuid';

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Posten-ID.' }, { status: 400 });

	const koerper = await json_objekt(request);
	if (!koerper.ok) return koerper.antwort;
	try {
		return json(await posten_aendern(params.id, koerper.daten, zugang.benutzerId));
	} catch (f) {
		return als_antwort(f);
	}
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Posten-ID.' }, { status: 400 });

	if ((await posten_loeschen(params.id)).length === 0) {
		return json({ fehler: 'Diesen Posten gibt es nicht.' }, { status: 404 });
	}
	return json({ geloescht: true, id: params.id });
};
