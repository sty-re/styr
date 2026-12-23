/**
 * Namen für die Bildschirmtastatur der Waage beim Aufnehmen
 * (lib/server/waage_aufnahme.ts): `?q=mil` → `{ namen, eigener }`.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { namen_fuer_waage } from '#lib/server/waage_aufnahme';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.waage) error(401, 'Nicht gekoppelt.');
	const q = url.searchParams.get('q') ?? '';
	if (q.length > 120) return json({ fehler: 'Das ist zu lang.' }, { status: 400 });
	return json(await namen_fuer_waage(q), { headers: { 'cache-control': 'no-store' } });
};
