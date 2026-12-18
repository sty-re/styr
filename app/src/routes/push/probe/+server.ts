import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { an_benutzer, push_bereit } from '#lib/server/push';

/**
 * Probemitteilung an die eigenen Geraete. Der einzige Weg, den ganzen
 * Pfad zu pruefen, ohne auf den naechsten Morgen zu warten.
 *
 * Hier wird ausnahmsweise gewartet, statt nebenbei zu senden: Wer auf
 * "Probe" tippt, will wissen, ob sie angekommen ist.
 */
export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!push_bereit()) error(503, 'Mitteilungen sind auf dem Server nicht eingerichtet.');

	const zugestellt = await an_benutzer(locals.benutzer.id, {
		titel: 'Styr',
		text: 'Mitteilungen kommen an.',
		pfad: '/einstellungen'
	});

	return json({ zugestellt });
};
