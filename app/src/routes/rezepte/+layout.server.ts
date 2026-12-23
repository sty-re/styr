import { asc, eq, sql } from 'drizzle-orm';
import type { LayoutServerLoad } from './$types';
import { db } from '#lib/server/db';
import { rezept, rezeptBild } from '#lib/server/db/schema';
import { kochbare_rezepte } from '#lib/server/kochbar';
import { entwurf_wege } from '#lib/server/aufnahme';

/**
 * Die Rezeptspalte der geteilten Ansicht (2026-12-05, +layout.svelte).
 * Name, ob es ein Bild gibt, und eine Zeile darunter wie bei den
 * Torterei-Kunden: „alles da“ oder was fehlt. Alles Weitere lädt die
 * Seite selbst.
 */
export const load: LayoutServerLoad = async () => {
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

	const stand = new Map((await kochbare_rezepte()).map((k) => [k.rezeptId, k]));
	const spalte = liste.filter((r) => !r.entwurf).map((r) => {
		const k = stand.get(r.id);
		const hinweis = !k
			? null
			: k.machbar
				? { text: 'alles da', fehlt: false }
				: k.fehlt.length <= 2
					? { text: `fehlt: ${k.fehlt.map((f) => f.name).join(', ')}`, fehlt: true }
					: { text: `${k.fehlt.length} Zutaten fehlen`, fehlt: true };
		return { ...r, hinweis };
	});
	return { spalte, entwuerfe: await entwurf_wege(liste.filter((r) => r.entwurf)) };
};
