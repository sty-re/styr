/**
 * „Was ist verbraucht?“ nach dem Kochen: öffnen, abbuchen, zurücknehmen
 * (lib/server/verbrauch.ts). Benutzt vom Blatt VerbrauchBlatt.svelte.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { verbrauch_abbuchen, verbrauch_oeffnen, verbrauch_zurueck } from '#lib/server/verbrauch';
import { ist_uuid } from '#lib/uuid';

/** Mehr Zeilen hat kein Rezept. */
const HOECHSTENS = 200;

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	if (!ist_uuid(params.id)) error(404, 'Dieses Rezept gibt es nicht.');
	// Nur JSON: Ein fremdes Formular kann das nicht schicken (CSRF).
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Nur JSON.');
	const n = await request.json().catch(() => null);
	if (!n || typeof n !== 'object' || Array.isArray(n)) error(400, 'Unverständlich.');

	const ich = locals.benutzer.id;
	if (n.art === 'oeffnen') {
		const portionen = Number.isInteger(n.portionen) && n.portionen >= 1 && n.portionen <= 99 ? n.portionen : null;
		return json(await verbrauch_oeffnen(params.id, ich, n.neu === true, Date.now(), portionen));
	}

	if (typeof n.id !== 'string' || !ist_uuid(n.id)) error(400, 'Unverständlich.');
	if (n.art === 'abbuchen') {
		const posten = (Array.isArray(n.posten) ? n.posten : [])
			.slice(0, HOECHSTENS)
			.filter(
				(p: any) =>
					typeof p?.lebensmittelId === 'string' && typeof p.einheit === 'string' && Number.isFinite(p.menge)
			);
		const leer = (Array.isArray(n.leer) ? n.leer : []).slice(0, HOECHSTENS).filter((x: unknown) => typeof x === 'string');
		return json(await verbrauch_abbuchen(params.id, n.id, ich, posten, leer));
	}
	if (n.art === 'zurueck') return json({ ging: await verbrauch_zurueck(params.id, n.id) });
	error(400, 'Unverständlich.');
};
