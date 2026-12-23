import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { bild_koepfe } from '#lib/server/bildtyp';
import { ist_uuid } from '#lib/uuid';
import { rezeptbild_lesen } from '#lib/server/rezepte';

/**
 * Liefert das Bild aus. Es haengt an der Sitzung wie jede andere Seite
 * – Styr ist nur im Tailnet erreichbar, aber ein Bild soll trotzdem
 * nicht am Login vorbei zu holen sein.
 *
 * Mit ETag: Das Bild aendert sich nur, wenn ein neues hochgeladen
 * wird, und dann hat es eine neue Id. Der Browser fragt
 * danach nur noch kurz nach und laedt nicht jedes Mal neu.
 *
 * Nur lesen: Welches Foto das Titelbild ist, steht im Rezeptdokument
 * (`../dokument`), dort prueft es eine Version.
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
