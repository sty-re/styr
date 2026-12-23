import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { bild_koepfe, bildtyp } from '#lib/server/bildtyp';
import { ist_uuid } from '#lib/uuid';
import { Fachfehler } from '#lib/server/fehler';
import { rezeptbild_lesen } from '#lib/server/rezepte';
import { titelbild_abnehmen, titelbild_setzen } from '#lib/server/rezept_handgriffe';
import { SCHRITTBILD_HOECHSTGROESSE } from '#lib/server/schrittbilder';

/**
 * Liefert das Bild aus. Es haengt an der Sitzung wie jede andere Seite
 * – Styr ist nur im Tailnet erreichbar, aber ein Bild soll trotzdem
 * nicht am Login vorbei zu holen sein.
 *
 * Mit ETag: Das Bild aendert sich nur, wenn ein neues hochgeladen
 * wird, und dann hat es eine neue Id. Der Browser fragt
 * danach nur noch kurz nach und laedt nicht jedes Mal neu.
 */
export const GET: RequestHandler = async ({ params, request, setHeaders }) => {
	if (!ist_uuid(params.id)) error(404, 'Kein Bild.');
	const bild = await rezeptbild_lesen(params.id);

	if (!bild) error(404, 'Kein Bild.');

	const marke = `"${bild.id}"`;
	if (request.headers.get('if-none-match') === marke) {
		return new Response(null, { status: 304, headers: { etag: marke } });
	}

	setHeaders({ 'cache-control': 'private, max-age=0, must-revalidate', etag: marke });

	return new Response(new Uint8Array(bild.daten), { headers: bild_koepfe(bild.typ, bild.groesse) });
};

/**
 * Nimmt ein Bild entgegen – die rohen Bytes, kein Formular. Der
 * Browser hat es vorher verkleinert (lib/bild.ts), hier kommt also
 * schon JPEG an.
 *
 * Ein Titelbild je Rezept: Ein zweites ersetzt das erste. Der Editor geht
 * nicht hier entlang, für ihn ist es ein Feld im Dokument (`../dokument`).
 */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');

	if (!ist_uuid(params.id)) error(404, 'Dieses Rezept gibt es nicht.');
	// Nur Pixelformate, kein SVG (styr-intern #23).
	const typ = bildtyp(request.headers.get('content-type'));
	if (!typ) error(415, 'Das ist kein Bild.');

	const daten = new Uint8Array(await request.arrayBuffer());
	if (daten.byteLength === 0) error(400, 'Das Bild ist leer.');
	if (daten.byteLength > SCHRITTBILD_HOECHSTGROESSE) error(413, 'Das Bild ist zu groß.');

	try {
		await titelbild_setzen(params.id, daten, typ, locals.benutzer.id);
	} catch (f) {
		if (f instanceof Fachfehler) error(f.status, f.message);
		throw f;
	}

	return json({ erfolg: true, groesse: daten.byteLength });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!ist_uuid(params.id)) error(404, 'Kein Bild.');
	try {
		await titelbild_abnehmen(params.id, locals.benutzer.id);
	} catch (f) {
		// Wo kein Rezept ist, ist auch kein Bild.
		if (!(f instanceof Fachfehler && f.status === 404)) throw f;
	}
	return json({ erfolg: true });
};
