/**
 * Die früheren Stände eines Rezepts (lib/server/rezept_dokument.ts).
 * `GET` listet sie, der neueste zuerst. `POST { id, dokument }`
 * behält einen Stand, der nicht gelten konnte, weil jemand anderes
 * schneller war, oder mit `grund: 'glaetten'` den vor „Sätze glätten“.
 * Dieselbe Id noch einmal ersetzt ihn.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DokumentFehler } from '#lib/rezept_dokument';
import { rezept_weg } from '#lib/server/rezept_weg';
import { VOR_DEM_GLAETTEN, fassung_behalten, fassungen_lesen } from '#lib/server/rezept_dokument';
import { ist_uuid } from '#lib/uuid';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	if (!ist_uuid(params.id)) error(404, 'Dieses Rezept gibt es nicht.');
	return json(await fassungen_lesen(params.id), { headers: { 'cache-control': 'no-store' } });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	try {
		if (!(await fassung_behalten(params.id, String(n?.id), n?.dokument, locals.benutzer.id, n?.grund === 'glaetten' ? VOR_DEM_GLAETTEN : 'Nicht übernommen'))) return rezept_weg(params.id);
	} catch (f) {
		if (f instanceof DokumentFehler) return json({ fehler: f.message }, { status: 400 });
		throw f;
	}
	return json({ erfolg: true });
};
