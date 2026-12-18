import { fail, redirect } from '@sveltejs/kit';
import { asc, count, eq, sql } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { rezept, rezeptBild, rezeptZutat } from '#lib/server/db/schema';
import { name_aufraeumen } from '#lib/eingabe';
import { kochbare_rezepte } from '#lib/server/kochbar';
import { rezepte_mit_gedaechtnis } from '#lib/server/gedaechtnis';
import { abschnitte_bilden, zu_lesen } from '#lib/rezept_uebersicht';
import { heute_als_text } from '#lib/termine';
import { ImportFehler, ist_adresse, rezept_uebernehmen } from '#lib/server/rezept_import';
import { melden } from '#lib/server/live';

export const load: PageServerLoad = async ({ cookies }) => {
	// Die Bilder selbst bleiben aussen vor – die Liste braucht nur zu
	// wissen, ob es eins gibt, und holt es dann ueber /rezepte/<id>/bild.
	// Sonst laegen bei zwanzig Rezepten ein paar Megabyte in der
	// Seitenantwort.
	const liste = await db
		.select({
			id: rezept.id,
			titel: rezept.titel,
			zutaten: count(rezeptZutat.id),
			hatBild: sql<boolean>`${rezeptBild.id} is not null`
		})
		.from(rezept)
		.leftJoin(rezeptZutat, eq(rezeptZutat.rezeptId, rezept.id))
		.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
		.groupBy(rezept.id, rezeptBild.id)
		.orderBy(asc(rezept.titel));

	// Gedächtnis (2026-12-04): wann zuletzt im Plan, wann wieder.
	const heute = heute_als_text();
	const gedaechtnis = new Map((await rezepte_mit_gedaechtnis(heute)).map((g) => [g.id, g]));
	const rezepte = liste.map((r) => ({
		...r,
		zuletzt: gedaechtnis.get(r.id)?.zuletzt ?? null,
		demnaechst: gedaechtnis.get(r.id)?.demnaechst ?? null
	}));

	// "Was kann ich mit dem kochen, was da ist?" – machbar ist, wo alles im
	// Vorrat liegt; "fast" heisst: hoechstens zwei Zutaten fehlen.
	const abschnitte = abschnitte_bilden(await kochbare_rezepte(), rezepte, heute);

	// Was davon eingeklappt ist, merkt sich jedes Gerät, +page.svelte.
	const zu = zu_lesen(cookies.get('styr_vorrat_zu'));

	return { rezepte, abschnitte, heute, zu };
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
			if (ergebnis.neu) melden('rezepte');
			redirect(303, `/rezepte/${ergebnis.id}${ergebnis.neu ? '?neu=import' : ''}`);
		}

		const titel = name_aufraeumen(roh);
		if (!titel) return fail(400, { fehler: 'Bitte einen Namen eintragen.' });
		if (titel.length > 120) return fail(400, { fehler: 'Das ist zu lang.' });

		const [angelegt] = await db
			.insert(rezept)
			.values({ titel, angelegtVon: locals.benutzer?.id })
			.returning({ id: rezept.id });
		melden('rezepte');

		// Direkt hinein: Ein Rezept ohne Zutaten ist noch kein Rezept,
		// und der naechste Griff ist immer "Was brauche ich?".
		redirect(303, `/rezepte/${angelegt.id}`);
	}
};
