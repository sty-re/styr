/**
 * GET /api/v1/anklopfen – wohnt hier Styr, und machte es auf, wenn es von `?von` klopft? Mehr erfährt niemand.
 * POST /api/v1/anklopfen – Pleje oder Kvit von nebenan möchte sich verbinden.
 * DELETE /api/v1/anklopfen – daraus wird nichts: Es klopft nicht mehr, oder dort macht niemand auf.
 *
 * Als einziger Weg unter `/api/v1/` ohne Schlüssel (hooks.server.ts, lib/server/klopfen.ts).
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ist_zahl } from '#lib/nachbar';
import { json_objekt } from '#lib/server/api_v1';
import { Fachfehler, als_antwort } from '#lib/server/fehler';
import { abgesagt, es_klopft, ist_nachbar, ist_partner } from '#lib/server/klopfen';
import { adresse_glatt } from '#lib/verbund';

const text = (w: unknown, laenge = 300) => (typeof w === 'string' ? w.trim().slice(0, laenge) : '');

async function lesen(request: Request) {
	const k = await json_objekt(request);
	if (!k.ok) throw new Fachfehler('Bitte ein JSON-Objekt senden.');
	const { app } = k.daten;
	const schluessel = text(k.daten.schluessel);
	if (!ist_partner(app) || !schluessel) throw new Fachfehler('Gebraucht werden „app“ (pleje oder kvit) und „schluessel“.');
	return { d: k.daten, app, schluessel };
}

export const GET: RequestHandler = async ({ url }) => json({ app: 'styr', nachbar: ist_nachbar(adresse_glatt(text(url.searchParams.get('von')))) });

export const POST: RequestHandler = async ({ request }) => {
	try {
		const { d, app, schluessel } = await lesen(request);
		const url = adresse_glatt(text(d.url));
		if (!url || !ist_zahl(d.zahl)) throw new Fachfehler('Gebraucht werden „url“ und eine zweistellige „zahl“.');
		const { bis } = await es_klopft({ app, url, schluessel, zahl: d.zahl, wer: text(d.wer, 80) || null });
		return json({ app: 'styr', bis: new Date(bis).toISOString() });
	} catch (f) {
		return als_antwort(f);
	}
};

export const DELETE: RequestHandler = async ({ request }) => {
	try {
		const { d, app, schluessel } = await lesen(request);
		return json({ app: 'styr', erledigt: await abgesagt(app, schluessel, d.gescheitert === true) });
	} catch (f) {
		return als_antwort(f);
	}
};
