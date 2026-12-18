/** GET /api/v1/rezepte/[id] – vollständige Angaben zu einem Rezept. */
import { json } from '@sveltejs/kit';
import { and, asc, eq, gte, lte, max, sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { essensplan, lebensmittel, rezept, rezeptBild, rezeptZutat } from '#lib/server/db/schema';
import { v1_zugang } from '#lib/server/api_v1';
import { bedarf_fuer_rezept, einkaufsstand } from '#lib/server/essensplan';
import { heute_als_text, tag_verschieben } from '#lib/termine';
import { ist_uuid } from '#lib/uuid';

export const GET: RequestHandler = async ({ params, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Rezept-ID.' }, { status: 400 });

	const [gefunden] = await db
		.select({
			id: rezept.id,
			titel: rezept.titel,
			beschreibung: rezept.beschreibung,
			portionen: rezept.portionen,
			dauerMinuten: rezept.dauerMinuten,
			anleitung: rezept.anleitung,
			quelle: rezept.quelle,
			angelegtAm: rezept.angelegtAm,
			geaendertAm: rezept.geaendertAm,
			hatBild: sql<boolean>`${rezeptBild.id} is not null`
		})
		.from(rezept)
		.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
		.where(eq(rezept.id, params.id))
		.limit(1);

	if (!gefunden) return json({ fehler: 'Dieses Rezept gibt es nicht.' }, { status: 404 });

	const heute = heute_als_text();
	const [zutaten, [zuletzt], [demnaechst], bedarf] = await Promise.all([
		db
			.select({
				id: rezeptZutat.id,
				lebensmittelId: rezeptZutat.lebensmittelId,
				name: lebensmittel.name,
				freitext: rezeptZutat.freitext,
				menge: rezeptZutat.menge,
				einheit: rezeptZutat.einheit,
				position: rezeptZutat.position
			})
			.from(rezeptZutat)
			.leftJoin(lebensmittel, eq(rezeptZutat.lebensmittelId, lebensmittel.id))
			.where(eq(rezeptZutat.rezeptId, params.id))
			.orderBy(asc(rezeptZutat.position), asc(rezeptZutat.id)),
		db
			.select({ datum: max(essensplan.datum) })
			.from(essensplan)
			.where(and(eq(essensplan.rezeptId, params.id), lte(essensplan.datum, heute))),
		db
			.select({ datum: sql<string | null>`min(${essensplan.datum})` })
			.from(essensplan)
			.where(and(eq(essensplan.rezeptId, params.id), gte(essensplan.datum, tag_verschieben(heute, 1)))),
		bedarf_fuer_rezept(params.id)
	]);

	const stand = new Map(bedarf.map((b) => [b.lebensmittelId, b]));
	const hatBild = Boolean(gefunden.hatBild);

	return json({
		rezept: {
			id: gefunden.id,
			name: gefunden.titel,
			beschreibung: gefunden.beschreibung,
			portionen: gefunden.portionen,
			dauer_minuten: gefunden.dauerMinuten,
			anleitung: gefunden.anleitung,
			quelle: gefunden.quelle,
			hat_bild: hatBild,
			bild_url: hatBild ? `/api/v1/rezepte/${gefunden.id}/bild` : null,
			zuletzt_geplant: zuletzt?.datum ?? null,
			demnaechst_geplant: demnaechst?.datum ?? null,
			einkaufsstand: einkaufsstand(bedarf),
			angelegt_am: gefunden.angelegtAm.toISOString(),
			geaendert_am: gefunden.geaendertAm.toISOString(),
			zutaten: zutaten.map((z) => {
				const b = z.lebensmittelId ? stand.get(z.lebensmittelId) : undefined;
				const status: 'da' | 'knapp' | 'fehlt' | 'liste' | 'unklar' | null = !b
					? null
					: (b.zustand === 'fehlt' || b.zustand === 'knapp') && b.stehtAufDerListe
						? 'liste'
						: b.zustand;
				return {
					id: z.id,
					lebensmittel_id: z.lebensmittelId,
					name: z.name ?? z.freitext ?? 'Ohne Namen',
					menge: z.menge,
					einheit: z.einheit,
					status
				};
			})
		}
	});
};
