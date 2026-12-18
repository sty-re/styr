/**
 * GET /api/v1/vorrat – Vorratsbestand mit Menge, Einheit, Mindestmenge,
 * Ort, frühestem Haltbarkeitsdatum und Nachschub-Kennzeichen.
 * Optional `?nachschub=1` liefert nur Posten mit `braucht_nachschub: true`.
 */
import { json } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, vorrat } from '#lib/server/db/schema';
import { v1_zugang } from '#lib/server/api_v1';
import { braucht_nachschub, ort_name, zustand_bestimmen } from '#lib/orte';
import { lagerorte_lesen } from '#lib/server/lagerorte';
import { tage_bis } from '#lib/termine';

export const GET: RequestHandler = async ({ locals, url }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const orte = await lagerorte_lesen();
	const [zeilen, aufDerListe] = await Promise.all([
		db
			.select({
				id: vorrat.id,
				lebensmittelId: vorrat.lebensmittelId,
				name: lebensmittel.name,
				kategorie: lebensmittel.kategorie,
				menge: vorrat.menge,
				einheit: vorrat.einheit,
				mindestmenge: vorrat.mindestmenge,
				haltbarBis: vorrat.haltbarBis,
				ort: vorrat.ort,
				notiz: vorrat.notiz,
				geaendertAm: vorrat.geaendertAm
			})
			.from(vorrat)
			.innerJoin(lebensmittel, eq(vorrat.lebensmittelId, lebensmittel.id))
			.orderBy(asc(lebensmittel.name)),
		db
			.select({ lebensmittelId: einkaufsposten.lebensmittelId })
			.from(einkaufsposten)
			.where(eq(einkaufsposten.erledigt, false))
	]);

	const listenIds = new Set(aufDerListe.map((p) => p.lebensmittelId).filter(Boolean));
	const alle = zeilen.map((z) => {
		const { zustand } = zustand_bestimmen(z.menge, z.mindestmenge);
		const tage = tage_bis(z.haltbarBis);
		const nachschub = braucht_nachschub(zustand, tage, z.kategorie);
		return {
			id: z.id,
			lebensmittel_id: z.lebensmittelId,
			name: z.name,
			kategorie: z.kategorie,
			menge: z.menge,
			einheit: z.einheit,
			mindestmenge: z.mindestmenge,
			ort: z.ort,
			ort_name: ort_name(orte, z.ort),
			haltbar_bis: z.haltbarBis ? z.haltbarBis.toISOString().slice(0, 10) : null,
			tage_bis: tage,
			zustand,
			braucht_nachschub: nachschub,
			steht_auf_der_liste: listenIds.has(z.lebensmittelId),
			notiz: z.notiz,
			geaendert_am: z.geaendertAm.toISOString()
		};
	});

	const nurNachschub = url.searchParams.get('nachschub') === '1' || url.searchParams.get('nachschub') === 'true';
	const nachschub_anzahl = alle.filter((b) => b.braucht_nachschub).length;
	return json({
		bestand: nurNachschub ? alle.filter((b) => b.braucht_nachschub) : alle,
		nachschub_anzahl
	});
};
