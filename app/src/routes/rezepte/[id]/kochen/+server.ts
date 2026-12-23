/**
 * Mitkochen: Jedes Gerät im Kochmodus schickt hier seine Handlungen hin
 * und bekommt den gemeinsamen Stand zurück (lib/server/kochen.ts).
 */
import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { benutzerBild, rezept } from '#lib/server/db/schema';
import { bild_adresse } from '#lib/server/benutzerbild';
import { laufende_sitzung, nachricht } from '#lib/server/kochen';
import { gekocht_merken } from '#lib/server/verbrauch';
import { ist_uuid } from '#lib/uuid';
import { fuers_log } from '#lib/server/log';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	if (!ist_uuid(params.id)) error(404, 'Dieses Rezept gibt es nicht.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	if (!n || typeof n !== 'object' || Array.isArray(n)) error(400, 'Unverständlich.');

	const [r] = await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, params.id));
	if (!r) error(404, 'Dieses Rezept gibt es nicht mehr.');

	const b = locals.benutzer;
	const [bild] = await db
		.select({ geholtAm: benutzerBild.geholtAm })
		.from(benutzerBild)
		.where(eq(benutzerBild.benutzerId, b.id));
	const wer = { id: b.id, name: b.anzeigename, farbe: b.farbe, bildUrl: bild_adresse(b.id, bild?.geholtAm) };

	const portionen = laufende_sitzung(r.id)?.portionen ?? null;
	const antwort = nachricht(r.id, wer, n as Record<string, unknown>);
	if (!antwort) error(400, 'Unverständlich.');
	// Fertig gekocht: Heute fragt danach, was verbraucht ist. War jemand
	// schneller, steht es schon da. Scheitert es, endet das Kochen trotzdem.
	if (n.art === 'beenden' && antwort.beendet === undefined) {
		await gekocht_merken(r.id, b.id, Date.now(), portionen).catch((e) => console.error('[verbrauch]', fuers_log(e)));
	}
	return json(antwort, { headers: { 'cache-control': 'no-store' } });
};
