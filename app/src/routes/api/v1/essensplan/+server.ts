/**
 * /api/v1/essensplan – Essensplan für einen Zeitraum lesen und Essen planen.
 *
 * GET  ?von=JJJJ-MM-TT&bis=JJJJ-MM-TT (Standard: heute bis +6 Tage, max. 90 Tage)
 * POST { datum, rezept_id?, freitext?, portionen? } – trägt ein Rezept oder Freitext ein.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { als_antwort } from '#lib/server/fehler';
import { essen_planen, plan_lesen } from '#lib/server/plan';
import { name_aufraeumen } from '#lib/eingabe';
import { tag_gueltig } from '#lib/termine';

export const GET: RequestHandler = async ({ locals, url }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	try {
		const p = await plan_lesen(url.searchParams.get('von'), url.searchParams.get('bis'));
		const f = locals.haFreigaben;
		if (!f) return json(p);
		return json({
			...p,
			fehlt_anzahl: f.liste ? p.fehlt_anzahl : p.bedarf.filter((b) => b.zustand === 'fehlt' || b.zustand === 'knapp').length,
			bedarf: p.bedarf.map((b) => ({
				...b,
				vorhanden: f.vorrat ? b.vorhanden : null,
				steht_auf_der_liste: f.liste ? b.steht_auf_der_liste : null,
				fehlt_noch: f.liste ? b.fehlt_noch : undefined
			}))
		});
	} catch (f) {
		return als_antwort(f);
	}
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const koerper = await json_objekt(request);
	if (!koerper.ok) return koerper.antwort;
	const d = koerper.daten;
	if (d.rezept_id !== undefined && d.rezept_id !== null && typeof d.rezept_id !== 'string') {
		return json({ fehler: 'Ungültige rezept_id.' }, { status: 400 });
	}
	const datum = typeof d.datum === 'string' ? d.datum.trim() : '';
	const rezept_id = (d.rezept_id as string | null | undefined)?.trim() || null;
	const freitext = typeof d.freitext === 'string' ? d.freitext : null;
	if (tag_gueltig(datum) && !rezept_id && !name_aufraeumen((freitext ?? '').trim())) {
		return json({ fehler: 'Bitte „rezept_id“ oder „freitext“ angeben.' }, { status: 400 });
	}
	try {
		const eintrag = await essen_planen({ datum, rezept_id, freitext, portionen: d.portionen }, zugang.benutzerId);
		return json({ eintrag }, { status: 201 });
	} catch (f) {
		return als_antwort(f);
	}
};
