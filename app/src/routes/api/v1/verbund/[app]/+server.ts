/** DELETE /api/v1/verbund/pleje – trennt und sagt Pleje Bescheid, außer es hat selbst getrennt. Mit `kvit` endet der Schlüssel, mit dem Kvit hereinkommt. */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { getrennt_mit_klopfschluessel } from '#lib/server/klopfen';
import { kvit_trennen } from '#lib/server/kvit';
import { trennen } from '#lib/server/verbund';

export const DELETE: RequestHandler = async ({ params, locals }) => {
	// Der Schlüssel vom Klopfen gehört Pleje, Kvit trennt er nicht.
	const zugang = v1_zugang(locals, { klopfen: params.app === 'pleje' });
	if (!zugang.ok) return zugang.antwort;
	if (params.app === 'kvit') {
		await kvit_trennen();
		return json({ app: 'kvit', getrennt: true });
	}
	if (params.app !== 'pleje') return json({ fehler: 'Diese Verbindung gibt es nicht.' }, { status: 404 });
	const mit = locals.apiSchluessel ?? null;
	if (mit && locals.apiBereich === 'klopfen') await getrennt_mit_klopfschluessel('pleje', mit.id);
	else await trennen(mit);
	return json({ app: 'pleje', getrennt: true });
};
