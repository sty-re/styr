/**
 * „Entdecken“ an der Waage: die Rezepte seitenweise, in der Reihenfolge
 * der Rezeptübersicht (lib/server/waage_rezepte.ts). Nur lesen.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rezepte_fuer_waage } from '#lib/server/waage_rezepte';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.waage) error(401, 'Nicht gekoppelt.');
	const zahl = (name: string, standard: number) => {
		const roh = url.searchParams.get(name);
		const n = roh === null || roh === '' ? standard : Number(roh);
		return Number.isInteger(n) && n >= 0 ? n : null;
	};
	const ab = zahl('ab', 0);
	const anzahl = zahl('anzahl', 20);
	if (ab === null || anzahl === null) {
		return json({ fehler: 'ab und anzahl müssen ganze Zahlen ab 0 sein.' }, { status: 400 });
	}
	return json(await rezepte_fuer_waage(ab, anzahl), { headers: { 'cache-control': 'no-store' } });
};
