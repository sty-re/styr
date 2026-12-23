import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { Fachfehler } from '#lib/server/fehler';
import { probe_senden } from '#lib/server/mitteilungen';

/**
 * Probemitteilung an die eigenen Geraete. Der einzige Weg, den ganzen
 * Pfad zu pruefen, ohne auf den naechsten Morgen zu warten.
 *
 * Hier wird ausnahmsweise gewartet, statt nebenbei zu senden: Wer auf
 * "Probe" tippt, will wissen, ob sie angekommen ist.
 */
export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	try {
		return json({ zugestellt: await probe_senden(locals.benutzer.id) });
	} catch (f) {
		if (f instanceof Fachfehler) error(f.status, f.message);
		throw f;
	}
};
