/**
 * Das Wurzelzertifikat der CA des Waagen-Tors als PEM (docs/waage.md ›
 * Zertifikat). Ohne Schlüssel offen wie das Koppeln: Die Waage holt es,
 * bevor sie gekoppelt ist, und ein öffentliches Zertifikat verrät nichts.
 */
import { json } from '@sveltejs/kit';
import { WAAGE_CA_DATEI } from '$app/env/private';
import type { RequestHandler } from './$types';
import { ca_lesen } from '#lib/server/waage_ca';

export const GET: RequestHandler = async () => {
	const ca = await ca_lesen(WAAGE_CA_DATEI);
	if (!ca) return json({ fehler: 'Styr kennt keine eigene CA für die Waagen.' }, { status: 404 });
	return new Response(ca.pem, {
		headers: { 'content-type': 'application/x-pem-file', 'cache-control': 'no-store' }
	});
};
