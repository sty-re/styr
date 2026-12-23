/**
 * GET /api/v1/rezepte – Liste aller Rezepte mit ID, Name, Bild-URL
 * (über API-Schlüssel abrufbar), Dauer, Portionen und Kochbarkeitsstand.
 * Entwürfe fehlen.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { rezepte_lesen } from '#lib/server/rezepte';

export const GET: RequestHandler = async ({ locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	return json({ rezepte: await rezepte_lesen() });
};
