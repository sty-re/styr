/**
 * Für jedes Rezept: wann zuletzt und wann als Nächstes im Plan
 * (2026-12-04, siehe `lib/gedaechtnis.ts`). Eine Abfrage für alle –
 * ein Haushalt hat Dutzende Rezepte, nicht Tausende. Entwürfe fehlen:
 * Danach richtet sich auch, was sich im Essensplan auswählen lässt.
 */
import { asc, eq, sql } from 'drizzle-orm';
import { db } from './db';
import { essensplan, rezept } from './db/schema';
import type { RezeptGedaechtnis } from '#lib/gedaechtnis';

export async function rezepte_mit_gedaechtnis(heute: string): Promise<RezeptGedaechtnis[]> {
	return db
		.select({
			id: rezept.id,
			titel: rezept.titel,
			zuletzt: sql<string | null>`(max(${essensplan.datum}) filter (where ${essensplan.datum} <= ${heute}))::text`,
			demnaechst: sql<string | null>`(min(${essensplan.datum}) filter (where ${essensplan.datum} > ${heute}))::text`
		})
		.from(rezept)
		.leftJoin(essensplan, eq(essensplan.rezeptId, rezept.id))
		.where(eq(rezept.entwurf, false))
		.groupBy(rezept.id)
		.orderBy(asc(rezept.titel));
}
