/** GET /api/v1/rezepte/[id] – vollständige Angaben zu einem Rezept. */
import { json } from '@sveltejs/kit';
import { and, eq, gte, lte, max, sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { essensplan, rezept, rezeptBild } from '#lib/server/db/schema';
import { v1_zugang } from '#lib/server/api_v1';
import { bedarf_fuer_rezept, einkaufsstand } from '#lib/server/essensplan';
import { rezept_entfalten } from '#lib/server/rezept_entfalten';
import { anleitung_schreiben } from '#lib/anleitung';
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
			quelle: rezept.quelle,
			angelegtAm: rezept.angelegtAm,
			geaendertAm: rezept.geaendertAm,
			hatBild: sql<boolean>`${rezeptBild.id} is not null`
		})
		.from(rezept)
		.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
		.where(and(eq(rezept.id, params.id), eq(rezept.entwurf, false)))
		.limit(1);
	const r = gefunden ? await rezept_entfalten(params.id) : null;

	if (!gefunden || !r) return json({ fehler: 'Dieses Rezept gibt es nicht.' }, { status: 404 });

	const heute = heute_als_text();
	const [[zuletzt], [demnaechst], bedarf] = await Promise.all([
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
			anleitung: anleitung_schreiben(r.schritte),
			quelle: gefunden.quelle,
			hat_bild: hatBild,
			bild_url: hatBild ? `/api/v1/rezepte/${gefunden.id}/bild` : null,
			zuletzt_geplant: zuletzt?.datum ?? null,
			demnaechst_geplant: demnaechst?.datum ?? null,
			einkaufsstand: einkaufsstand(bedarf),
			angelegt_am: gefunden.angelegtAm.toISOString(),
			geaendert_am: gefunden.geaendertAm.toISOString(),
			zutaten: r.liste.map((z) => {
				const b = z.lebensmittelId ? stand.get(z.lebensmittelId) : undefined;
				const status: 'da' | 'knapp' | 'fehlt' | 'liste' | 'unklar' | null = !b
					? null
					: (b.zustand === 'fehlt' || b.zustand === 'knapp') && b.stehtAufDerListe
						? 'liste'
						: b.zustand;
				return {
					id: z.id,
					lebensmittel_id: z.lebensmittelId,
					name: z.bezeichnung,
					menge: z.menge,
					einheit: z.einheit,
					status
				};
			}),
			schritte: r.schritte.map((s) => ({
				id: s.id,
				abschnitt: s.abschnitt,
				text: s.text,
				dauer_sekunden: s.dauer_s,
				laeuft_allein: s.laeuft_allein,
				platz: s.platz,
				grad: s.grad,
				hitze: s.hitze,
				wartet_auf: s.nach,
				unterrezept: s.aus ? { id: s.aus.id, name: s.aus.titel } : null,
				hat_bild: s.bildId !== null,
				zutaten: s.zutaten.map((z) => ({
					id: z.id,
					lebensmittel_id: z.lebensmittelId,
					name: z.bezeichnung,
					menge: z.menge,
					einheit: z.einheit
				}))
			}))
		}
	});
};
