/**
 * POST /api/v1/vorrat/rueckgaengig – nimmt eine bestimmte Buchung (`buchung_id`)
 * oder ohne Angabe die letzte offene Buchung innerhalb von 10 Minuten zurück
 * (über `zuruecknehmen()` in lib/server/vorrat.ts).
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { buchung_zuruecknehmen } from '#lib/server/bestand';
import { als_antwort } from '#lib/server/fehler';
import { ist_uuid } from '#lib/uuid';

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const koerper = await json_objekt(request, { optional: true });
	if (!koerper.ok) return koerper.antwort;
	const id = koerper.daten.buchung_id ?? null;
	if (id !== null && (typeof id !== 'string' || !ist_uuid(id))) {
		return json({ fehler: 'Ungültige buchung_id.' }, { status: 400 });
	}
	try {
		const f = locals.haFreigaben;
		return json(await buchung_zuruecknehmen(id, { liste_aendern: !f || (f.liste && f.liste_aendern) }));
	} catch (f) {
		return als_antwort(f);
	}
};
