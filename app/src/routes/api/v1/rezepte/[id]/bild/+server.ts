/**
 * GET /api/v1/rezepte/[id]/bild – liefert das Rezeptfoto mit Schlüssel-
 * Authentifizierung (Bereich `haushalt`) oder Sitzung aus.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rezeptbild_lesen } from '#lib/server/rezepte';
import { v1_zugang } from '#lib/server/api_v1';
import { bild_koepfe } from '#lib/server/bildtyp';
import { ist_uuid } from '#lib/uuid';

export const GET: RequestHandler = async ({ params, request, locals, setHeaders }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Rezept-ID.' }, { status: 400 });
	const bild = await rezeptbild_lesen(params.id);
	if (!bild) return json({ fehler: 'Kein Bild.' }, { status: 404 });

	const marke = `"${bild.id}"`;
	if (request.headers.get('if-none-match') === marke) {
		return new Response(null, { status: 304, headers: { etag: marke } });
	}

	setHeaders({ 'cache-control': 'private, max-age=0, must-revalidate', etag: marke });
	return new Response(new Uint8Array(bild.daten), { headers: bild_koepfe(bild.typ, bild.groesse) });
};
