import type { RequestHandler } from './$types';
import { als_text, sammeln } from '#lib/server/metriken';

/** Zahlen über Styr für Prometheus (docs/architektur.md). Verlangt einen Schlüssel (hooks.server.ts). */
export const GET: RequestHandler = async () =>
	new Response(als_text(await sammeln()), {
		headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8', 'cache-control': 'no-store' }
	});
