import type { PageServerLoad } from './$types';
import { aufnahmen_lesen } from '#lib/server/aufnahme';

const HEUTE_MS = 12 * 3_600_000;

/** Nimmt schon jemand etwas Neues auf? Dann fragt die Seite, ob man dort einsteigt. */
export const load: PageServerLoad = async ({ url }) => {
	const rezept = url.searchParams.get('rezept');
	const laeuft = rezept ? undefined : (await aufnahmen_lesen()).find((a) => a.art === 'neu' && a.phase === 'laeuft' && !a.leer && Date.now() - a.begonnenAm.getTime() < HEUTE_MS);
	return { rezept, laeuft: laeuft?.rezeptId ?? null };
};
