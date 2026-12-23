/**
 * Ein neues Rezept als Entwurf: `POST` mit `{ titel? }`, zurück kommt die
 * Id. Bis zum „Fertig“ (`../[id]/dokument`) steht es nur in der Übersicht
 * unter „Entwürfe“.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DokumentFehler, neues_dokument } from '#lib/rezept_dokument';
import { name_aufraeumen } from '#lib/eingabe';
import { rezept_anlegen } from '#lib/server/rezept_dokument';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	const titel = typeof n?.titel === 'string' ? name_aufraeumen(n.titel) : '';
	try {
		const id = await rezept_anlegen(neues_dokument(titel), { wer: locals.benutzer.id, entwurf: true });
		return json({ id }, { status: 201 });
	} catch (f) {
		if (f instanceof DokumentFehler) return json({ fehler: f.message }, { status: 400 });
		throw f;
	}
};
