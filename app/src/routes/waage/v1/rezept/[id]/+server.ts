/** Ein Rezept für „Entdecken“ an der Waage (lib/server/waage_rezepte.ts). Nur lesen. */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rezept_fuer_waage } from '#lib/server/waage_rezepte';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.waage) error(401, 'Nicht gekoppelt.');
	const r = await rezept_fuer_waage(params.id);
	if (!r) return json({ fehler: 'Dieses Rezept gibt es nicht.' }, { status: 404 });
	return json(r, { headers: { 'cache-control': 'no-store' } });
};
