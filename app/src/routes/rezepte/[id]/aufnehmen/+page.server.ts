import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { aufnahme_sicht, ziel_nach } from '#lib/server/aufnahme';
import { bekannte_lebensmittel } from '#lib/server/lebensmittel';
import { angebot } from '#lib/server/ki_hinweis';
import { gekoppelte_waagen } from '#lib/server/waage_geraet';

export const load: PageServerLoad = async ({ params, depends, locals }) => {
	depends('styr:aufnahme');
	const sicht = await aufnahme_sicht(params.id);
	// Schon zu Ende: dahin, wo das Rezept jetzt steht.
	if (!sicht) redirect(303, `/rezepte/${(await ziel_nach(params.id)) ?? ''}`);
	return {
		sicht,
		bekannte: await bekannte_lebensmittel(),
		waage: (await gekoppelte_waagen()) > 0,
		/** Sprechen und Sätze glätten, null: nicht eingerichtet (docs/ki.md). */
		sprache: locals.benutzer ? await angebot('sprache', locals.benutzer) : null,
		lesen: locals.benutzer ? await angebot('lesen', locals.benutzer) : null
	};
};
