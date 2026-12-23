import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { SCHRITTBILD_HOECHSTGROESSE, schrittbild_speichern } from '#lib/server/schrittbilder';
import { rezept_weg } from '#lib/server/rezept_weg';
import { bildtyp } from '#lib/server/bildtyp';
import { ist_uuid } from '#lib/uuid';

/**
 * Ein Foto des Rezepts, für einen Schritt oder als Titelbild: rohe Bytes,
 * der Browser hat vorher verkleinert. Die Antwort nennt die Id, das
 * Rezeptdokument trägt sie danach (`../dokument`). Mit
 * `?id=<uuid>` vergibt sie der Editor; ein zweites Mal schadet nicht.
 */
export const POST: RequestHandler = async ({ params, request, locals, url }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!ist_uuid(params.id)) error(404, 'Dieses Rezept gibt es nicht.');

	const typ = bildtyp(request.headers.get('content-type'));
	if (!typ) error(415, 'Das ist kein Bild.');

	const daten = new Uint8Array(await request.arrayBuffer());
	if (daten.byteLength === 0) error(400, 'Das Bild ist leer.');
	if (daten.byteLength > SCHRITTBILD_HOECHSTGROESSE) error(413, 'Das Bild ist zu groß.');

	const eigene = url.searchParams.get('id')?.toLowerCase();
	if (eigene && !ist_uuid(eigene)) error(400, 'Unverständlich.');
	const id = await schrittbild_speichern(params.id, daten, typ, eigene);
	if (!id) return rezept_weg(params.id);
	return json({ erfolg: true, id });
};
