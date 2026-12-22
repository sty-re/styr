/**
 * GET /api/v1/verbund – womit Styr verbunden ist.
 * POST /api/v1/verbund – Pleje meldet sich und gibt Styr einen Schlüssel
 * (lib/server/verbund.ts).
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { VerbundFehler, annehmen, pleje_stand } from '#lib/server/verbund';

export const GET: RequestHandler = async ({ locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	const p = await pleje_stand();
	return json({ pleje: p.stand === 'aus' ? { stand: 'aus', url: null, gegenseitig: false } : { stand: p.stand, url: p.url, gegenseitig: p.gegenseitig } });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	const k = await json_objekt(request);
	if (!k.ok) return k.antwort;
	const d = k.daten;
	if (d.app !== 'pleje') return json({ fehler: 'Styr verbindet sich nur mit „pleje“.' }, { status: 400 });
	if (typeof d.url !== 'string' || typeof d.schluessel !== 'string') return json({ fehler: '„url“ und „schluessel“ sind nötig.' }, { status: 400 });
	try {
		return json(
			await annehmen(
				{ url: d.url, schluessel: d.schluessel, link: typeof d.link === 'string' ? d.link : null, brauche_schluessel: d.brauche_schluessel === true, ersetzen: d.ersetzen === true },
				{ system: locals.apiSystem?.id, schluessel: locals.apiSchluesselId }
			)
		);
	} catch (f) {
		if (f instanceof VerbundFehler) return json({ fehler: f.message }, { status: f.status });
		throw f;
	}
};
