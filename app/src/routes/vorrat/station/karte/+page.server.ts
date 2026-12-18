/**
 * Prüfbogen (styr-intern #85): QR und GS1 DataMatrix entstehen hier auf dem
 * Server, damit die Bibliothek nicht im Browser landet. Schlüssel ist
 * `art|inhalt`, die Seite holt sich damit das passende SVG.
 */
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { stationen_an } from '#lib/server/station_geraet';
import { PRUEF_1D, PRUEF_GS1 } from '#lib/pruefbogen';
import { zweid_zeichnen, type Zweid } from '#lib/server/pruefbogen';

export const load: PageServerLoad = ({ locals }) => {
	if (!stationen_an()) redirect(303, '/vorrat');
	const zweid: Record<string, Zweid> = {};
	for (const zeile of [...PRUEF_1D, ...PRUEF_GS1])
		for (const c of zeile.codes)
			if (c.art === 'qr' || c.art === 'gs1_datamatrix') zweid[`${c.art}|${c.inhalt}`] = zweid_zeichnen(c.art, c.inhalt);
	return { zweid, station: locals.station?.name ?? null };
};
