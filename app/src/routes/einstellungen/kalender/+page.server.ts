import type { Actions, PageServerLoad } from './$types';
import { direkte_adresse } from '#lib/server/ingress';
import { abo_adressen, abo_beenden, abo_einrichten, abo_erneuern, abo_token, TAGE_ZURUECK } from '#lib/server/kalender_abo';

/**
 * Kalender-Abo des ganzen Haushalts (lib/server/kalender_abo.ts), für alle gleich.
 * Kennt Styr seine Adresse nicht (`ohne_adresse`), ist `abo` leer, auch wenn es läuft (`an`).
 */
export const load: PageServerLoad = async ({ url, locals }) => {
	const direkt = direkte_adresse(url.origin, locals.ingressPfad);
	return {
		an: (await abo_token()) !== null,
		abo: direkt ? await abo_adressen(new URL(direkt)) : null,
		ohne_adresse: !direkt,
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
