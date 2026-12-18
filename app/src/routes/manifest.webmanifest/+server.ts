/**
 * Web-App-Manifest – dynamisch ausgeliefert, damit `start_url`, `scope`
 * und `icons` hinter Home Assistant Ingress den Laufzeit-Präfix
 * (`X-Ingress-Path`) tragen und im Normalbetrieb exakt `/` bleiben.
 */
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
	const basis = locals.ingressPfad ?? '';
	const mit = (p: string) => (basis ? `${basis}${p}` : p);
	const manifest = {
		name: 'Styr',
		short_name: 'Styr',
		description: 'Einkaufsliste, Vorrat, Rezepte und Essensplan für den Haushalt',
		lang: 'de',
		start_url: mit('/'),
		scope: mit('/'),
		display: 'standalone',
		orientation: 'any',
		background_color: '#f2f2f7',
		theme_color: '#f2f2f7',
		icons: [
			{ src: mit('/symbol-180.png'), sizes: '180x180', type: 'image/png' },
			{ src: mit('/symbol-192.png'), sizes: '192x192', type: 'image/png' },
			{ src: mit('/symbol-512.png'), sizes: '512x512', type: 'image/png' },
			{
				src: mit('/symbol-512-maskable.png'),
				sizes: '512x512',
				type: 'image/png',
				purpose: 'maskable'
			}
		]
	};
	return new Response(JSON.stringify(manifest, null, 2), {
		headers: {
			'content-type': 'application/manifest+json; charset=utf-8',
			'cache-control': 'no-cache'
		}
	});
};
