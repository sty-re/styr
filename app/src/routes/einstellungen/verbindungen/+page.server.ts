import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer } from '#lib/server/db/schema';
import { VerbundFehler, pleje_stand, trennen, verbinden } from '#lib/server/verbund';

/** Verbindungen zu anderen Apps (lib/server/verbund.ts), für den ganzen Haushalt. */
export const load: PageServerLoad = async ({ locals }) => ({
	pleje: await pleje_stand(),
	pflege_zeigen: locals.benutzer?.pflegeZeigen ?? true
});

export const actions: Actions = {
	/** Prüft Adresse und Schlüssel, sichert nur bei Erfolg und meldet Styr gleich bei Pleje an. */
	verbinden: async ({ request, locals, url }) => {
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		const daten = await request.formData();
		const adresse = String(daten.get('url') ?? '').slice(0, 300);
		try {
			const r = await verbinden(
				{
					url: adresse,
					schluessel: String(daten.get('schluessel') ?? ''),
					// Die Adresse von Ingress gilt nur für diese Sitzung.
					vorschlag: locals.ingressPfad ? null : url.origin
				},
				{ von: locals.benutzer.id }
			);
			return { verbunden: true, grund: r.gegenseitig ? null : r.grund };
		} catch (f) {
			if (f instanceof VerbundFehler) return fail(f.status === 422 ? 400 : f.status, { fehler: f.message, url: adresse });
			throw f;
		}
	},

	/** Kachel auf „Heute“, je Person. */
	kachel: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		const an = (await request.formData()).get('an') === 'an';
		await db.update(benutzer).set({ pflegeZeigen: an }).where(eq(benutzer.id, locals.benutzer.id));
		locals.benutzer.pflegeZeigen = an;
		return { kachel: an };
	},

	trennen: async ({ locals }) => {
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		await trennen();
		return { getrennt: true };
	}
};
