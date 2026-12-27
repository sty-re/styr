/**
 * GET /api/v1/verbund – womit Styr verbunden ist.
 * POST /api/v1/verbund – Pleje meldet sich und gibt Styr einen Schlüssel
 * (lib/server/verbund.ts), oder Kvit sagt, dass es da ist (lib/server/kvit.ts).
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { als_antwort } from '#lib/server/fehler';
import { instanz_info } from '#lib/server/haushalt';
import { kvit_annehmen, kvit_lesen } from '#lib/server/kvit';
import { annehmen, pleje_stand } from '#lib/server/verbund';

export const GET: RequestHandler = async ({ locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	const p = await pleje_stand();
	const k = await kvit_lesen();
	return json({
		pleje: p.stand === 'aus' ? { stand: 'aus', url: null, gegenseitig: false } : { stand: p.stand, url: p.url, gegenseitig: p.gegenseitig },
		kvit: { stand: k ? 'verbunden' : 'aus', url: k?.url ?? null }
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	const k = await json_objekt(request);
	if (!k.ok) return k.antwort;
	const d = k.daten;
	if (d.app !== 'pleje' && d.app !== 'kvit') return json({ fehler: 'Styr verbindet sich nur mit „pleje“ und „kvit“.' }, { status: 400 });
	if (typeof d.url !== 'string' || (d.app === 'pleje' && typeof d.schluessel !== 'string')) return json({ fehler: '„url“ und „schluessel“ sind nötig.' }, { status: 400 });
	try {
		if (d.app === 'kvit') {
			await kvit_annehmen({ url: d.url, instanz_id: typeof d.instanz_id === 'string' ? d.instanz_id.slice(0, 100) : null }, locals.apiSchluessel ?? null);
			return json(await instanz_info());
		}
		return json(
			await annehmen(
				{ url: d.url, schluessel: d.schluessel as string, link: typeof d.link === 'string' ? d.link : null, brauche_schluessel: d.brauche_schluessel === true, ersetzen: d.ersetzen === true },
				locals.apiSchluessel ?? null
			)
		);
	} catch (f) {
		return als_antwort(f);
	}
};
