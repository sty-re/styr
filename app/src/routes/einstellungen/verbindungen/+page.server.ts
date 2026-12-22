import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { VerbundFehler, pleje_stand, trennen, verbinden } from '#lib/server/verbund';

/** Verbindungen zu anderen Apps (lib/server/verbund.ts), für den ganzen Haushalt. */
export const load: PageServerLoad = async () => ({ pleje: await pleje_stand() });

export const actions: Actions = {
	/** Prüft Adresse und Schlüssel, sichert nur bei Erfolg und meldet Styr gleich bei Pleje an. */
	verbinden: async ({ request, locals, url }) => {
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		const daten = await request.formData();
		const adresse = String(daten.get('url') ?? '').slice(0, 300);
		try {
			const r = await verbinden({
				url: adresse,
				schluessel: String(daten.get('schluessel') ?? ''),
				// Die Adresse von Ingress gilt nur für diese Sitzung.
				vorschlag: locals.ingressPfad ? null : url.origin
			});
			return { verbunden: true, grund: r.gegenseitig ? null : r.grund };
		} catch (f) {
			if (f instanceof VerbundFehler) return fail(f.status === 422 ? 400 : f.status, { fehler: f.message, url: adresse });
			throw f;
		}
	},

	trennen: async ({ locals }) => {
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		await trennen();
		return { getrennt: true };
	}
};
