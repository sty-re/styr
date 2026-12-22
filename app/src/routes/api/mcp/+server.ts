/**
 * POST /api/mcp – MCP-Server für Assistenten (lib/server/mcp.ts,
 * docs/mcp-cli.md). Ein Werkzeug je Befehl, so viele, wie der Schlüssel
 * darf; `?bereiche=liste,rezepte` engt weiter ein.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { zugriff_lesen } from '#lib/server/befehle';
import { Fachfehler } from '#lib/server/fehler';
import { bereiche_lesen, mcp_beantworten } from '#lib/server/mcp';

const abgelehnt = (status: number, message: string, headers: Record<string, string> = {}) =>
	json({ jsonrpc: '2.0', error: { code: -32600, message } }, { status, headers });

export const POST: RequestHandler = async ({ request, locals, url }) => {
	// Schutz vor DNS-Rebinding: Eine Webseite schickt immer einen Origin, ein MCP-Client meist keinen.
	const origin = request.headers.get('origin');
	if (origin !== null && origin !== url.origin) return abgelehnt(403, 'Diese Herkunft ist nicht erlaubt.');
	try {
		const z = zugriff_lesen(locals, url);
		const a = await mcp_beantworten(await request.text(), request.headers, z, bereiche_lesen(url));
		if (a.koerper === undefined) return new Response(null, { status: a.status });
		return json(a.koerper, { status: a.status, headers: { 'cache-control': 'no-store' } });
	} catch (f) {
		if (!(f instanceof Fachfehler)) throw f;
		return abgelehnt(f.status, f.message, f.status === 401 ? { 'www-authenticate': 'Bearer' } : {});
	}
};
