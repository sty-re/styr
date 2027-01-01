/**
 * GET /api/v1/heute – Tagesüberblick für Home Assistant:
 * heutiges Essen, fehlende Zutaten dafür, offene Listenposten,
 * Nachschubbedarf im Vorrat, bald ablaufende Lebensmittel und aktives Kochen.
 */
import { ueberblick } from '#lib/server/ha_freigaben';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { MAX_ABLAUF_TAGE, tagesueberblick } from '#lib/server/tagesueberblick';

export const GET: RequestHandler = async ({ locals, url }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const roh = url?.searchParams.get('tage')?.trim() ?? '';
	if (roh !== '' && (!/^\d+$/.test(roh) || Number(roh) > MAX_ABLAUF_TAGE)) {
		return json({ fehler: '„tage“ muss eine ganze Zahl zwischen 0 und 365 sein.' }, { status: 400 });
	}
	const tag = await tagesueberblick(roh === '' ? undefined : Number(roh));
	return json(locals.haFreigaben ? ueberblick(tag, locals.haFreigaben) : tag);
};
