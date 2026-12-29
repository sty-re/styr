import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { ist_uuid } from '#lib/uuid';
import {
	koppelangaben,
	station_anlegen,
	station_entfernen,
	stationen_zeigen,
	StationsFehler,
	stationen_an
} from '#lib/server/station_geraet';
import { direkte_adresse } from '#lib/server/ingress';
import { erster_ort, lagerorte_lesen } from '#lib/server/lagerorte';

/**
 * Scanstationen (2026-12-06, styr-intern #74): anlegen, koppeln, entfernen
 * (lib/server/station_geraet.ts). Jede angemeldete Person darf das –
 * eine Station gehört dem Haushalt.
 */
export const load: PageServerLoad = async ({ url, locals }) => {
	if (!stationen_an()) redirect(303, '/einstellungen');
	return {
		orte: await lagerorte_lesen(),
		stationen: await stationen_zeigen(),
		ohne_adresse: !direkte_adresse(url.origin, locals.ingressPfad)
	};
};

export const actions: Actions = {
	anlegen: async ({ request, locals }) => {
		if (!stationen_an()) return fail(404, { fehler: 'Scanstationen sind ausgeschaltet (STATIONEN).' });
		if (!locals.benutzer) return fail(401);
		const d = await request.formData();
		try {
			await station_anlegen(String(d.get('name') ?? ''), String(d.get('ort') || (await erster_ort())), locals.benutzer.id);
		} catch (f) {
			if (f instanceof StationsFehler) return fail(400, { fehler: f.message });
			throw f;
		}
		return { angelegt: true };
	},

	/** Der Code kommt genau einmal zurück, gespeichert ist nur sein Hash. */
	koppeln: async ({ request, locals, url }) => {
		if (!stationen_an()) return fail(404, { fehler: 'Scanstationen sind ausgeschaltet (STATIONEN).' });
		if (!locals.benutzer) return fail(401);
		const id = String((await request.formData()).get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);
		try {
			return { koppeln: await koppelangaben(id, direkte_adresse(url.origin, locals.ingressPfad)) };
		} catch (f) {
			if (f instanceof StationsFehler) return fail(404, { fehler: f.message });
			throw f;
		}
	},

	entfernen: async ({ request, locals }) => {
		if (!stationen_an()) return fail(404, { fehler: 'Scanstationen sind ausgeschaltet (STATIONEN).' });
		if (!locals.benutzer) return fail(401);
		const id = String((await request.formData()).get('id') ?? '');
		if (!ist_uuid(id) || !(await station_entfernen(id))) return fail(404);
		return { entfernt: true };
	}
};
