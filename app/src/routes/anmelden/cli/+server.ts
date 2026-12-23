/**
 * POST /anmelden/cli – `styr anmelden` beginnt (lib/server/cli_anmeldung.ts).
 * Ohne Anmeldung erreichbar: Das Gerät hat noch nichts.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ist_api_bereich } from '#lib/server/api_schluessel';
import { json_objekt } from '#lib/server/api_v1';
import { cli_beginnen } from '#lib/server/cli_anmeldung';
import { als_antwort } from '#lib/server/fehler';

export const POST: RequestHandler = async ({ request, url, getClientAddress }) => {
	const k = await json_objekt(request);
	if (!k.ok) return k.antwort;
	const bereich = k.daten.bereich ?? 'alles';
	if (!ist_api_bereich(bereich)) return json({ fehler: 'Diesen Bereich gibt es nicht.' }, { status: 400 });
	let adresse = 'unbekannt';
	try {
		adresse = getClientAddress();
	} catch {
		// Hinter manchen Proxys gibt es keine Adresse.
	}
	try {
		const a = cli_beginnen(typeof k.daten.name === 'string' ? k.daten.name : '', bereich, adresse);
		return json({ ...a, seite: `${url.origin}/verbinden?code=${a.code}` }, { headers: { 'cache-control': 'no-store' } });
	} catch (f) {
		return als_antwort(f);
	}
};
