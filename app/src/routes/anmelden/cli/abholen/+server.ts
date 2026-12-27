/** POST /anmelden/cli/abholen – 202, solange niemand bestätigt hat, danach genau einmal der Schlüssel. */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { json_objekt } from '#lib/server/api_v1';
import { cli_abholen } from '#lib/server/cli_anmeldung';
import { als_antwort } from '#lib/server/fehler';

export const POST: RequestHandler = async ({ request }) => {
	const k = await json_objekt(request);
	if (!k.ok) return k.antwort;
	try {
		const s = await cli_abholen(typeof k.daten.geheimnis === 'string' ? k.daten.geheimnis : '');
		return json(s ?? { wartet: true }, { status: s ? 200 : 202, headers: { 'cache-control': 'no-store' } });
	} catch (f) {
		return als_antwort(f);
	}
};
