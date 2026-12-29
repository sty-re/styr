import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { push_bereit } from '#lib/server/push';

/**
 * Wer (wieder) angemeldet ist, hat hier nichts verloren.
 *
 * `mitteilungen` (styr-intern #95): Den Satz über Mitteilungen zeigt die Seite nur,
 * wenn der Server sie überhaupt verschicken kann. Ohne VAPID-Schlüssel
 * und in der Seitenleiste von Home Assistant kamen nie welche, dann wäre
 * „kommen nicht mehr an“ falsch.
 */
export const load: PageServerLoad = ({ locals }) => {
	if (locals.benutzer) redirect(303, '/liste');
	return { mitteilungen: push_bereit() && !locals.ingressPfad };
};
