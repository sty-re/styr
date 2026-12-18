/**
 * Welche Firmware Styr für diese Platine bereithält,
 * `GET /waage/v1/firmware/testboard` (Einstellungen › Waagen).
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { firmware_auskunft } from '#lib/server/waage_geraet';

export const GET: RequestHandler = async ({ params }) => {
	const f = await firmware_auskunft(params.platine);
	if (!f) return json({ fehler: 'Styr hält für diese Platine keine Firmware bereit.' }, { status: 404 });
	return json({ fassung: f.fassung, groesse: f.groesse, sha256: f.sha256 }, { headers: { 'cache-control': 'no-store' } });
};
