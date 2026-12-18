/**
 * POST /api/v1/vorrat/rueckgaengig – nimmt eine bestimmte Buchung (`buchung_id`)
 * oder ohne Angabe die letzte offene Buchung innerhalb von 10 Minuten zurück
 * (über `zuruecknehmen()` in lib/server/vorrat.ts).
 */
import { json } from '@sveltejs/kit';
import { and, desc, gte, isNull } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { vorratBuchung } from '#lib/server/db/schema';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { vorrat_geaendert, zuruecknehmen } from '#lib/server/vorrat';
import { RUECKGAENGIG_MS } from '#lib/server/station';
import { ist_uuid } from '#lib/uuid';

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const koerper = await json_objekt(request, { optional: true });
	if (!koerper.ok) return koerper.antwort;

	let buchungId: string | null = null;
	if ('buchung_id' in koerper.daten && koerper.daten.buchung_id !== undefined && koerper.daten.buchung_id !== null) {
		if (typeof koerper.daten.buchung_id !== 'string' || !ist_uuid(koerper.daten.buchung_id)) {
			return json({ fehler: 'Ungültige buchung_id.' }, { status: 400 });
		}
		buchungId = koerper.daten.buchung_id;
	} else {
		const [letzte] = await db
			.select({ id: vorratBuchung.id })
			.from(vorratBuchung)
			.where(
				and(
					isNull(vorratBuchung.zurueckgenommenAm),
					gte(vorratBuchung.zeitpunkt, new Date(Date.now() - RUECKGAENGIG_MS))
				)
			)
			.orderBy(desc(vorratBuchung.zeitpunkt))
			.limit(1);
		if (!letzte) {
			return json({ fehler: 'Keine aktuelle Buchung zum Zurücknehmen gefunden.' }, { status: 404 });
		}
		buchungId = letzte.id;
	}

	const r = await zuruecknehmen(buchungId);
	if (r.art === 'fehlt') return json({ fehler: 'Diese Buchung gibt es nicht.' }, { status: 404 });
	if (r.art === 'schon') return json({ fehler: 'Diese Buchung wurde schon zurückgenommen.' }, { status: 409 });

	vorrat_geaendert(r.liste);
	return json({
		zurueckgenommen: true,
		buchung_id: r.buchung!.id,
		vorrat_id: r.buchung!.vorratId,
		lebensmittel_id: r.buchung!.lebensmittelId,
		menge: r.buchung!.menge,
		einheit: r.buchung!.einheit
	});
};
