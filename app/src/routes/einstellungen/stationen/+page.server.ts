import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { ist_uuid } from '#lib/uuid';
import {
	koppelcode_erzeugen,
	KOPPEL_VORSATZ,
	koppelcode_zeigen,
	station_anlegen,
	station_entfernen,
	stationen_lesen,
	StationsFehler,
	stationen_an
} from '#lib/server/station_geraet';
import { erster_ort, lagerorte_lesen } from '#lib/server/lagerorte';

/**
 * Scanstationen (2026-12-06, styr-intern #74): anlegen, koppeln, entfernen
 * (lib/server/station_geraet.ts). Jede angemeldete Person darf das –
 * eine Station gehört dem Haushalt.
 */
export const load: PageServerLoad = async () => {
	if (!stationen_an()) redirect(303, '/einstellungen');
	const jetzt = Date.now();
	return {
		orte: await lagerorte_lesen(),
		stationen: (await stationen_lesen()).map((s) => ({
			id: s.id,
			name: s.name,
			ort: s.ort,
			gekoppelt: s.schluesselHash !== null,
			gekoppeltAm: s.gekoppeltAm?.toISOString() ?? null,
			zuletztGesehen: s.zuletztGesehen?.toISOString() ?? null,
			codeOffen: s.koppelBis !== null && s.koppelBis.getTime() > jetzt
		}))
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
			const { code, bis } = await koppelcode_erzeugen(id);
			return {
				koppeln: {
					id,
					code: koppelcode_zeigen(code),
					strichcode: KOPPEL_VORSATZ + code,
					adresse: `${url.protocol}//${url.host}/station/koppeln?code=${code}`,
					bis: bis.toISOString()
				}
			};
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
