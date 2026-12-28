/**
 * Rund ums Anklopfen, für die Oberfläche (lib/server/klopfen.ts):
 * `?gaeste` – wer klopft gerade? (components/Klopft.svelte)
 * `?app=pleje` oder `kvit` – wie steht es um das eigene Klopfen? (components/Anklopfen.svelte)
 * ohne beides – wer antwortet nebenan, und wer ist schon verbunden? (Einstellungen › Verbindungen)
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { gaeste, gefunden, ist_partner, lage } from '#lib/server/klopfen';
import { hier } from '#lib/server/klopfen_hier';

const verbunden = async () => (await Promise.all(hier.partner.map(async (app) => ((await hier.verbindung(app)) ? [app] : [])))).flat();

export const GET: RequestHandler = async ({ url }) => {
	const q = url.searchParams;
	const app = q.get('app');
	const d = q.has('gaeste') ? { gaeste: await gaeste() } : ist_partner(app) ? await lage(app) : { gefunden: await gefunden(), verbunden: await verbunden() };
	return json(d, { headers: { 'cache-control': 'no-store' } });
};
