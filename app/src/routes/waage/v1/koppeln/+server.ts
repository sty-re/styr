/**
 * Koppeln einer Küchenwaage (docs/waage.md). Der einzige Weg unter
 * `/waage/v1/`, der ohne Schlüssel offen ist; die Bremse steht in
 * hooks.server.ts.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { waage_koppeln } from '#lib/server/waage_geraet';

export const POST: RequestHandler = async ({ request }) => {
	const n = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!n || typeof n !== 'object' || typeof n.code !== 'string') {
		return json({ fehler: 'Der Koppelcode fehlt.' }, { status: 400 });
	}
	const k = await waage_koppeln(n.code, { fassung: n.fassung, geraet: n.geraet, platine: n.platine });
	if (!k) {
		return json(
			{ fehler: 'Dieser Code gilt nicht (mehr). In Styr unter Einstellungen › Waagen einen neuen holen.' },
			{ status: 404 }
		);
	}
	return json(
		{ schluessel: k.schluessel, waage: { id: k.waage.id, name: k.waage.name } },
		{ headers: { 'cache-control': 'no-store' } }
	);
};
