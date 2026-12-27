/**
 * Rund ums Anklopfen, für die Oberfläche (lib/server/klopfen.ts):
 * `?gaeste` – wer klopft gerade? (components/Klopft.svelte)
 * `?app=pleje` – wie steht es um das eigene Klopfen? (components/Anklopfen.svelte)
 * ohne beides – wer antwortet nebenan? (Einstellungen › Verbindungen)
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { gaeste, gefunden, ist_partner, lage } from '#lib/server/klopfen';

export const GET: RequestHandler = async ({ url }) => {
	const q = url.searchParams;
	const app = q.get('app');
	const d = q.has('gaeste') ? { gaeste: await gaeste() } : ist_partner(app) ? await lage(app) : { gefunden: await gefunden() };
	return json(d, { headers: { 'cache-control': 'no-store' } });
};
