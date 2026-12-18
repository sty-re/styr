/**
 * Lebenszeichen der Scanstation (2026-12-06, styr-intern #75, lib/lebenszeichen.ts).
 *
 * Die eigentliche Arbeit macht der Hook: Er trägt bei diesem Aufruf
 * „zuletzt gesehen“ an der Station nach. Hier steht nur die Antwort,
 * mit der die Station eine neue Fassung erkennt.
 */
import { error, json } from '@sveltejs/kit';
import { stationen_an } from '#lib/server/station_geraet';
import { version } from '$app/env';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
	if (!stationen_an()) error(404, 'Scanstationen sind ausgeschaltet (STATIONEN).');
	return json(
		{ fassung: version, station: locals.station?.name ?? null },
		{ headers: { 'cache-control': 'no-store' } }
	);
};
