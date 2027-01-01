import { auswahl } from '#lib/ha_freigaben';
import { sichern } from '#lib/server/ha_freigaben';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { direkte_adresse } from '#lib/server/ingress';
import { als_fail } from '#lib/server/fehler';
import {
	HOECHSTENS,
	ist_api_bereich,
	schluessel_ausstellen,
	schluessel_von,
	schluessel_widerrufen,
	system_schluessel_liste,
	type ApiBereich
} from '#lib/server/api_schluessel';

/**
 * Kurzbefehle, Sprachassistenten und Home Assistant: eigene Schlüssel für
 * `/api/liste` (Bereich `liste`), `/api/v1/` (`haushalt`) oder alles, was die
 * Person selbst darf (`alles`), anlegen und widerrufen (lib/server/api_schluessel.ts).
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
			bereich: s.bereich === 'kassenbon' || ist_api_bereich(s.bereich) ? s.bereich : 'liste',
			angelegtAm: s.angelegtAm.toISOString(),
			zuletztBenutztAm: s.zuletztBenutztAm?.toISOString() ?? null
		}));
	const direkt = direkte_adresse(url.origin, locals.ingressPfad);
	return {
		schluessel: formatieren(schluessel),
		systemSchluessel: formatieren(systemSchluessel),
		direkt,
		adresse: direkt ? `${direkt}/api/liste` : null,
		hoechstens: HOECHSTENS
	};
};

export const actions: Actions = {
	/** Der Klartext kommt genau einmal zurück und steht danach nirgends mehr. */
	anlegen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const daten = await request.formData();
		const bereich_roh = String(daten.get('bereich') ?? 'liste').trim();
		const bereich: ApiBereich = ist_api_bereich(bereich_roh) ? bereich_roh : 'liste';
		try {
			const { name, klartext } = await schluessel_ausstellen(locals.benutzer.id, String(daten.get('name') ?? ''), bereich, null, bereich === 'haushalt' && daten.get('home_assistant') === 'ja' ? auswahl(daten) : undefined);
			return { neu: { name, klartext, bereich } };
		} catch (f) {
			return als_fail(f);
		}
	},

	freigaben: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const d = await request.formData();
		try {
			await sichern(String(d.get('id')), locals.benutzer.id, String(d.get('vorher')), auswahl(d));
			return { gesichert: true };
		} catch (f) {
			return als_fail(f);
		}
	},

	widerrufen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const id = String((await request.formData()).get('id') ?? '');
		if (!(await schluessel_widerrufen(id, locals.benutzer.id))) return fail(404);
		return { widerrufen: true };
	}
};
