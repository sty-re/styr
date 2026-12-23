/**
 * „Dieses Rezept gibt es nicht mehr“, so gesagt, dass es niemand
 * verwechseln kann: 410 und das Rezept beim Namen. Nur darauf hin wirft
 * der Editor weg, was noch im Gerät liegt (lib/rezept_leitung.ts). Ein 404
 * könnte auch von einem Proxy kommen oder von einer falschen Adresse.
 */
import { json } from '@sveltejs/kit';

export const rezept_weg = (rezept: string) =>
	json({ art: 'rezept_weg', rezept, fehler: 'Dieses Rezept gibt es nicht mehr.' }, { status: 410, headers: { 'cache-control': 'no-store' } });
