/**
 * POST /api/v1/liste/[id]/umschalten – hakt einen Posten ab oder nimmt den
 * Haken zurück (schreibt/löscht die zugehörige `kauf`-Zeile über
 * `posten_umschalten()`).
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, listenposten_lesen, v1_zugang } from '#lib/server/api_v1';
import { posten_umschalten } from '#lib/server/liste';
import { ist_uuid } from '#lib/uuid';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Posten-ID.' }, { status: 400 });

	const koerper = await json_objekt(request, { optional: true });
	if (!koerper.ok) return koerper.antwort;

	let ziel: boolean | undefined;
	if ('erledigt' in koerper.daten) {
		if (typeof koerper.daten.erledigt !== 'boolean') {
			return json({ fehler: '„erledigt“ muss ein Wahrheitswert sein.' }, { status: 400 });
		}
		ziel = koerper.daten.erledigt;
	}

	const r = await posten_umschalten(params.id, zugang.benutzerId, ziel);
	if (!r) return json({ fehler: 'Diesen Posten gibt es nicht.' }, { status: 404 });

	const posten = await listenposten_lesen(params.id);
	return json({ posten });
};
