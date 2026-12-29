/**
 * DELETE /api/v1/verbund/pleje – trennt und sagt Pleje Bescheid, außer es hat selbst getrennt. `x-instanz` nennt,
 * welches Pleje sich abmeldet, sonst träfe es auch die Verbindung eines anderen.
 * DELETE /api/v1/verbund/kvit – dasselbe mit Kvit. Der Schlüssel, mit dem es hereinkommt, endet mit.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { getrennt_mit_klopfschluessel, ist_partner } from '#lib/server/klopfen';
import { kvit_trennen } from '#lib/server/kvit';
import { trennen } from '#lib/server/verbund';

export const DELETE: RequestHandler = async ({ params: { app }, locals, request }) => {
	const zugang = v1_zugang(locals, { verbund: true });
	if (!zugang.ok) return zugang.antwort;
	if (!ist_partner(app)) return json({ fehler: 'Diese Verbindung gibt es nicht.' }, { status: 404 });
	const mit = locals.apiSchluessel ?? null;
	if (mit?.fuer && mit.fuer !== app) return json({ fehler: 'Dieser Schlüssel gehört einer anderen App.' }, { status: 403 });
	if (mit && locals.apiBereich === 'klopfen') await getrennt_mit_klopfschluessel(app, mit.id);
	else await (app === 'kvit' ? kvit_trennen(mit) : trennen(mit, undefined, request?.headers.get('x-instanz')));
	return json({ app, getrennt: true });
};
