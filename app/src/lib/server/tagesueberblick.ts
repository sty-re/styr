/**
 * Der Überblick über den Tag für `/api/v1/heute` und den Befehl
 * `heute.zeigen`: Essen, was dafür fehlt, Liste, Nachschub, was abläuft
 * und wer gerade kocht. Gezählt wird mit denselben Regeln wie unter Heute.
 */
import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from './db';
import { essensplan, lebensmittel, rezept, rezeptBild, vorrat } from './db/schema';
import { bedarf_fuer } from './essensplan';
import { wird_gekocht } from './kochen';
import { lagerorte_lesen } from './lagerorte';
import { bald_dran } from './rhythmus';
import { zaehler, zaehler_namen } from './zaehler';
import { ort_name } from '#lib/orte';
import { heute_als_text, tag_verschieben, tage_bis } from '#lib/termine';

const VORSCHAU_TAGE = 3;
/** Standard-Fenster (Tage) für „ablaufend“, wenn keins gewünscht ist. */
const ABLAUF_VORSCHAU_TAGE = 7;
export const MAX_ABLAUF_TAGE = 365;

export async function tagesueberblick(tage?: number) {
	const eigenesFenster = tage !== undefined;
	const ablaufFenster = tage ?? ABLAUF_VORSCHAU_TAGE;
	const heute = heute_als_text();
	const bis = tag_verschieben(heute, VORSCHAU_TAGE);

	const orte = await lagerorte_lesen();
	const [eintraege, bedarf, dran, zahlen, namen, kochen, bestand] = await Promise.all([
		db
			.select({
				id: essensplan.id,
				datum: essensplan.datum,
				titel: rezept.titel,
				freitext: essensplan.freitext,
				rezeptId: essensplan.rezeptId,
				hatBild: sql<boolean>`${rezeptBild.id} is not null`
			})
			.from(essensplan)
			.leftJoin(rezept, eq(rezept.id, essensplan.rezeptId))
			.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, essensplan.rezeptId))
			.where(and(gte(essensplan.datum, heute), lte(essensplan.datum, bis)))
			.orderBy(asc(essensplan.datum), asc(essensplan.position), asc(essensplan.angelegtAm)),
		bedarf_fuer([heute]),
		bald_dran(),
		zaehler(),
		zaehler_namen(),
		wird_gekocht(),
		db
			.select({
				id: vorrat.id,
				lebensmittelId: vorrat.lebensmittelId,
				name: lebensmittel.name,
				menge: vorrat.menge,
				einheit: vorrat.einheit,
				ort: vorrat.ort,
				haltbarBis: vorrat.haltbarBis
			})
			.from(vorrat)
			.innerJoin(lebensmittel, eq(lebensmittel.id, vorrat.lebensmittelId))
	]);

	const essen_heute = eintraege
		.filter((e) => e.datum === heute)
		.map((e) => ({
			id: e.id,
			name: e.titel ?? e.freitext ?? 'Ohne Namen',
			rezept_id: e.rezeptId,
			bild_url: e.rezeptId && e.hatBild ? `/api/v1/rezepte/${e.rezeptId}/bild` : null
		}));

	const fehlt_fuer_heute = bedarf
		.filter((b) => b.zustand === 'fehlt' || b.zustand === 'knapp')
		.map((b) => ({
			lebensmittel_id: b.lebensmittelId,
			name: b.name,
			menge: b.menge,
			einheit: b.einheit,
			vorhanden: b.vorhanden,
			zustand: b.zustand,
			auf_der_liste: b.stehtAufDerListe
		}));

	const ablaufend = bestand
		.filter((b) => b.menge > 0 && b.haltbarBis !== null)
		.map((b) => ({ ...b, tage: tage_bis(b.haltbarBis)! }))
		.filter((b) => b.tage <= ablaufFenster)
		.sort((a, b) => a.tage - b.tage || a.name.localeCompare(b.name, 'de'))
		.map((b) => ({
			vorrat_id: b.id,
			lebensmittel_id: b.lebensmittelId,
			name: b.name,
			menge: b.menge,
			einheit: b.einheit,
			ort: b.ort,
			ort_name: ort_name(orte, b.ort),
			haltbar_bis: b.haltbarBis!.toISOString().slice(0, 10),
			tage_bis: b.tage
		}));

	const woche = Array.from({ length: VORSCHAU_TAGE }, (_, i) => {
		const datum = tag_verschieben(heute, i + 1);
		const essen = eintraege
			.filter((e) => e.datum === datum)
			.map((e) => e.titel ?? e.freitext ?? '')
			.filter(Boolean);
		return { datum, essen };
	});

	return {
		heute,
		essen_heute,
		fehlt_fuer_heute,
		liste_offen_anzahl: zahlen.liste,
		liste_offen: namen.liste,
		vorrat_nachschub_anzahl: zahlen.vorrat,
		vorrat_nachschub: namen.vorrat,
		vorrat_eingang_anzahl: zahlen.eingang,
		ablaufend_anzahl: eigenesFenster ? ablaufend.length : ablaufend.filter((a) => a.tage_bis <= 2).length,
		ablaufend,
		woche,
		bald_dran: dran.map((d) => d.name),
		kochen: kochen.map(({ rezeptId, ...rest }) => ({
			rezept_id: rezeptId,
			...rest
		}))
	};
}
