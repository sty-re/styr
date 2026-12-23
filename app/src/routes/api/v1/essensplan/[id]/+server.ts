/**
 * /api/v1/essensplan/[id] – geplantes Essen ändern (verschieben, Rezept oder
 * Freitext wechseln, für wie viele) oder entfernen.
 */
import { json } from '@sveltejs/kit';
import { and, eq, sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { essensplan, rezept, rezeptBild } from '#lib/server/db/schema';
import { json_objekt, portionen_pruefen, v1_zugang } from '#lib/server/api_v1';
import { melden } from '#lib/server/live';
import { name_aufraeumen } from '#lib/eingabe';
import { tag_gueltig } from '#lib/termine';
import { ist_uuid } from '#lib/uuid';

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Eintrags-ID.' }, { status: 400 });

	const koerper = await json_objekt(request);
	if (!koerper.ok) return koerper.antwort;
	const d = koerper.daten;

	const hatDatum = 'datum' in d;
	const hatRezept = 'rezept_id' in d;
	const hatFreitext = 'freitext' in d;
	const hatPortionen = 'portionen' in d;
	if (!hatDatum && !hatRezept && !hatFreitext && !hatPortionen) {
		return json({ fehler: 'Bitte mindestens „datum“, „rezept_id“, „freitext“ oder „portionen“ angeben.' }, { status: 400 });
	}
	const portionen = portionen_pruefen(d.portionen);
	if (portionen === undefined) return json({ fehler: '„portionen“ muss eine ganze Zahl von 1 bis 99 sein.' }, { status: 400 });

	let neuesDatum: string | undefined;
	if (hatDatum) {
		if (typeof d.datum !== 'string' || !tag_gueltig(d.datum.trim())) {
			return json({ fehler: 'Kein gültiger Tag (JJJJ-MM-TT).' }, { status: 400 });
		}
		neuesDatum = d.datum.trim();
	}

	let neueRezeptId: string | null | undefined;
	if (hatRezept) {
		if (d.rezept_id === null || d.rezept_id === '') {
			neueRezeptId = null;
		} else if (typeof d.rezept_id === 'string') {
			const sauber = d.rezept_id.trim();
			if (!ist_uuid(sauber)) return json({ fehler: 'Ungültige rezept_id.' }, { status: 400 });
			neueRezeptId = sauber;
		} else {
			return json({ fehler: 'Ungültige rezept_id.' }, { status: 400 });
		}
	}

	let neuerFreitext: string | null | undefined;
	if (hatFreitext) {
		if (d.freitext === null) {
			neuerFreitext = null;
		} else if (typeof d.freitext === 'string') {
			const sauber = name_aufraeumen(d.freitext.trim());
			if (sauber.length > 120) return json({ fehler: 'Der Text ist zu lang.' }, { status: 400 });
			neuerFreitext = sauber || null;
		} else {
			return json({ fehler: '„freitext“ muss Text oder null sein.' }, { status: 400 });
		}
	}

	if (neueRezeptId && neuerFreitext) {
		return json({ fehler: 'Bitte entweder „rezept_id“ oder „freitext“ angeben, nicht beides.' }, { status: 400 });
	}

	const [vorhanden] = await db
		.select()
		.from(essensplan)
		.where(eq(essensplan.id, params.id))
		.limit(1);
	if (!vorhanden) return json({ fehler: 'Diesen Eintrag gibt es nicht.' }, { status: 404 });

	// Zielzustand für Rezept vs. Freitext bestimmen (entweder Rezept oder Freitext, nie leer).
	let zielRezeptId: string | null = vorhanden.rezeptId;
	let zielFreitext: string | null = vorhanden.freitext;
	if (neueRezeptId) {
		zielRezeptId = neueRezeptId;
		zielFreitext = null;
	} else if (neuerFreitext) {
		zielRezeptId = null;
		zielFreitext = neuerFreitext;
	} else {
		if (hatRezept && neueRezeptId === null) zielRezeptId = null;
		if (hatFreitext && neuerFreitext === null) zielFreitext = null;
	}
	if (!zielRezeptId && !zielFreitext) {
		return json({ fehler: 'Ein Eintrag braucht entweder „rezept_id“ oder „freitext“.' }, { status: 400 });
	}

	let rezeptInfo: { titel: string; hatBild: boolean } | null = null;
	if (zielRezeptId) {
		const [r] = await db
			.select({ titel: rezept.titel, hatBild: sql<boolean>`${rezeptBild.id} is not null` })
			.from(rezept)
			.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
			// Ein schon geplantes Rezept bleibt; neu gewählt werden kann nur ein fertiges.
			.where(neueRezeptId ? and(eq(rezept.id, zielRezeptId), eq(rezept.entwurf, false)) : eq(rezept.id, zielRezeptId))
			.limit(1);
		if (!r) return json({ fehler: 'Dieses Rezept gibt es nicht.' }, { status: 404 });
		rezeptInfo = { titel: r.titel, hatBild: Boolean(r.hatBild) };
	}

	const aenderungen: Partial<typeof essensplan.$inferInsert> = {
		rezeptId: zielRezeptId,
		freitext: zielFreitext
	};
	// Ein anderes Rezept fängt wieder mit seinen eigenen Portionen an.
	if (hatPortionen || zielRezeptId !== vorhanden.rezeptId) aenderungen.portionen = zielRezeptId ? portionen : null;
	if (neuesDatum && neuesDatum !== vorhanden.datum) {
		const [letzter] = await db
			.select({ hoechste: sql<number>`coalesce(max(${essensplan.position}), -1)` })
			.from(essensplan)
			.where(eq(essensplan.datum, neuesDatum));
		aenderungen.datum = neuesDatum;
		aenderungen.position = (letzter?.hoechste ?? -1) + 1;
	}

	const [aktualisiert] = await db
		.update(essensplan)
		.set(aenderungen)
		.where(eq(essensplan.id, params.id))
		.returning();

	melden('essensplan');

	return json({
		eintrag: {
			id: aktualisiert.id,
			datum: aktualisiert.datum,
			position: aktualisiert.position,
			rezept_id: aktualisiert.rezeptId,
			freitext: aktualisiert.freitext,
			portionen: aktualisiert.portionen,
			name: rezeptInfo?.titel ?? aktualisiert.freitext ?? 'Ohne Namen',
			hat_bild: rezeptInfo?.hatBild ?? false,
			bild_url:
				aktualisiert.rezeptId && rezeptInfo?.hatBild
					? `/api/v1/rezepte/${aktualisiert.rezeptId}/bild`
					: null
		}
	});
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Eintrags-ID.' }, { status: 400 });

	const geloescht = await db
		.delete(essensplan)
		.where(eq(essensplan.id, params.id))
		.returning({ id: essensplan.id });
	if (geloescht.length === 0) return json({ fehler: 'Diesen Eintrag gibt es nicht.' }, { status: 404 });

	melden('essensplan');
	return json({ geloescht: true, id: params.id });
};
