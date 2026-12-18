/** POST /api/v1/liste/aufraeumen – entfernt alle abgehakten Posten. */
import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { einkaufsposten } from '#lib/server/db/schema';
import { v1_zugang } from '#lib/server/api_v1';
import { liste_geaendert } from '#lib/server/live';

export const POST: RequestHandler = async ({ locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const geloescht = await db
		.delete(einkaufsposten)
		.where(eq(einkaufsposten.erledigt, true))
		.returning({ id: einkaufsposten.id });
	if (geloescht.length > 0) liste_geaendert();

	return json({ geloescht: geloescht.length });
};
