/**
 * Alle bekannten Codes (2026-12-06). Bis dahin ließ sich ein Code nur im
 * Blatt „Vorrat ändern“ bearbeiten, also nur bei einem Lebensmittel mit
 * Vorratszeile. Falsch angelegte („1 Liter“) waren unerreichbar.
 *
 * Bewusst nicht unter /vorrat/station/: Ein gekoppeltes Stationsgerät darf
 * alles dort (station_darf), diese Seite gehört Personen.
 */
import type { Actions, PageServerLoad } from './$types';
import { code_aktionen, codes_lesen } from '#lib/server/codes';
import { bekannte_lebensmittel } from '#lib/server/lebensmittel';

export const load: PageServerLoad = async () => ({
	codes: await codes_lesen(),
	bekannte: (await bekannte_lebensmittel()).map((l) => l.name)
});

export const actions: Actions = { ...code_aktionen };
