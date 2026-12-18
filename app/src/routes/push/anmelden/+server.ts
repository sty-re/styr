import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { pushAnmeldung } from '#lib/server/db/schema';

type Eingang = {
	anmeldung?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
	geraetename?: string;
};

/**
 * Traegt ein Geraet fuer Mitteilungen ein.
 *
 * Ein Eintrag je Geraet, nicht je Benutzer – viele haben iPhone und iPad.
 * Der Endpunkt ist eindeutig; meldet sich dasselbe Geraet erneut an
 * (neue Schluessel nach einem Browser-Update), wird die Zeile
 * aufgefrischt statt verdoppelt.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');

	const eingang = (await request.json().catch(() => ({}))) as Eingang;
	const endpunkt = eingang.anmeldung?.endpoint;
	const p256dh = eingang.anmeldung?.keys?.p256dh;
	const auth = eingang.anmeldung?.keys?.auth;

	if (!endpunkt || !p256dh || !auth) error(400, 'Unvollständige Anmeldung.');

	await db
		.insert(pushAnmeldung)
		.values({
			benutzerId: locals.benutzer.id,
			endpunkt,
			p256dh,
			auth,
			geraetename: eingang.geraetename?.slice(0, 60) ?? null,
			zuletztBenutztAm: new Date()
		})
		.onConflictDoUpdate({
			target: pushAnmeldung.endpunkt,
			set: {
				// Auch der Benutzer wird gesetzt: Auf einem geteilten Geraet
				// gehoert die Anmeldung dem, der zuletzt angemeldet war.
				benutzerId: locals.benutzer.id,
				p256dh,
				auth,
				geraetename: eingang.geraetename?.slice(0, 60) ?? null,
				zuletztBenutztAm: new Date()
			}
		});

	return json({ erfolg: true });
};
