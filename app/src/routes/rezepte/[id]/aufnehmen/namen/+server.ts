/** Namen für die Zutat, die gerade getippt wird: `?q=mil&g=500`. Ohne `q` rät Styr nach der Menge. */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aufnahme_lesen, vorschlaege } from '#lib/server/aufnahme';
import { wissen } from '#lib/server/aufnahme_wissen';
import { namen_suchen } from '#lib/namensvorschlag';

export const GET: RequestHandler = async ({ params, url, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	const a = await aufnahme_lesen(params.id);
	if (!a) error(404, 'Diese Aufnahme gibt es nicht mehr.');
	const q = (url.searchParams.get('q') ?? '').slice(0, 120).trim();
	const g = Number(url.searchParams.get('g'));
	const namen = q ? namen_suchen((await wissen()).kandidaten, q) : await vorschlaege(a, g > 0 ? g : null);
	return json({ namen }, { headers: { 'cache-control': 'no-store' } });
};
