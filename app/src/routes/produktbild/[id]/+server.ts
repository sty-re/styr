import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { bild_koepfe, bildtyp } from '#lib/server/bildtyp';
import { Fachfehler } from '#lib/server/fehler';
import {
	EIGEN_HOECHSTENS,
	eigenes_produktbild_setzen,
	produktbild_entfernen,
	produktbild_lesen
} from '#lib/server/produktbild';
import { ist_uuid } from '#lib/uuid';

/**
 * Das Foto eines Produkts (2026-12-06, lib/server/produktbild.ts). Die Id
 * in der Adresse ist die des Produkts.
 *
 * Lesen darf, wer angemeldet ist, und die gekoppelte Scanstation
 * (`station_darf()`). Die Seiten hängen `?v=<Foto-Id>` an: Ein neues
 * Foto bekommt eine neue Id, also darf der Browser jede Fassung
 * dauerhaft behalten.
 */
export const GET: RequestHandler = async ({ params, url, request }) => {
	if (!ist_uuid(params.id)) error(404, 'Kein Foto.');
	const bild = await produktbild_lesen(params.id);
	if (!bild) error(404, 'Kein Foto.');

	const marke = `"${bild.id}"`;
	const cache =
		url.searchParams.get('v') === bild.id ? 'private, max-age=31536000, immutable' : 'private, max-age=0, must-revalidate';
	if (request.headers.get('if-none-match') === marke) {
		return new Response(null, { status: 304, headers: { etag: marke, 'cache-control': cache } });
	}
	return new Response(new Uint8Array(bild.daten), {
		headers: { ...bild_koepfe(bild.typ, bild.groesse), etag: marke, 'cache-control': cache }
	});
};

/**
 * Eigenes Foto: die rohen Bytes, vom Browser schon verkleinert
 * (lib/bild.ts). Ersetzt ein vorhandenes, auch das von Open Food Facts.
 * Nur mit Person, nicht von der Station.
 */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!ist_uuid(params.id)) error(404, 'Dieses Produkt gibt es nicht.');
	const typ = bildtyp(request.headers.get('content-type'));
	if (!typ) error(415, 'Das ist kein Bild.');
	const daten = new Uint8Array(await request.arrayBuffer());
	if (daten.byteLength === 0) error(400, 'Das Bild ist leer.');
	if (daten.byteLength > EIGEN_HOECHSTENS) error(413, 'Das Bild ist zu groß.');
	try {
		return json({ foto: await eigenes_produktbild_setzen(params.id, daten, typ) });
	} catch (f) {
		if (f instanceof Fachfehler) error(f.status, f.message);
		throw f;
	}
};

/** Foto entfernen. Open Food Facts wird danach nicht noch einmal gefragt. */
export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!ist_uuid(params.id)) error(404, 'Kein Foto.');
	await produktbild_entfernen(params.id);
	return json({ foto: null });
};
