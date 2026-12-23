import type { Actions, PageServerLoad } from './$types';
import { abo_adressen, abo_beenden, abo_einrichten, abo_erneuern, TAGE_ZURUECK } from '#lib/server/kalender_abo';

/** Kalender-Abo des ganzen Haushalts (lib/server/kalender_abo.ts), für alle gleich. */
export const load: PageServerLoad = async ({ url }) => {
	return {
		abo: await abo_adressen(url),
		tage_zurueck: TAGE_ZURUECK
	};
};

/**
 * "Einrichten" behält eine schon geltende Adresse (styr-intern #35), nur
 * "Neue Adresse" (nach Rückfrage) ersetzt sie.
 */
export const actions: Actions = {
	einrichten: async () => {
		await abo_einrichten();
		return { gespeichert: true };
	},
	erneuern: async () => {
		await abo_erneuern();
		return { gespeichert: true };
	},
	beenden: async () => {
		await abo_beenden();
		return { gespeichert: true };
	}
};
