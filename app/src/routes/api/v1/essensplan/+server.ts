/**
 * /api/v1/essensplan – Essensplan für einen Zeitraum lesen und Essen planen.
 *
 * GET  ?von=JJJJ-MM-TT&bis=JJJJ-MM-TT (Standard: heute bis +6 Tage, max. 90 Tage)
 * POST { datum, rezept_id?, freitext?, portionen? } – trägt ein Rezept oder Freitext ein.
 */
import { json } from '@sveltejs/kit';
import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { essensplan, rezept, rezeptBild } from '#lib/server/db/schema';
import { json_objekt, portionen_pruefen, v1_zugang } from '#lib/server/api_v1';
import { bedarf_fuer, fehlendes } from '#lib/server/essensplan';
import { melden } from '#lib/server/live';
import { ab_heute, heute_als_text, tag_gueltig, tag_verschieben } from '#lib/termine';
import { name_aufraeumen } from '#lib/eingabe';
import { ist_uuid } from '#lib/uuid';

const MAX_TAGE = 90;

function tage_zwischen(von: string, bis: string): string[] {
	const tage: string[] = [];
	let cur = von;
	while (cur <= bis && tage.length <= MAX_TAGE) {
		tage.push(cur);
		cur = tag_verschieben(cur, 1);
	}
	return tage;
}

export const GET: RequestHandler = async ({ locals, url }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const heute = heute_als_text();
	const von = url.searchParams.get('von') ?? heute;
	const bis = url.searchParams.get('bis') ?? tag_verschieben(von, 6);

	if (!tag_gueltig(von) || !tag_gueltig(bis)) {
		return json({ fehler: '„von“ und „bis“ müssen gültige Tage im Format JJJJ-MM-TT sein.' }, { status: 400 });
	}
	if (bis < von) {
		return json({ fehler: '„bis“ darf nicht vor „von“ liegen.' }, { status: 400 });
	}
	const tage = tage_zwischen(von, bis);
	if (tage.length > MAX_TAGE) {
		return json({ fehler: `Zeitraum darf höchstens ${MAX_TAGE} Tage umfassen.` }, { status: 400 });
	}

	const [eintraege, bedarf] = await Promise.all([
		db
			.select({
				id: essensplan.id,
				datum: essensplan.datum,
				position: essensplan.position,
				rezeptId: essensplan.rezeptId,
				freitext: essensplan.freitext,
				portionen: essensplan.portionen,
				titel: rezept.titel,
				hatBild: sql<boolean>`${rezeptBild.id} is not null`
			})
			.from(essensplan)
			.leftJoin(rezept, eq(rezept.id, essensplan.rezeptId))
			.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, essensplan.rezeptId))
			.where(and(gte(essensplan.datum, von), lte(essensplan.datum, bis)))
			.orderBy(asc(essensplan.datum), asc(essensplan.position), asc(essensplan.angelegtAm)),
		bedarf_fuer(ab_heute(tage, heute))
	]);

	return json({
		von,
		bis,
		eintraege: eintraege.map((e) => ({
			id: e.id,
			datum: e.datum,
			position: e.position,
			rezept_id: e.rezeptId,
			freitext: e.freitext,
			portionen: e.portionen,
			name: e.titel ?? e.freitext ?? 'Ohne Namen',
			hat_bild: Boolean(e.hatBild),
			bild_url: e.rezeptId && e.hatBild ? `/api/v1/rezepte/${e.rezeptId}/bild` : null
		})),
		bedarf: bedarf.map((b) => ({
			lebensmittel_id: b.lebensmittelId,
			name: b.name,
			menge: b.menge,
			einheit: b.einheit,
			vorhanden: b.vorhanden,
			zustand: b.zustand,
			steht_auf_der_liste: b.stehtAufDerListe,
			rezepte: b.rezepte
		})),
		fehlt_anzahl: fehlendes(bedarf).length
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const koerper = await json_objekt(request);
	if (!koerper.ok) return koerper.antwort;
	const d = koerper.daten;

	const datum = typeof d.datum === 'string' ? d.datum.trim() : '';
	if (!tag_gueltig(datum)) return json({ fehler: 'Kein gültiger Tag (JJJJ-MM-TT).' }, { status: 400 });

	if ('rezept_id' in d && d.rezept_id !== undefined && d.rezept_id !== null && typeof d.rezept_id !== 'string') {
		return json({ fehler: 'Ungültige rezept_id.' }, { status: 400 });
	}
	const rezeptId = typeof d.rezept_id === 'string' && d.rezept_id.trim() ? d.rezept_id.trim() : null;
	const freitext = typeof d.freitext === 'string' ? name_aufraeumen(d.freitext.trim()) : '';

	if (!rezeptId && !freitext) {
		return json({ fehler: 'Bitte „rezept_id“ oder „freitext“ angeben.' }, { status: 400 });
	}
	if (freitext.length > 120) {
		return json({ fehler: 'Der Text ist zu lang.' }, { status: 400 });
	}
	const portionen = portionen_pruefen(d.portionen);
	if (portionen === undefined) return json({ fehler: '„portionen“ muss eine ganze Zahl von 1 bis 99 sein.' }, { status: 400 });

	let rezeptInfo: { titel: string; hatBild: boolean } | null = null;
	if (rezeptId) {
		if (!ist_uuid(rezeptId)) return json({ fehler: 'Ungültige rezept_id.' }, { status: 400 });
		const [r] = await db
			.select({ titel: rezept.titel, hatBild: sql<boolean>`${rezeptBild.id} is not null` })
			.from(rezept)
			.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
			.where(and(eq(rezept.id, rezeptId), eq(rezept.entwurf, false)))
			.limit(1);
		if (!r) return json({ fehler: 'Dieses Rezept gibt es nicht.' }, { status: 404 });
		rezeptInfo = { titel: r.titel, hatBild: Boolean(r.hatBild) };
	}

	const [letzter] = await db
		.select({ hoechste: sql<number>`coalesce(max(${essensplan.position}), -1)` })
		.from(essensplan)
		.where(eq(essensplan.datum, datum));

	const [angelegt] = await db
		.insert(essensplan)
		.values({
			datum,
			rezeptId,
			freitext: rezeptId ? null : freitext,
			portionen: rezeptId ? portionen : null,
			position: (letzter?.hoechste ?? -1) + 1,
			angelegtVon: zugang.benutzerId ?? null
		})
		.returning();

	melden('essensplan');

	return json(
		{
			eintrag: {
				id: angelegt.id,
				datum: angelegt.datum,
				position: angelegt.position,
				rezept_id: angelegt.rezeptId,
				freitext: angelegt.freitext,
				portionen: angelegt.portionen,
				name: rezeptInfo?.titel ?? angelegt.freitext ?? 'Ohne Namen',
				hat_bild: rezeptInfo?.hatBild ?? false,
				bild_url: angelegt.rezeptId && rezeptInfo?.hatBild ? `/api/v1/rezepte/${angelegt.rezeptId}/bild` : null
			}
		},
		{ status: 201 }
	);
};
