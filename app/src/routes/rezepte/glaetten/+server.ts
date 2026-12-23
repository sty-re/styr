/**
 * „Sätze glätten“ im Editor (lib/server/saetze_glaetten.ts): nimmt
 * `{ dokument }`, wie es auf dem Schirm steht, und gibt `{ vorschlaege }`
 * zurück. Gesichert wird nichts.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DokumentFehler, dokument_pruefen, type Rezeptdokument } from '#lib/rezept_dokument';
import { saetze_glaetten } from '#lib/server/saetze_glaetten';
import { ki_bremsen } from '#lib/server/ki';
import { freigabe_der_seite } from '#lib/server/ki_hinweis';
import { lesen_an } from '#lib/server/ki_konfig';
import { langsame_antwort } from '#lib/server/langsam';

export const POST: RequestHandler = async ({ request, locals }) => {
	const wer = locals.benutzer;
	if (!wer) error(401, 'Bitte anmelden.');
	if (!lesen_an()) return json({ fehler: 'Das ist in diesem Styr nicht eingerichtet.' }, { status: 404 });
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	let dokument: Rezeptdokument;
	try {
		dokument = dokument_pruefen(n?.dokument);
	} catch (f) {
		if (f instanceof DokumentFehler) return json({ fehler: f.message }, { status: 400 });
		throw f;
	}
	const freigabe = await freigabe_der_seite(request, ['lesen'], wer);
	if (freigabe instanceof Response) return freigabe;
	return langsame_antwort(request, async (signal) => {
		ki_bremsen(wer.id);
		const { vorschlaege } = await saetze_glaetten(dokument, freigabe, signal);
		return { vorschlaege };
	});
};
