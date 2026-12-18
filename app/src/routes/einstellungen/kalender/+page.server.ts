import type { Actions, PageServerLoad } from './$types';
import { abo_beenden, abo_einrichten, abo_erneuern, abo_token, TAGE_ZURUECK } from '#lib/server/kalender_abo';

/** Kalender-Abo des ganzen Haushalts (lib/server/kalender_abo.ts), für alle gleich. */
export const load: PageServerLoad = async ({ url }) => {
	const token = await abo_token();
	const pfad = token ? `${url.host}/kalender/abo/${token}.ics` : null;
	return {
		abo: pfad ? { https: `${url.protocol}//${pfad}`, webcal: `webcal://${pfad}` } : null,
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
