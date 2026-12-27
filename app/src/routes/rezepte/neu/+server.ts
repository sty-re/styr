/**
 * Ein neues Rezept: `POST` mit `{ titel? }` legt einen leeren Entwurf an.
 * Bis zum „Fertig“ (`../[id]/dokument`) steht er nur in der Übersicht
 * unter „Entwürfe“. Mit `{ link }` kommt das Rezept von dieser Webseite
 * (lib/server/rezept_import.ts), `neu` sagt, ob es eben dazukam, `fehlt`,
 * was nicht mehr hineinpasste. Zurück kommt die Id.
 *
 * Mit `{ id }` entsteht ein leerer Entwurf unter dieser Id, oder es kommt der,
 * den es schon gibt (`rezept_wieder_anlegen()`): für „+“, damit ein zweiter
 * Versuch keinen zweiten anlegt, und für den Editor, der noch Änderungen an
 * einem gelöschten hat. Zurück kommt sein Stand wie aus `../[id]/dokument`.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DokumentFehler, neues_dokument } from '#lib/rezept_dokument';
import { name_aufraeumen } from '#lib/eingabe';
import { rezept_anlegen, rezept_wieder_anlegen } from '#lib/server/rezept_dokument';
import { ist_uuid } from '#lib/uuid';
import { ImportFehler, ist_adresse, rezept_uebernehmen } from '#lib/server/rezept_import';

async function aus_dem_netz(link: string, wer: string) {
	const adresse = link.length <= 2000 ? ist_adresse(link.trim()) : null;
	if (!adresse) return json({ fehler: 'Das ist kein Link zu einer Webseite.' }, { status: 400 });
	try {
		const { id, neu, fehlt } = await rezept_uebernehmen(adresse, wer);
		console.log(`[rezeptimport] ${adresse.hostname} ${neu ? 'neu' : 'schon da'}`);
		return json({ id, neu, fehlt }, { status: neu ? 201 : 200 });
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
	if (typeof n?.id === 'string') {
		if (!ist_uuid(n.id)) error(400, 'Unverständlich.');
		const { version, entwurf, dokument, sicherungen } = await rezept_wieder_anlegen(n.id.toLowerCase(), locals.benutzer.id);
		return json({ version, entwurf, dokument, sicherungen, von: null }, { status: 201 });
	}
	const titel = typeof n?.titel === 'string' ? name_aufraeumen(n.titel) : '';
	try {
		const id = await rezept_anlegen(neues_dokument(titel), { wer: locals.benutzer.id, entwurf: true });
		return json({ id }, { status: 201 });
	} catch (f) {
		if (f instanceof DokumentFehler) return json({ fehler: f.message }, { status: 400 });
		throw f;
	}
};
