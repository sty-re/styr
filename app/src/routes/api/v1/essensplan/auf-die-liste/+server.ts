/**
 * POST /api/v1/essensplan/auf-die-liste – setzt fehlende Zutaten für einen
 * Zeitraum (`von`/`bis`, Standard ab heute 7 Tage) oder ein einzelnes Rezept
 * (`rezept_id`) über `auf_die_liste()` auf die Einkaufsliste.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { als_antwort } from '#lib/server/fehler';
import { rezept_einkaufen, zeitraum_einkaufen } from '#lib/server/plan';
import { ist_uuid } from '#lib/uuid';

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const koerper = await json_objekt(request, { optional: true });
	if (!koerper.ok) return koerper.antwort;
	const d = koerper.daten;
	const tag = (w: unknown) => (typeof w === 'string' ? w.trim() || null : null);
	try {
		if (d.rezept_id !== undefined && d.rezept_id !== null) {
			if (typeof d.rezept_id !== 'string' || !ist_uuid(d.rezept_id.trim())) {
				return json({ fehler: 'Ungültige rezept_id.' }, { status: 400 });
			}
			return json({ eingetragen: await rezept_einkaufen(d.rezept_id.trim(), zugang.benutzerId) });
		}
		return json({ eingetragen: await zeitraum_einkaufen(tag(d.von), tag(d.bis), zugang.benutzerId) });
	} catch (f) {
		return als_antwort(f);
	}
};
