import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { SCHRITTBILD_HOECHSTGROESSE, schrittbild_speichern } from '#lib/server/schrittbilder';
import { bildtyp } from '#lib/server/bildtyp';
import { ist_uuid } from '#lib/uuid';

/**
 * Foto zu einem Schritt der Zubereitung (2026-12-06): rohe Bytes wie
 * beim Rezeptbild (`../bild`), der Browser hat vorher verkleinert.
 * Welcher Schritt, steht in `?nr=` (0-basiert, wie `kochschritte()`).
 * Ein zweites Foto für denselben Schritt ersetzt das erste.
 */
export const POST: RequestHandler = async ({ params, request, url, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!ist_uuid(params.id)) error(404, 'Dieses Rezept gibt es nicht.');

	const nr = Number(url.searchParams.get('nr'));
	if (!Number.isInteger(nr) || nr < 0 || nr > 199) error(400, 'Welcher Schritt?');

	const typ = bildtyp(request.headers.get('content-type'));
	if (!typ) error(415, 'Das ist kein Bild.');

	const daten = new Uint8Array(await request.arrayBuffer());
	if (daten.byteLength === 0) error(400, 'Das Bild ist leer.');
	if (daten.byteLength > SCHRITTBILD_HOECHSTGROESSE) error(413, 'Das Bild ist zu groß.');

	const id = await schrittbild_speichern(params.id, nr, daten, typ);
	if (!id) error(404, 'Diesen Schritt gibt es nicht mehr.');
	return json({ erfolg: true, id });
};
