/**
 * Eine Scanstation koppeln (2026-12-06, styr-intern #74). Offen ohne Anmeldung
 * (hooks.server.ts): Das Gerät hat hier noch nichts außer dem Code.
 *
 * - `?code=…` in der Adresse: so öffnet der Kiosk die Seite einmal, der
 *   Code kommt aus Styr › Einstellungen › Scanstationen.
 * - Formular: abgetippt, oder vom Scanner, der den Strichcode in das
 *   Feld tippt und mit Enter abschickt.
 *
 * Danach trägt das Gerät das Cookie und landet auf der Station. Ein
 * schon gekoppeltes Gerät ohne Code geht gleich dorthin, so kann der
 * Kiosk immer diese Adresse öffnen.
 */
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { koppeln, STATION_COOKIE, stationen_an, stations_cookie_optionen } from '#lib/server/station_geraet';

const FALSCH = 'Dieser Code gilt nicht. Er gilt einmal und zehn Minuten lang – in Styr einen neuen erzeugen.';

const AUS = 'Scanstationen sind in diesem Styr ausgeschaltet (STATIONEN).';

export const load: PageServerLoad = async ({ url, cookies, locals }) => {
	if (!stationen_an()) error(404, AUS);
	const code = url.searchParams.get('code');
	if (code) {
		const k = await koppeln(code);
		if (!k) return { fehler: FALSCH, gekoppelt: false };
		cookies.set(STATION_COOKIE, k.schluessel, stations_cookie_optionen(url));
		redirect(303, '/vorrat/station');
	}
	if (locals.station) redirect(303, '/vorrat/station');
	return { fehler: null, gekoppelt: false };
};

export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
		if (!stationen_an()) error(404, AUS);
		const code = String((await request.formData()).get('code') ?? '');
		const k = await koppeln(code);
		if (!k) return fail(400, { fehler: FALSCH });
		cookies.set(STATION_COOKIE, k.schluessel, stations_cookie_optionen(url));
		redirect(303, '/vorrat/station');
	}
};
