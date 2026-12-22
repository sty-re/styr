/** DELETE /api/v1/verbund/pleje – trennt und sagt Pleje Bescheid, außer es hat selbst getrennt. */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { trennen } from '#lib/server/verbund';

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (params.app !== 'pleje') return json({ fehler: 'Diese Verbindung gibt es nicht.' }, { status: 404 });
	await trennen({ schluessel: locals.apiSchluesselId });
	return json({ app: 'pleje', getrennt: true });
};
