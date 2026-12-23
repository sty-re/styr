/**
 * Das Rezeptdokument für den Editor (lib/server/rezept_dokument.ts).
 *
 * `GET` liefert `{ version, entwurf, dokument, von, sicherungen }`, `PUT`
 * nimmt `{ version, dokument, fertig?, id?, neue_version? }`. Passt die
 * Version nicht, kommt 409 mit demselben Körper, wie ihn `GET` jetzt liefern
 * würde. `von` ist, wer den Stand gesichert hat, null bei einem selbst.
 * `id` und `neue_version` erklärt `dokument_sichern()`. `DELETE` löscht das
 * Rezept, mit `?leer` nur einen Entwurf, in dem noch nichts steht.
 *
 * Gibt es das Rezept nicht mehr, kommt 410 (lib/server/rezept_weg.ts).
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DokumentFehler } from '#lib/rezept_dokument';
import { rezept_weg } from '#lib/server/rezept_weg';
import { ist_uuid } from '#lib/uuid';
import { dokument_lesen, dokument_sichern, leeren_entwurf_loeschen, name_von, rezept_loeschen, type Dokumentstand } from '#lib/server/rezept_dokument';

const antwort = async (s: Dokumentstand, ich: string, status = 200) =>
	json(
		{
			version: s.version,
			entwurf: s.entwurf,
			dokument: s.dokument,
			von: s.geaendertVon === ich ? null : await name_von(s.geaendertVon),
			sicherungen: s.sicherungen
		},
		{ status, headers: { 'cache-control': 'no-store' } }
	);

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	const stand = await dokument_lesen(params.id);
	if (!stand) return rezept_weg(params.id);
	return antwort(stand, locals.benutzer.id);
};

export const PUT: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	if (!n || typeof n !== 'object' || !Number.isInteger(n.version)) error(400, 'Unverständlich.');
	try {
		const e = await dokument_sichern(params.id, n.dokument, n.version, locals.benutzer.id, 'bearbeitet', {
			fertig: n.fertig === true,
			sicherung: typeof n.id === 'string' && ist_uuid(n.id) ? n.id : undefined,
			neue_version: n.neue_version === true
		});
		if (e.art === 'fehlt') return rezept_weg(params.id);
		return antwort(e.stand, locals.benutzer.id, e.art === 'veraltet' ? 409 : 200);
	} catch (f) {
		if (f instanceof DokumentFehler) return json({ fehler: f.message }, { status: 400 });
		throw f;
	}
};

export const DELETE: RequestHandler = async ({ params, url, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	if (url.searchParams.has('leer')) await leeren_entwurf_loeschen(params.id);
	else await rezept_loeschen(params.id);
	return json({ erfolg: true });
};
