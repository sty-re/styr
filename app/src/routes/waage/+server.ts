/**
 * Was die Telefone von der Waage zeigen: Gewicht, Auftrag, Angebot
 * (lib/server/waage.ts). Mit der Sitzung wie jede Seite; die Waage selbst
 * spricht nur unter `/waage/v1/`. Geholt wird nach dem Signal `waage`
 * auf `/live`.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { waage_sicht } from '#lib/server/waage';
import { waagen_an } from '#lib/server/waage_geraet';

export const GET: RequestHandler = ({ locals }) => {
	if (!locals.benutzer) error(401, 'Bitte anmelden.');
	if (!waagen_an()) error(404, 'Küchenwaagen sind ausgeschaltet (WAAGEN).');
	return json(waage_sicht(), { headers: { 'cache-control': 'no-store' } });
};
