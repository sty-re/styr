import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	lagerort_anlegen,
	lagerort_entfernen,
	lagerort_umbenennen,
	lagerort_vorauswahl,
	LagerortFehler,
	lagerorte_lesen,
	lagerorte_ordnen,
	lagerorte_zaehlen
} from '#lib/server/lagerorte';

/**
 * Lagerorte (2026-12-18): anlegen, umbenennen, ordnen, Vorauswahl,
 * entfernen (lib/server/lagerorte.ts). Jede angemeldete Person darf das –
 * die Orte gehören dem Haushalt.
 */
export const load: PageServerLoad = async () => ({
	orte: await lagerorte_lesen(),
	/** Sachen mit Bestand je Ort. */
	anzahl: await lagerorte_zaehlen()
});

/** Führt eine Änderung aus; ein `LagerortFehler` wird zur Meldung unter der Liste. */
async function tun(locals: App.Locals, f: () => Promise<unknown>) {
	if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
	try {
		await f();
	} catch (e) {
		if (e instanceof LagerortFehler) return fail(400, { fehler: e.message, belegt: e.belegt });
		throw e;
	}
	return { erfolg: true };
}

const feld = (d: FormData, n: string) => String(d.get(n) ?? '');

export const actions: Actions = {
	anlegen: async ({ request, locals }) => {
		const d = await request.formData();
		return tun(locals, () => lagerort_anlegen(feld(d, 'name')));
	},
	umbenennen: async ({ request, locals }) => {
		const d = await request.formData();
		return tun(locals, () => lagerort_umbenennen(feld(d, 'schluessel'), feld(d, 'name')));
	},
	ordnen: async ({ request, locals }) => {
		const d = await request.formData();
		return tun(locals, () => lagerorte_ordnen(feld(d, 'reihe').split(',').filter(Boolean)));
	},
	vorauswahl: async ({ request, locals }) => {
		const d = await request.formData();
		return tun(locals, () => lagerort_vorauswahl(feld(d, 'schluessel')));
	},
	entfernen: async ({ request, locals }) => {
		const d = await request.formData();
		const schluessel = feld(d, 'schluessel');
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		try {
			await lagerort_entfernen(schluessel, feld(d, 'ziel') || null);
		} catch (e) {
			if (!(e instanceof LagerortFehler)) throw e;
			// Liegt doch etwas darin (oder zeigt ein Code darauf): Die Seite fragt nach dem Ziel.
			if (e.belegt) return fail(409, { fehler: e.message, belegt: e.belegt, ziel_fuer: schluessel });
			return fail(400, { fehler: e.message });
		}
		return { erfolg: true };
	}
};
