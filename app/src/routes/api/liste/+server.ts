/**
 * Einkaufsliste für Kurzbefehle und Sprachassistenten (2026-12-04).
 *
 * Angemeldet wird mit `Authorization: Bearer styr_…` (Schlüssel aus
 * Einstellungen › Kurzbefehle) oder mit der gewöhnlichen Sitzung
 * (hooks.server.ts). Jede Antwort hat ein Feld `text`, das ein
 * Kurzbefehl oder Assistent direkt vorlesen kann.
 *
 * POST  {"eingabe": "Milch, Butter und 2 l Sahne"}
 *   → {"eingetragen": ["Milch", …], "schon_drauf": [], "text": "…"}
 *   Was schon offen auf der Liste steht, kommt nicht doppelt dazu.
 *   Auch `text` statt `eingabe` wird verstanden (Kurzbefehl „Diktieren“).
 *   Bitte als JSON: Formulardaten ohne Origin weist SvelteKit als CSRF ab.
 *
 * GET
 *   → {"offen": [{"name": "Milch", "menge": "2 l", "laden": null}], "anderswo": 0,
 *      "laden": null, "text": "Auf der Einkaufsliste stehen: …"}
 * GET ?laden=edeka (2026-12-04)
 *   Nur, was es dort gibt: Posten ohne Laden und die für EDEKA.
 *   `anderswo` zählt, was nur in einem anderen Laden zu haben ist. Dafür
 *   fragt Home Assistant beim Betreten des Ladens.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { als_antwort } from '#lib/server/fehler';
import { aufzaehlung_eintragen, liste_kurz } from '#lib/server/liste';
import { eingetragen_sagen } from '#lib/sprache';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.benutzer && !locals.apiSystem) error(401);
	try {
		return json(await liste_kurz(url.searchParams.get('laden')));
	} catch (f) {
		return als_antwort(f);
	}
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.benutzer && !locals.apiSystem) error(401);

	let roh: unknown;
	try {
		roh = await request.json();
	} catch {
		return json({ fehler: 'Bitte JSON schicken: {"eingabe": "Milch"}' }, { status: 400 });
	}
	const o = (roh ?? {}) as Record<string, unknown>;
	const eingabe = typeof o.eingabe === 'string' ? o.eingabe : typeof o.text === 'string' ? o.text : '';
	if (!eingabe.trim()) return json({ fehler: 'Bitte etwas eintragen.', text: eingetragen_sagen([], []) }, { status: 400 });
	if (eingabe.length > 500) return json({ fehler: 'Das ist zu lang.' }, { status: 400 });

	const r = await aufzaehlung_eintragen(eingabe, locals.benutzer?.id);
	console.log(
		`[api] liste +${r.eingetragen.length} (${r.schon_drauf.length} schon drauf) von ${locals.benutzer?.benutzername ?? locals.apiSystem?.name ?? 'System'}`
	);
	return json(r);
};
