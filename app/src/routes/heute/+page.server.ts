import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { essensplan, rezept } from '#lib/server/db/schema';
import { heute_als_text, tag_in_berlin, tag_verschieben } from '#lib/termine';
import { bedarf_fuer, einkaufsstand, fehlt_noch } from '#lib/server/essensplan';
import { zaehler_namen } from '#lib/server/zaehler';
import { bald_dran } from '#lib/server/rhythmus';
import { wird_gekocht } from '#lib/server/kochen';
import { offene_fragen } from '#lib/server/verbrauch';
import { pflege_heute } from '#lib/server/pflege';

/**
 * Heute (2026-12-06): der Überblick, mit dem Styr öffnet.
 *
 * Nur Kacheln, die in einen Bereich führen – die Seite handelt nicht
 * selbst, sie zeigt, wo es etwas zu tun gibt. Gezählt wird mit denselben
 * Regeln wie in der Seitenleiste (`zaehler()` im Layout); hier kommt nur
 * dazu, was der Zähler nicht weiß: das Essen von heute und den nächsten
 * Tagen, was „Bald wieder dran“ ist und seit 2026-12-13 die Namen zu den
 * Zahlen und das Foto des Rezepts.
 */
const VORSCHAU_TAGE = 3;

export const load: PageServerLoad = async ({ locals }) => {
	const heute = heute_als_text();
	const bis = tag_verschieben(heute, VORSCHAU_TAGE);

	const [eintraege, bedarf, dran, namen, kochen, fragen, pflege] = await Promise.all([
		db
			.select({
				datum: essensplan.datum,
				titel: rezept.titel,
				freitext: essensplan.freitext,
				rezeptId: essensplan.rezeptId,
				hatBild: sql<boolean>`${rezept.bildId} is not null`
			})
			.from(essensplan)
			.leftJoin(rezept, eq(rezept.id, essensplan.rezeptId))
			.where(and(gte(essensplan.datum, heute), lte(essensplan.datum, bis)))
			.orderBy(asc(essensplan.datum), asc(essensplan.position), asc(essensplan.angelegtAm)),
		bedarf_fuer([heute]),
		bald_dran(),
		zaehler_namen(),
		wird_gekocht(),
		offene_fragen(),
		// Wartet höchstens gut eine Sekunde, meist gar nicht.
		locals?.benutzer?.pflegeZeigen === false ? null : pflege_heute()
	]);

	const essen_an = (tag: string) =>
		eintraege
			.filter((e) => e.datum === tag)
			.map((e) => e.titel ?? e.freitext ?? '')
			.filter(Boolean);

	// Fertig gekocht, aber noch nicht abgebucht. Wird es gerade wieder
	// gekocht, zählt das. Läuft nur noch die Uhr, steht beides da.
	const gekocht = fragen.filter((f) => !kochen.some((k) => k.rezeptId === f.rezeptId && k.namen.length > 0));
	const heutige = eintraege.filter((e) => e.datum === heute);

	return {
		heute,
		essen: essen_an(heute),
		/** Rezept, dessen Foto die Kachel zeigt: das erste von heute mit Bild. */
		foto: eintraege.find((e) => e.datum === heute && e.hatBild)?.rezeptId ?? null,
		/** Was für heute fehlt oder nicht reicht – auch, wenn es schon auf der Liste steht. */
		fehlt: bedarf
			.filter((b) => b.zustand === 'fehlt' || b.zustand === 'knapp')
			.map((b) => ({ name: b.name, aufDerListe: !fehlt_noch(b) })),
		/** „da“ nur, wenn Styr es von jeder Zutat weiß, wie am Rezept. */
		einkaufsstand: einkaufsstand(bedarf),
		woche: Array.from({ length: VORSCHAU_TAGE }, (_, i) => {
			const tag = tag_verschieben(heute, i + 1);
			return { tag, essen: essen_an(tag) };
		}),
		bald_dran: dran.map((d) => d.name),
		namen,
		/** Wer gerade was kocht (Mitkochen, 2026-12-14). */
		kochen,
		gekocht,
		/** Was an Haus und Technik zu pflegen ist, aus Pleje; `null` ohne Verbindung oder wenn die Person sie nicht will. */
		pflege,
		/** Alles von heute ist heute gekocht: Dann steht es schon in der Kachel „… gekocht“. */
		essen_gekocht: heutige.length > 0 && heutige.every((e) => gekocht.some((g) => g.rezeptId === e.rezeptId && tag_in_berlin(g.gekochtAm) === heute))
	};
};
