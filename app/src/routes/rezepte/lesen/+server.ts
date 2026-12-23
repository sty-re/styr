/**
 * Ein Rezept lesen lassen, für den Editor (docs/ki.md): bis zu fünf Fotos
 * als Formular (`foto`), oder `{ text }` als JSON. Zurück kommt
 * `{ rezept }` wie in lib/gelesen.ts, gesichert wird nichts. Geht es nicht,
 * steht `fehler` in der Antwort (lib/server/langsam.ts).
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ki_bremsen } from '#lib/server/ki';
import { freigabe_der_seite } from '#lib/server/ki_hinweis';
import { lesen_an } from '#lib/server/ki_konfig';
import { FOTOS_HOECHSTENS, fotos_pruefen, rezept_aus_text, rezept_von_fotos } from '#lib/server/ki_rezept';
import { langsame_antwort } from '#lib/server/langsam';

export const POST: RequestHandler = async ({ request, locals }) => {
	const wer = locals.benutzer;
	if (!wer) error(401, 'Bitte anmelden.');
	if (!lesen_an()) return json({ fehler: 'Das ist in diesem Styr nicht eingerichtet.' }, { status: 404 });
	const art = request.headers.get('content-type') ?? '';
	// Gesprochenes in mehreren Sätzen kommt hier als Text an.
	const freigabe = await freigabe_der_seite(request, art.startsWith('application/json') ? ['lesen', 'sprache'] : ['lesen'], wer);
	if (freigabe instanceof Response) return freigabe;
	let text: string | null = null;
	let roh: Uint8Array[] = [];
	if (art.startsWith('multipart/form-data')) {
		const dateien = (await request.formData()).getAll('foto').filter((f) => f instanceof File);
		roh = await Promise.all(dateien.slice(0, FOTOS_HOECHSTENS + 1).map(async (f) => new Uint8Array(await f.arrayBuffer())));
	} else if (art.startsWith('application/json')) {
		const n = await request.json().catch(() => null);
		if (typeof n?.text !== 'string') error(400, 'Unverständlich.');
		text = n.text as string;
	} else error(415, 'Fotos als Formular oder Text als JSON.');
	return langsame_antwort(request, async (signal) => {
		const fotos = text === null ? fotos_pruefen(roh) : [];
		ki_bremsen(wer.id);
		const { rezept } = text === null ? await rezept_von_fotos(fotos, freigabe, signal) : await rezept_aus_text(text, freigabe, signal);
		return { rezept };
	});
};
