import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	HOECHSTENS,
	ist_api_bereich,
	schluessel_anlegen,
	schluessel_von,
	schluessel_widerrufen,
	system_schluessel_liste,
	type ApiBereich
} from '#lib/server/api_schluessel';

/**
 * Kurzbefehle, Sprachassistenten und Home Assistant: eigene Schlüssel für
 * `/api/liste` (Bereich `liste`) oder die vollständige `/api/v1/` (Bereich
 * `haushalt`) anlegen und widerrufen (lib/server/api_schluessel.ts).
 * Systemschlüssel (z. B. von der Home-Assistant-App) erscheinen getrennt
 * und lassen sich hier ebenfalls widerrufen.
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	const [schluessel, systemSchluessel] = await Promise.all([
		locals.benutzer ? schluessel_von(locals.benutzer.id) : Promise.resolve([]),
		system_schluessel_liste()
	]);
	const formatieren = (liste: typeof schluessel) =>
		liste.map((s) => ({
			...s,
			bereich: ist_api_bereich(s.bereich) ? s.bereich : ('liste' as ApiBereich),
			angelegtAm: s.angelegtAm.toISOString(),
			zuletztBenutztAm: s.zuletztBenutztAm?.toISOString() ?? null
		}));
	return {
		schluessel: formatieren(schluessel),
		systemSchluessel: formatieren(systemSchluessel),
		adresse: `${url.protocol}//${url.host}/api/liste`,
		hoechstens: HOECHSTENS
	};
};

export const actions: Actions = {
	/** Der Klartext kommt genau einmal zurück und steht danach nirgends mehr. */
	anlegen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const daten = await request.formData();
		const name = String(daten.get('name') ?? '').trim() || 'Kurzbefehl';
		if (name.length > 60) return fail(400, { fehler: 'Der Name ist zu lang.' });
		const bereich_roh = String(daten.get('bereich') ?? 'liste').trim();
		const bereich: ApiBereich = ist_api_bereich(bereich_roh) ? bereich_roh : 'liste';
		if ((await schluessel_von(locals.benutzer.id)).length >= HOECHSTENS)
			return fail(400, { fehler: `Mehr als ${HOECHSTENS} Schlüssel braucht es nicht – bitte erst einen widerrufen.` });
		const { klartext } = await schluessel_anlegen(locals.benutzer.id, name, bereich);
		return { neu: { name, klartext, bereich } };
	},

	widerrufen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const id = String((await request.formData()).get('id') ?? '');
		if (!(await schluessel_widerrufen(id, locals.benutzer.id))) return fail(404);
		return { widerrufen: true };
	}
};
