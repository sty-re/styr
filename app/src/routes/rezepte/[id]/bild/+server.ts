import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { rezept, rezeptBild } from '#lib/server/db/schema';
import { bild_koepfe, bildtyp } from '#lib/server/bildtyp';
import { ist_uuid } from '#lib/uuid';
import { melden } from '#lib/server/live';

/** Dasselbe Mass wie im Browser, hier als Grenze gegen alles andere. */
const HOECHSTGROESSE = 3 * 1024 * 1024;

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
	const [bild] = await db
		.select()
		.from(rezeptBild)
		.where(eq(rezeptBild.rezeptId, params.id))
		.limit(1);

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
	if (daten.byteLength > HOECHSTGROESSE) error(413, 'Das Bild ist zu groß.');

	const [gibt_es] = await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, params.id));
	if (!gibt_es) error(404, 'Dieses Rezept gibt es nicht mehr.');

	await db.transaction(async (tx) => {
		await tx.delete(rezeptBild).where(eq(rezeptBild.rezeptId, params.id));
		await tx.insert(rezeptBild).values({
			rezeptId: params.id,
			daten,
			typ,
			groesse: daten.byteLength
		});
	});
	melden('rezepte');

	return json({ erfolg: true, groesse: daten.byteLength });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.benutzer) error(401, 'Nicht angemeldet.');
	if (!ist_uuid(params.id)) error(404, 'Kein Bild.');
	await db.delete(rezeptBild).where(eq(rezeptBild.rezeptId, params.id));
	melden('rezepte');
	return json({ erfolg: true });
};
