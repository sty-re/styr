/**
 * Gesprochenes aufschreiben, für das Mikrofon im Editor
 * (lib/server/sprache.ts): die Aufnahme als rohe Bytes, zurück kommt
 * `{ text }`. Behalten wird nichts davon.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { freigabe_der_seite } from '#lib/server/ki_hinweis';
import { sprache_an } from '#lib/server/ki_konfig';
import { langsame_antwort } from '#lib/server/langsam';
import { sprache_bremsen, verstehen } from '#lib/server/sprache';

export const POST: RequestHandler = async ({ request, locals }) => {
	const wer = locals.benutzer;
	if (!wer) error(401, 'Bitte anmelden.');
	if (!sprache_an()) return json({ fehler: 'Das ist in diesem Styr nicht eingerichtet.' }, { status: 404 });
	if (!/^(?:audio|video)\//.test(request.headers.get('content-type') ?? '')) error(415, 'Das ist keine Aufnahme.');
	const freigabe = await freigabe_der_seite(request, ['sprache'], wer);
	if (freigabe instanceof Response) return freigabe;
	const aufnahme = new Uint8Array(await request.arrayBuffer());
	return langsame_antwort(request, async (signal) => {
		sprache_bremsen(wer.id);
		const { text } = await verstehen(aufnahme, freigabe, signal);
		return { text };
	});
};
