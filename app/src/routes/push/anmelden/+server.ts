import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { pushAnmeldung } from '#lib/server/db/schema';

type Eingang = {
	anmeldung?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
	geraetename?: string;
};

/** Push-Dienste gibt es nur über https. Woandershin soll Styr auf Zuruf nichts schicken. */
function ist_pushdienst(adresse: string): boolean {
	const url = URL.parse(adresse);
	return url?.protocol === 'https:' && adresse.length <= 2000;
}
const ist_schluessel = (w: unknown): w is string => typeof w === 'string' && /^[\w+/=-]{8,200}$/.test(w);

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

	const eingang = ((await request.json().catch(() => null)) ?? {}) as Eingang;
	const endpunkt = eingang.anmeldung?.endpoint;
	const p256dh = eingang.anmeldung?.keys?.p256dh;
	const auth = eingang.anmeldung?.keys?.auth;

	if (typeof endpunkt !== 'string' || !ist_pushdienst(endpunkt) || !ist_schluessel(p256dh) || !ist_schluessel(auth)) error(400, 'Unvollständige Anmeldung.');
	const geraetename = typeof eingang.geraetename === 'string' ? eingang.geraetename.slice(0, 60) : null;

	await db
		.insert(pushAnmeldung)
		.values({
			benutzerId: locals.benutzer.id,
			endpunkt,
			p256dh,
			auth,
			geraetename,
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
				geraetename,
				zuletztBenutztAm: new Date()
			}
		});

	return json({ erfolg: true });
};
