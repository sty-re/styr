/**
 * Einkaufsliste für Kurzbefehle und Sprachassistenten (2026-12-04).
 *
 * Angemeldet wird mit `Authorization: Bearer styr_…` (Schlüssel aus
 * Einstellungen › Kurzbefehle) oder mit der gewöhnlichen Sitzung
 * (hooks.server.ts). Jede Antwort hat ein Feld `text`, das ein
 * Kurzbefehl oder Assistent direkt vorlesen kann.
 *
 * POST  {"eingabe": "Milch, Butter und 2 l Sahne"}
 *   → {"eingetragen": ["Milch", …], "schon_drauf": [], "text": "…"}
 *   Was schon offen auf der Liste steht, kommt nicht doppelt dazu.
 *   Auch `text` statt `eingabe` wird verstanden (Kurzbefehl „Diktieren“).
 *   Bitte als JSON: Formulardaten ohne Origin weist SvelteKit als CSRF ab.
 *
 * GET
 *   → {"offen": [{"name": "Milch", "menge": "2 l", "laden": null}], "anderswo": 0,
 *      "laden": null, "text": "Auf der Einkaufsliste stehen: …"}
 * GET ?laden=edeka (2026-12-04)
 *   Nur, was es dort gibt: Posten ohne Laden und die für EDEKA.
 *   `anderswo` zählt, was nur in einem anderen Laden zu haben ist. Dafür
 *   fragt Home Assistant beim Betreten des Ladens.
 */
import { error, json } from '@sveltejs/kit';
import { asc, desc, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel } from '#lib/server/db/schema';
import { posten_eintragen } from '#lib/server/liste';
import { liste_geaendert } from '#lib/server/live';
import { menge_zeigen } from '#lib/menge';
import { kategorie_rang } from '#lib/kategorien';
import { aufzaehlung_trennen, eingetragen_sagen, liste_sagen } from '#lib/sprache';
import { gilt_fuer, laeden, laden_von } from '#lib/laeden';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.benutzer && !locals.apiSystem) error(401);
	const wunsch = url.searchParams.get('laden');
	const laden = wunsch ? laden_von(wunsch) : undefined;
	if (wunsch && !laden) {
		const bekannt = laeden.map((l) => l.schluessel).join(', ');
		return json({ fehler: `Diesen Laden kennt Styr nicht. Bekannt: ${bekannt}.` }, { status: 400 });
	}
	const zeilen = await db
		.select({
			name: lebensmittel.name,
			freitext: einkaufsposten.freitext,
			menge: einkaufsposten.menge,
			einheit: einkaufsposten.einheit,
			kategorie: lebensmittel.kategorie,
			laden: lebensmittel.laden
		})
		.from(einkaufsposten)
		.leftJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
		.where(eq(einkaufsposten.erledigt, false))
		.orderBy(asc(einkaufsposten.hinzugefuegtAm), desc(einkaufsposten.id));

	// In der Reihenfolge des Ladens, wie auf der Seite.
	const alle = zeilen
		.map((z) => ({
			name: z.name ?? z.freitext ?? 'Ohne Namen',
			// Ohne Zahl nur die Einheit („l“) – das vorzulesen hilft niemandem.
			menge: z.menge === null ? null : menge_zeigen(z.menge, z.einheit),
			laden: z.laden,
			rang: kategorie_rang(z.kategorie ?? 'sonstiges')
		}))
		.sort((a, b) => a.rang - b.rang)
		.map(({ name, menge, laden }) => ({ name, menge, laden }));
	const offen = alle.filter((p) => gilt_fuer(p.laden, laden?.schluessel));

	return json({
		laden: laden ?? null,
		offen,
		anderswo: alle.length - offen.length,
		text: liste_sagen(
			offen.map((p) => p.name),
			laden?.name
		)
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.benutzer && !locals.apiSystem) error(401);

	let roh: unknown;
	try {
		roh = await request.json();
	} catch {
		return json({ fehler: 'Bitte JSON schicken: {"eingabe": "Milch"}' }, { status: 400 });
	}
	const o = (roh ?? {}) as Record<string, unknown>;
	const eingabe = typeof o.eingabe === 'string' ? o.eingabe : typeof o.text === 'string' ? o.text : '';
	if (!eingabe.trim()) return json({ fehler: 'Bitte etwas eintragen.', text: eingetragen_sagen([], []) }, { status: 400 });
	if (eingabe.length > 500) return json({ fehler: 'Das ist zu lang.' }, { status: 400 });

	const neu: string[] = [];
	const schon: string[] = [];
	for (const teil of aufzaehlung_trennen(eingabe)) {
		if (teil.length > 200) continue;
		const r = await posten_eintragen(teil, locals.benutzer?.id, { doppelt: false });
		if (!r) continue;
		(r.schon_drauf ? schon : neu).push(r.name);
	}
	if (neu.length > 0) liste_geaendert();

	console.log(
		`[api] liste +${neu.length} (${schon.length} schon drauf) von ${locals.benutzer?.benutzername ?? locals.apiSystem?.name ?? 'System'}`
	);
	return json({ eingetragen: neu, schon_drauf: schon, text: eingetragen_sagen(neu, schon) });
};
