import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { bild_koepfe, bildtyp } from '#lib/server/bildtyp';
import { ist_uuid } from '#lib/uuid';
import { Fachfehler } from '#lib/server/fehler';
import { REZEPTBILD_HOECHSTENS, rezeptbild_entfernen, rezeptbild_lesen, rezeptbild_setzen } from '#lib/server/rezepte';

/**
 * Liefert das Bild aus. Es haengt an der Sitzung wie jede andere Seite
 * – Styr ist nur im Tailnet erreichbar, aber ein Bild soll trotzdem
 * nicht am Login vorbei zu holen sein.
 *
 * Mit ETag: Das Bild aendert sich nur, wenn ein neues hochgeladen
 * wird, und dann bekommt die Zeile eine neue Id. Der Browser fragt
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
 * Ein Bild je Rezept: Ein zweites ersetzt das erste, statt sich
 * danebenzulegen.
 */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');

	if (!ist_uuid(params.id)) error(404, 'Dieses Rezept gibt es nicht.');
	// Nur Pixelformate, kein SVG (styr-intern #23).
	const typ = bildtyp(request.headers.get('content-type'));
	if (!typ) error(415, 'Das ist kein Bild.');

	const daten = new Uint8Array(await request.arrayBuffer());
	if (daten.byteLength === 0) error(400, 'Das Bild ist leer.');
	if (daten.byteLength > REZEPTBILD_HOECHSTENS) error(413, 'Das Bild ist zu groß.');

	try {
		await rezeptbild_setzen(params.id, daten, typ);
	} catch (f) {
		if (f instanceof Fachfehler) error(f.status, f.message);
		throw f;
	}

	return json({ erfolg: true, groesse: daten.byteLength });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!ist_uuid(params.id)) error(404, 'Kein Bild.');
	await rezeptbild_entfernen(params.id);
	return json({ erfolg: true });
};
