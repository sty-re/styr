/**
 * GET /api/v1/verbund – womit Styr verbunden ist.
 * POST /api/v1/verbund – Pleje meldet sich und gibt Styr einen Schlüssel
 * (lib/server/verbund.ts), oder Kvit sagt, dass es da ist (lib/server/kvit.ts).
 * Mit dem Schlüssel vom Anklopfen bekommt Kvit dabei seinen eigenen.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { als_antwort } from '#lib/server/fehler';
import { instanz_info } from '#lib/server/haushalt';
import { mit_klopfschluessel } from '#lib/server/klopfen';
import { kvit_annehmen, kvit_eintauschen, kvit_lesen } from '#lib/server/kvit';
import { annehmen, pleje_stand } from '#lib/server/verbund';

export const GET: RequestHandler = async ({ locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	const p = await pleje_stand();
	const k = await kvit_lesen();
	return json({
		pleje: p.stand === 'aus' ? { stand: 'aus', url: null, gegenseitig: false } : { stand: p.stand, url: p.url, gegenseitig: p.gegenseitig, instanz_id: p.stand === 'verbunden' ? p.instanz_id : null },
		kvit: { stand: k ? 'verbunden' : 'aus', url: k?.url ?? null }
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals, { verbund: true });
	if (!zugang.ok) return zugang.antwort;
	const k = await json_objekt(request);
	if (!k.ok) return k.antwort;
	const d = k.daten;
	if (d.app !== 'pleje' && d.app !== 'kvit') return json({ fehler: 'Styr verbindet sich nur mit „pleje“ und „kvit“.' }, { status: 400 });
	if (typeof d.url !== 'string' || (d.app === 'pleje' && typeof d.schluessel !== 'string')) return json({ fehler: '„url“ und „schluessel“ sind nötig.' }, { status: 400 });
	const mit = locals.apiSchluessel ?? null;
	if (mit?.fuer && mit.fuer !== d.app) return json({ fehler: 'Dieser Schlüssel gehört einer anderen App.' }, { status: 403 });
	const klopft = locals.apiBereich === 'klopfen' && mit;
	const link = typeof d.link === 'string' ? d.link : null;
	try {
		if (d.app === 'kvit') {
			const instanz_id = typeof d.instanz_id === 'string' ? d.instanz_id.slice(0, 100) : null;
			if (!klopft) {
				await kvit_annehmen({ url: d.url, link, instanz_id }, mit);
				return json(await instanz_info());
			}
			const id = crypto.randomUUID();
			const schluessel = await mit_klopfschluessel('kvit', klopft.id, id, (url) => kvit_eintauschen({ url, link, instanz_id }, klopft, id));
			return json({ ...(await instanz_info()), gegenseitig: true, schluessel });
		}
		const angebot = {
			url: d.url,
			schluessel: (d.schluessel as string).trim(),
			link,
			brauche_schluessel: d.brauche_schluessel === true,
			ersetzen: d.ersetzen === true,
			// Hier hat jemand auf „Verbinden“ getippt und drüben jemand auf „Erlauben“. Mehr als das gibt dieser Schlüssel nicht her.
			...(klopft ? { brauche_schluessel: true, ersetzen: false } : {})
		};
		return json(await (klopft ? mit_klopfschluessel('pleje', klopft.id, angebot.schluessel, (dort) => annehmen({ ...angebot, url: dort }, mit)) : annehmen(angebot, mit)));
	} catch (f) {
		return als_antwort(f);
	}
};
