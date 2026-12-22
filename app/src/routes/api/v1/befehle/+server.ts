/**
 * GET /api/v1/befehle – das Verzeichnis der Befehle, die dieser Schlüssel
 * darf, mit Eingabeschema (lib/server/befehle/, docs/mcp-cli.md). Daraus
 * baut die CLI ihre Unterbefehle.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { als_antwort } from '#lib/server/fehler';
import { befehle_fuer, befehl_zeigen, zugriff_lesen } from '#lib/server/befehle';
import { STYR_VERSION } from '#lib/server/haushalt';

export const GET: RequestHandler = ({ locals, url }) => {
	try {
		const z = zugriff_lesen(locals, url);
		return json(
			{
				version: STYR_VERSION,
				bereich: z.bereich,
				person: z.benutzer?.anzeigename ?? null,
				befehle: befehle_fuer(z.bereich).map(befehl_zeigen)
			},
			{ headers: { 'cache-control': 'no-store' } }
		);
	} catch (f) {
		return als_antwort(f);
	}
};
