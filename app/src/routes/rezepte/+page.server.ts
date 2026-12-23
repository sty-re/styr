import { fail, redirect } from '@sveltejs/kit';
import { asc, eq, sql } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { rezept, rezeptBild } from '#lib/server/db/schema';
import { name_aufraeumen } from '#lib/eingabe';
import { neues_dokument } from '#lib/rezept_dokument';
import { kochbare_rezepte } from '#lib/server/kochbar';
import { entwurf_wege } from '#lib/server/aufnahme';
import { rezept_anlegen } from '#lib/server/rezept_dokument';
import { alle_entfalten } from '#lib/server/rezept_entfalten';
import { rezepte_mit_gedaechtnis } from '#lib/server/gedaechtnis';
import { abschnitte_bilden, zu_lesen } from '#lib/rezept_uebersicht';
import { heute_als_text } from '#lib/termine';
import { ImportFehler, ist_adresse, rezept_uebernehmen } from '#lib/server/rezept_import';

export const load: PageServerLoad = async ({ cookies }) => {
	// Die Bilder selbst bleiben aussen vor – die Liste braucht nur zu
	// wissen, ob es eins gibt, und holt es dann ueber /rezepte/<id>/bild.
	// Sonst laegen bei zwanzig Rezepten ein paar Megabyte in der
	// Seitenantwort.
	const liste = await db
		.select({
			id: rezept.id,
			titel: rezept.titel,
			entwurf: rezept.entwurf,
			hatBild: sql<boolean>`${rezeptBild.id} is not null`
		})
		.from(rezept)
		.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
		.orderBy(asc(rezept.titel));

	// Gedächtnis (2026-12-04): wann zuletzt im Plan, wann wieder.
	const heute = heute_als_text();
	const gedaechtnis = new Map((await rezepte_mit_gedaechtnis(heute)).map((g) => [g.id, g]));
	const entfaltet = await alle_entfalten();
	const rezepte = liste.filter((r) => !r.entwurf).map((r) => ({
		...r,
		zutaten: entfaltet.get(r.id)?.liste.length ?? 0,
		zuletzt: gedaechtnis.get(r.id)?.zuletzt ?? null,
		demnaechst: gedaechtnis.get(r.id)?.demnaechst ?? null
	}));

	// "Was kann ich mit dem kochen, was da ist?" – machbar ist, wo alles im
	// Vorrat liegt; "fast" heisst: hoechstens zwei Zutaten fehlen.
	const abschnitte = abschnitte_bilden(await kochbare_rezepte(), rezepte, heute);

	// Was davon eingeklappt ist, merkt sich jedes Gerät, +page.svelte.
	const zu = zu_lesen(cookies.get('styr_vorrat_zu'));

	return { rezepte, entwuerfe: await entwurf_wege(liste.filter((r) => r.entwurf)), abschnitte, heute, zu };
};

export const actions: Actions = {
	/**
	 * Anlegen mit nichts als einem Namen – alles Weitere steht auf der
	 * Seite des Rezepts. Dasselbe Muster wie in Liste und Vorrat: ein
	 * Feld, ein Griff.
	 */
	anlegen: async ({ request, locals }) => {
		const daten = await request.formData();
		const roh = String(daten.get('titel') ?? '').trim();

		// Eine Adresse statt eines Namens: Rezept von der Webseite
		// übernehmen (lib/server/rezept_import.ts).
		const adresse = roh.length <= 2000 ? ist_adresse(roh) : null;
		if (adresse) {
			let ergebnis;
			try {
				ergebnis = await rezept_uebernehmen(adresse, locals.benutzer?.id);
			} catch (f) {
				if (!(f instanceof ImportFehler)) console.error('[rezeptimport]', adresse.hostname, f);
				return fail(400, {
					fehler: f instanceof ImportFehler ? f.message : 'Das Rezept ließ sich nicht übernehmen.',
					eingabe: roh
				});
			}
			console.log(`[rezeptimport] ${adresse.hostname} ${ergebnis.neu ? 'neu' : 'schon da'}`);
			redirect(303, `/rezepte/${ergebnis.id}${ergebnis.neu ? '?neu=import' : ''}`);
		}

		const titel = name_aufraeumen(roh);
		if (!titel) return fail(400, { fehler: 'Bitte einen Namen eintragen.' });
		if (titel.length > 120) return fail(400, { fehler: 'Das ist zu lang.' });

		const id = await rezept_anlegen(neues_dokument(titel), { wer: locals.benutzer?.id ?? null });

		// Direkt hinein: Ein Rezept ohne Zutaten ist noch kein Rezept,
		// und der naechste Griff ist immer "Was brauche ich?".
		redirect(303, `/rezepte/${id}`);
	}
};
