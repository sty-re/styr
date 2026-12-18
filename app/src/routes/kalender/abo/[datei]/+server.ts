import type { RequestHandler } from './$types';
import { abo_datei_gilt, abo_termine, ics_bauen } from '#lib/server/kalender_abo';

/**
 * Das Kalender-Abo als ICS (lib/server/kalender_abo.ts). Ohne Sitzung
 * erreichbar, der Token im Dateinamen ist der Schutz. Unbekannt oder
 * beendet: 404, ohne zu verraten, ob es die Adresse einmal gab.
 * Wer abholt, steht im Log (ohne Token) – hilft, wenn ein Abo leer bleibt.
 */
export const GET: RequestHandler = async ({ params, url, request }) => {
	const gilt = await abo_datei_gilt(params.datei);
	console.log(`[abo] ${gilt ? 200 : 404} ${request.headers.get('user-agent')?.slice(0, 120) ?? '-'}`);
	if (!gilt) return new Response('nicht gefunden\n', { status: 404, headers: { 'content-type': 'text/plain' } });
	return new Response(ics_bauen(await abo_termine(), { origin: url.origin }), {
		headers: {
			'content-type': 'text/calendar; charset=utf-8',
			'content-disposition': 'inline; filename="styr.ics"',
			'cache-control': 'private, no-store',
			'x-robots-tag': 'noindex'
		}
	});
};
