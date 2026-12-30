import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { einladung_widerrufen, einladungen_offen } from '#lib/server/einladung';
import { als_fail } from '#lib/server/fehler';
import { EINLADUNG_HINWEIS } from '#lib/ha_app';
import { direkte_origin_lesen } from '#lib/server/ingress';
import { abo_token } from '#lib/server/kalender_abo';
import { stationen_an, stationen_lesen } from '#lib/server/station_geraet';
import { ist_uuid } from '#lib/uuid';
import { einladungslink, passwortlink, person_entfernen, person_zurueckholen, personen_lesen } from '#lib/server/personen';

/**
 * Personen im Haushalt und Einladungen (lib/server/einladung.ts). Jede
 * angemeldete Person darf einladen und offene Einladungen zurückziehen,
 * wie bei den Scanstationen: Styr gehört dem Haushalt. Ebenso darf sie
 * andere entfernen und zurückholen (styr-intern #94) und für ein lokales Konto einen
 * Link zum neuen Passwort erzeugen (styr-intern #93), lib/server/personen.ts.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const { personen, entfernt } = await personen_lesen();
	const ingressOhneOrigin = Boolean(locals.ingressPfad) && !direkte_origin_lesen();
	return {
		ich: locals.benutzer?.id ?? null,
		ingressOhneOrigin,
		ingressHinweis: ingressOhneOrigin ? EINLADUNG_HINWEIS : null,
		personen,
		entfernt,
		/** Was dem Haushalt gehört und weiterläuft, wenn jemand geht. */
		bleibt: { abo: (await abo_token()) !== null, stationen: stationen_an() && (await stationen_lesen()).length > 0 },
		einladungen: (await einladungen_offen()).map((e) => ({
			id: e.id,
			von: e.von,
			bis: e.laeuftAbAm.toISOString()
		}))
	};
};

export const actions: Actions = {
	/** Der Link kommt genau einmal zurück, gespeichert ist nur sein Hash. */
	einladen: async ({ locals, url }) => {
		if (!locals.benutzer) return fail(401);
		const ingressPfad = locals.ingressPfad ?? '';
		const e = await einladungslink(locals.benutzer.id, url.origin, ingressPfad);
		return 'hinweis' in e ? { ingressHinweis: e.hinweis } : { einladung: e };
	},

	entfernen: async ({ request, locals }) => personen_aktion(request, locals, async (id, ich) => {
		const b = await person_entfernen(id, ich);
		return { entfernt: b.anzeigename };
	}),

	zurueckholen: async ({ request, locals }) => personen_aktion(request, locals, async (id, ich) => {
		const b = await person_zurueckholen(id, ich);
		return { zurueckgeholt: b.anzeigename };
	}),

	/** Wie bei Einladungen: Der Link kommt genau einmal zurück. */
	passwort_link: async ({ request, locals, url }) => personen_aktion(request, locals, async (id, ich) => {
		return { passwort_link: await passwortlink(id, ich, url.origin, locals.ingressPfad ?? '') };
	}),

	widerrufen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const id = String((await request.formData()).get('id') ?? '');
		if (!ist_uuid(id) || !(await einladung_widerrufen(id))) return fail(404, { fehler: 'Diese Einladung gibt es nicht mehr.' });
		return { widerrufen: true };
	}
};

async function personen_aktion<T>(
	request: Request,
	locals: App.Locals,
	tun: (id: string, ich: string) => Promise<T>
) {
	if (!locals.benutzer) return fail(401);
	const id = String((await request.formData()).get('id') ?? '');
	if (!ist_uuid(id)) return fail(404, { fehler: 'Diese Person gibt es nicht.' });
	try {
		return await tun(id, locals.benutzer.id);
	} catch (f) {
		return als_fail(f);
	}
}
