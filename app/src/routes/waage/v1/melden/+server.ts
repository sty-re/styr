/**
 * Meldungen der Waage: Gewicht, Blättern, Abhaken, Angebot, Zustand
 * (lib/server/waage.ts). Eine je Aufruf, Antwort `{ nr }` oder `{ fehler }`.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { meldung } from '#lib/server/waage';

export const POST: RequestHandler = async ({ request, locals }) => {
	const w = locals.waage;
	if (!w) error(401, 'Nicht gekoppelt.');
	const n = await request.json().catch(() => null);
	const a = await meldung({ id: w.id, name: w.name }, n);
	return json(a.body, { status: a.status, headers: { 'cache-control': 'no-store' } });
};
