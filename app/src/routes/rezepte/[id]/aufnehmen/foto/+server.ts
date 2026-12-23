/**
 * Ein Foto beim Aufnehmen: rohe Bytes, der Browser hat vorher
 * verkleinert. `?id=` ist die Id der Handlung und des Fotos: Kommt es nach
 * einer Lücke im Netz noch einmal, ist es schon da. Ohne `schritt` gehört
 * es zu dem, was gerade geschieht. Kommt es erst nach dem Ende, liegt es mit
 * seinem Schritt unter den Fassungen, `von` sagt, zu welcher Bearbeitung.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { SCHRITTBILD_HOECHSTGROESSE, schrittbild_speichern } from '#lib/server/schrittbilder';
import { aufnahme_holen, aufnahme_nachricht } from '#lib/server/aufnahme_weg';
import { bildtyp } from '#lib/server/bildtyp';
import { als_antwort } from '#lib/server/fehler';
import { ist_uuid } from '#lib/uuid';

export const POST: RequestHandler = async ({ params, request, locals, url }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	const id = url.searchParams.get('id')?.toLowerCase() ?? '';
	const schritt = url.searchParams.get('schritt') ?? undefined;
	const her_ms = Number(url.searchParams.get('her_ms') ?? 0);
	const von = url.searchParams.get('von') ?? undefined;
	if (!ist_uuid(params.id) || !ist_uuid(id)) error(400, 'Unverständlich.');
	const typ = bildtyp(request.headers.get('content-type'));
	if (!typ) error(415, 'Das ist kein Bild.');
	const daten = new Uint8Array(await request.arrayBuffer());
	if (daten.byteLength === 0) error(400, 'Das Bild ist leer.');
	if (daten.byteLength > SCHRITTBILD_HOECHSTGROESSE) error(413, 'Das Bild ist zu groß.');
	try {
		const da = await aufnahme_holen(params.id);
		if (!da) return json({ fehler: 'Diese Aufnahme gibt es nicht mehr.' }, { status: 404 });
		// Nach „Verwerfen“ gibt es kein Rezept mehr, an dem es liegen könnte.
		if (!(await schrittbild_speichern(params.id, daten, typ, id)) && 'sicht' in da) error(404, 'Diese Aufnahme gibt es nicht mehr.');
		const a = await aufnahme_nachricht(params.id, { id, art: 'foto', bild: id, schritt, her_ms, von }, locals.benutzer.id);
		if (!a) return json({ fehler: 'Diese Aufnahme gibt es nicht mehr.' }, { status: 404 });
		return json(a, { headers: { 'cache-control': 'no-store' } });
	} catch (f) {
		return als_antwort(f);
	}
};
