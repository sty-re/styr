import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { dokument_lesen } from '#lib/server/rezept_dokument';

export const load: PageServerLoad = async ({ params }) => {
	const stand = await dokument_lesen(params.id);
	if (!stand) error(404, 'Dieses Rezept gibt es nicht.');
	return { id: stand.id, titel: stand.dokument.titel || 'Neues Rezept' };
};
