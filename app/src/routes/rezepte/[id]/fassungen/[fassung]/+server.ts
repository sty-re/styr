/**
 * Eine Fassung: `GET` liefert ihr Dokument, `PATCH { name }` benennt sie,
 * `POST { version }` holt sie zurück. Der Stand davor wird dabei selbst
 * eine Fassung. Passt die Version nicht, kommt 409 mit dem Stand, der
 * jetzt gilt.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DokumentFehler } from '#lib/rezept_dokument';
import { fassung_benennen, fassung_lesen, fassung_zurueckholen } from '#lib/server/rezept_dokument';

const FEHLT = 'Diese Fassung gibt es nicht mehr.';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	const inhalt = await fassung_lesen(params.id, params.fassung);
	if (!inhalt) error(404, FEHLT);
	const { vor_dem_umzug: _, ...dokument } = inhalt;
	return json(dokument, { headers: { 'cache-control': 'no-store' } });
};

async function koerper(request: Request) {
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	if (!n || typeof n !== 'object') error(400, 'Unverständlich.');
	return n as Record<string, unknown>;
}

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	const { name } = await koerper(request);
	if (name !== null && typeof name !== 'string') error(400, 'Unverständlich.');
	if (!(await fassung_benennen(params.id, params.fassung, name))) error(404, FEHLT);
	return json({ erfolg: true });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	const { version } = await koerper(request);
	if (!Number.isInteger(version)) error(400, 'Unverständlich.');
	try {
		const e = await fassung_zurueckholen(params.id, params.fassung, version as number, locals.benutzer.id);
		if (e.art === 'fehlt') error(404, FEHLT);
		const { version: v, entwurf, dokument, sicherungen } = e.stand;
		return json({ version: v, entwurf, dokument, sicherungen }, { status: e.art === 'veraltet' ? 409 : 200, headers: { 'cache-control': 'no-store' } });
	} catch (f) {
		if (f instanceof DokumentFehler) return json({ fehler: f.message }, { status: 400 });
		throw f;
	}
};
