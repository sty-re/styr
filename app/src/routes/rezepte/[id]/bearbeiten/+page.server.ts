import { error } from '@sveltejs/kit';
import { asc, eq, sql } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { lebensmittel, rezept, rezeptBild, rezeptSchritt } from '#lib/server/db/schema';
import { dokument_lesen, enthalten_in } from '#lib/server/rezept_dokument';
import { aufnahme_lesen } from '#lib/server/aufnahme';
import { ablauf_von } from '#lib/server/rezept_entfalten';
import { gekoppelte_waagen } from '#lib/server/waage_geraet';
import { eigene_verben } from '#lib/verben';

export const load: PageServerLoad = async ({ params }) => {
	const stand = await dokument_lesen(params.id);
	if (!stand) error(404, 'Dieses Rezept gibt es nicht.');

	const rezepte = await db
		.select({
			id: rezept.id,
			titel: rezept.titel,
			portionen: rezept.portionen,
			entwurf: rezept.entwurf,
			hatBild: sql<boolean>`${rezeptBild.id} is not null`
		})
		.from(rezept)
		.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
		.orderBy(asc(rezept.titel));
	const texte = await db.select({ text: rezeptSchritt.text }).from(rezeptSchritt);

	return {
		stand: { version: stand.version, entwurf: stand.entwurf, dokument: stand.dokument },
		/** Wird dieser Entwurf gerade aufgenommen? Dann geht es dorthin zurück, und fertig wird er dort. */
		aufnahme: stand.entwurf && (await aufnahme_lesen(stand.id)) !== null,
		hatBild: rezepte.find((r) => r.id === stand.id)?.hatBild ?? false,
		rezepte: rezepte.filter((r) => r.id !== stand.id),
		/** Wie lange die eingesetzten Rezepte dauern, für den Zeitplan. */
		ablaeufe: await ablauf_von([...new Set(stand.dokument.schritte.flatMap((s) => s.unterrezept?.id ?? []))]),
		/** Hier steckt dieses Rezept schon drin. Umgekehrt ginge es im Kreis. */
		nicht_einfuegen: await enthalten_in(stand.id),
		/** Für die Vorschläge beim Namen einer Zutat. */
		bekannte: await db
			.select({ name: lebensmittel.name, einheit: lebensmittel.standardEinheit })
			.from(lebensmittel)
			.orderBy(asc(lebensmittel.name)),
		/** Was dieser Haushalt sonst noch tut, über die festen Verben hinaus. */
		verben: eigene_verben(texte.map((t) => t.text)),
		waage: (await gekoppelte_waagen()) > 0
	};
};
