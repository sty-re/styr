/** DELETE /api/v1/verbund/pleje – trennt. Mit einem Schlüssel kommt das von Pleje, dann weiß es das schon. */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { trennen } from '#lib/server/verbund';

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (params.app !== 'pleje') return json({ fehler: 'Diese Verbindung gibt es nicht.' }, { status: 404 });
	await trennen({ von_dort: Boolean(locals.apiBereich) });
	return json({ app: 'pleje', getrennt: true });
};
