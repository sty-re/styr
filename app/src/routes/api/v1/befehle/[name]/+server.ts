/**
 * POST /api/v1/befehle/{name} – führt einen Befehl aus. Der Körper ist die
 * Eingabe nach dem Schema aus dem Verzeichnis, leer heißt ohne Angaben.
 * Mit `?anzeige=1` steht daneben, was die CLI Menschen zeigt
 * (befehle/anzeige.ts).
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt } from '#lib/server/api_v1';
import { anzeigen, ausfuehren, zugriff_lesen } from '#lib/server/befehle';
import { als_antwort } from '#lib/server/fehler';

export const POST: RequestHandler = async ({ params, request, locals, url }) => {
	try {
		const z = zugriff_lesen(locals, url, request.signal);
		const koerper = await json_objekt(request, { optional: true });
		if (!koerper.ok) return koerper.antwort;
		const ergebnis = await ausfuehren(params.name, koerper.daten, z);
		return json(
			{
				befehl: params.name,
				ergebnis,
				...(url.searchParams.has('anzeige') ? { anzeige: anzeigen(params.name, ergebnis, koerper.daten, z) } : {})
			},
			{ headers: { 'cache-control': 'no-store' } }
		);
	} catch (f) {
		return als_antwort(f);
	}
};
