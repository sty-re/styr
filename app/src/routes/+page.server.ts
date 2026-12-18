import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/**
 * Styr öffnet mit dem Überblick über den Tag (2026-12-06, Entwurf
 * „C2 · Kacheln als Startseite“). Bis dahin war es die Einkaufsliste.
 */
export const load: PageServerLoad = async () => {
	redirect(307, '/heute');
};
