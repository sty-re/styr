/**
 * GET /api/v1/vorrat – Vorratsbestand mit Menge, Einheit, Mindestmenge,
 * Ort, frühestem Haltbarkeitsdatum und Nachschub-Kennzeichen.
 * Optional `?nachschub=1` liefert nur Posten mit `braucht_nachschub: true`.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { bestand_lesen } from '#lib/server/bestand';

export const GET: RequestHandler = async ({ locals, url }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	const n = url.searchParams.get('nachschub');
	const v = await bestand_lesen({ nur_nachschub: n === '1' || n === 'true' });
	if (locals.haFreigaben && !locals.haFreigaben.liste) {
		return json({ ...v, bestand: v.bestand.map((b) => ({ ...b, steht_auf_der_liste: null })) });
	}
	return json(v);
};
