/**
 * GET /api/v1/rezepte – Liste aller Rezepte mit ID, Name, Bild-URL
 * (über API-Schlüssel abrufbar), Dauer, Portionen und Kochbarkeitsstand.
 * Entwürfe fehlen.
 */
import { json } from '@sveltejs/kit';
import { asc, eq, sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { rezept, rezeptBild } from '#lib/server/db/schema';
import { v1_zugang } from '#lib/server/api_v1';
import { kochbare_rezepte } from '#lib/server/kochbar';
import { rezepte_mit_gedaechtnis } from '#lib/server/gedaechtnis';
import { alle_entfalten } from '#lib/server/rezept_entfalten';
import { heute_als_text } from '#lib/termine';

export const GET: RequestHandler = async ({ locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const heute = heute_als_text();
	const [zeilen, gedaechtnisListe, kochbarListe, entfaltet] = await Promise.all([
		db
			.select({
				id: rezept.id,
				titel: rezept.titel,
				beschreibung: rezept.beschreibung,
				portionen: rezept.portionen,
				dauerMinuten: rezept.dauerMinuten,
				quelle: rezept.quelle,
				geaendertAm: rezept.geaendertAm,
				hatBild: sql<boolean>`${rezeptBild.id} is not null`
			})
			.from(rezept)
			.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
			.where(eq(rezept.entwurf, false))
			.orderBy(asc(rezept.titel)),
		rezepte_mit_gedaechtnis(heute),
		kochbare_rezepte(),
		alle_entfalten()
	]);

	const gedaechtnis = new Map(gedaechtnisListe.map((g) => [g.id, g]));
	const kochbar = new Map(kochbarListe.map((k) => [k.rezeptId, k]));

	return json({
		rezepte: zeilen.map((r) => {
			const g = gedaechtnis.get(r.id);
			const k = kochbar.get(r.id);
			const hatBild = Boolean(r.hatBild);
			return {
				id: r.id,
				name: r.titel,
				beschreibung: r.beschreibung,
				portionen: r.portionen,
				dauer_minuten: r.dauerMinuten,
				quelle: r.quelle,
				hat_bild: hatBild,
				bild_url: hatBild ? `/api/v1/rezepte/${r.id}/bild` : null,
				zutaten_anzahl: entfaltet.get(r.id)?.liste.length ?? 0,
				zuletzt_geplant: g?.zuletzt ?? null,
				demnaechst_geplant: g?.demnaechst ?? null,
				kochbar: !k ? 'unklar' : k.machbar ? 'alles_da' : k.fehlt.length <= 2 ? 'fast' : 'fehlt',
				fehlend_anzahl: k ? k.fehlt.length : null,
				geaendert_am: r.geaendertAm.toISOString()
			};
		})
	});
};
