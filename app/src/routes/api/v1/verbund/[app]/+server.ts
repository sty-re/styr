/** DELETE /api/v1/verbund/pleje – trennt und sagt Pleje Bescheid, außer es hat selbst getrennt. Mit `kvit` endet der Schlüssel, mit dem Kvit hereinkommt. */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { kvit_trennen } from '#lib/server/kvit';
import { trennen } from '#lib/server/verbund';

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (params.app === 'kvit') {
		await kvit_trennen();
		return json({ app: 'kvit', getrennt: true });
	}
	if (params.app !== 'pleje') return json({ fehler: 'Diese Verbindung gibt es nicht.' }, { status: 404 });
	await trennen(locals.apiSchluessel ?? null);
	return json({ app: 'pleje', getrennt: true });
};
