import { asc, eq, sql } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { rezept } from '#lib/server/db/schema';
import { kochbare_rezepte } from '#lib/server/kochbar';
import { entwurf_wege } from '#lib/server/aufnahme';
import { alle_entfalten } from '#lib/server/rezept_entfalten';
import { rezepte_mit_gedaechtnis } from '#lib/server/gedaechtnis';
import { abschnitte_bilden, zu_lesen } from '#lib/rezept_uebersicht';
import { heute_als_text } from '#lib/termine';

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
			hatBild: sql<boolean>`${rezept.bildId} is not null`
		})
		.from(rezept)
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
