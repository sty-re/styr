/**
 * Beim Aufnehmen: `{ text }`, was jemand gesagt hat, zurück kommt
 * `{ teile }` (lib/server/gesprochen.ts). Gefragt wird nur, wenn das
 * Telefon es selbst nicht sicher deuten konnte. Geändert wird hier nichts.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { gesagtes_zerlegen } from '#lib/server/gesprochen';
import { freigabe_der_seite } from '#lib/server/ki_hinweis';
import { lesen_an } from '#lib/server/ki_konfig';
import { langsame_antwort } from '#lib/server/langsam';

export const POST: RequestHandler = async ({ request, locals }) => {
	const wer = locals.benutzer;
	if (!wer) error(401, 'Bitte anmelden.');
	if (!lesen_an()) return json({ fehler: 'Das ist in diesem Styr nicht eingerichtet.' }, { status: 404 });
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	if (typeof n?.text !== 'string') error(400, 'Unverständlich.');
	const freigabe = await freigabe_der_seite(request, ['sprache'], wer);
	if (freigabe instanceof Response) return freigabe;
	return langsame_antwort(request, async (signal) => ({ teile: await gesagtes_zerlegen(n.text, freigabe, wer.id, signal) }));
};
