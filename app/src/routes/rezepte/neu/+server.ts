/**
 * Ein neues Rezept: `POST` mit `{ titel? }` legt einen leeren Entwurf an.
 * Bis zum „Fertig“ (`../[id]/dokument`) steht er nur in der Übersicht
 * unter „Entwürfe“. Mit `{ link }` kommt das Rezept von dieser Webseite
 * (lib/server/rezept_import.ts), `neu` sagt, ob es eben dazukam. Zurück
 * kommt die Id.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DokumentFehler, neues_dokument } from '#lib/rezept_dokument';
import { name_aufraeumen } from '#lib/eingabe';
import { rezept_anlegen } from '#lib/server/rezept_dokument';
import { ImportFehler, ist_adresse, rezept_uebernehmen } from '#lib/server/rezept_import';

async function aus_dem_netz(link: string, wer: string) {
	const adresse = link.length <= 2000 ? ist_adresse(link.trim()) : null;
	if (!adresse) return json({ fehler: 'Das ist kein Link zu einer Webseite.' }, { status: 400 });
	try {
		const { id, neu } = await rezept_uebernehmen(adresse, wer);
		console.log(`[rezeptimport] ${adresse.hostname} ${neu ? 'neu' : 'schon da'}`);
		return json({ id, neu }, { status: neu ? 201 : 200 });
	} catch (f) {
		if (!(f instanceof ImportFehler)) console.error('[rezeptimport]', adresse.hostname, f);
		return json({ fehler: f instanceof ImportFehler ? f.message : 'Das Rezept ließ sich nicht übernehmen.' }, { status: 400 });
	}
}

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	if (typeof n?.link === 'string') return aus_dem_netz(n.link, locals.benutzer.id);
	const titel = typeof n?.titel === 'string' ? name_aufraeumen(n.titel) : '';
	try {
		const id = await rezept_anlegen(neues_dokument(titel), { wer: locals.benutzer.id, entwurf: true });
		return json({ id }, { status: 201 });
	} catch (f) {
		if (f instanceof DokumentFehler) return json({ fehler: f.message }, { status: 400 });
		throw f;
	}
};
