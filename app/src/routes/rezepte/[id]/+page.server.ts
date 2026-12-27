import { error, fail, redirect } from '@sveltejs/kit';
import { and, asc, eq, gte, lte, max, ne, or, sql } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { essensplan, rezept } from '#lib/server/db/schema';
import { als_fail } from '#lib/server/fehler';
import { essen_planen, rezept_einkaufen } from '#lib/server/plan';
import { rezept_vorhanden } from '#lib/server/rezepte';
import { rezept_entfalten } from '#lib/server/rezept_entfalten';
import { schluessel_lesen } from '#lib/server/scannen';
import { bedarf_fuer_rezept, einkaufsstand, fehlendes, fehlt_noch, geplante_portionen } from '#lib/server/essensplan';
import { laufende_sitzung, portionen_lesen, rezept_fassung } from '#lib/server/kochen';
import { heute_als_text, tag_gueltig, tag_verschieben, wochenanfang } from '#lib/termine';
import { gekoppelte_waagen } from '#lib/server/waage_geraet';
import { ist_uuid } from '#lib/uuid';

/** „6“, „5.84“ aus Adresse oder Formular. null: keine Angabe. */
const gewaehlte_portionen = (x: unknown) => portionen_lesen(Number(x || NaN));

export const load: PageServerLoad = async ({ params, url }) => {
	// Eine kaputte Adresse ist „gibt es nicht“, kein Serverfehler
	// (Postgres lehnt eine Nicht-UUID sonst mit 500 ab).
	if (!ist_uuid(params.id)) error(404, 'Dieses Rezept gibt es nicht.');
	const [gefunden] = await db
		.select({
			id: rezept.id,
			titel: rezept.titel,
			beschreibung: rezept.beschreibung,
			varianteVon: rezept.varianteVon,
			portionen: rezept.portionen,
			dauerMinuten: rezept.dauerMinuten,
			quelle: rezept.quelle,
			entwurf: rezept.entwurf,
			hatBild: sql<boolean>`${rezept.bildId} is not null`
		})
		.from(rezept)
		.where(eq(rezept.id, params.id))
		.limit(1);

	if (!gefunden) error(404, 'Dieses Rezept gibt es nicht.');
	// Lesen, planen und kochen lässt sich nur ein fertiges.
	if (gefunden.entwurf) redirect(303, `/rezepte/${params.id}/bearbeiten`);

	// Gelesen und eingekauft wird für so viele, wie gewählt sind, sonst wie
	// gerade gekocht wird oder heute geplant ist. Kocht schon jemand, gilt im
	// Kochmodus dessen Zahl.
	const sitzung = laufende_sitzung(params.id);
	const fuer = gewaehlte_portionen(url?.searchParams.get('portionen')) ?? (sitzung ? sitzung.portionen : await geplante_portionen(params.id));
	// Vor dem Rezept: Ändert es jemand dazwischen, lädt der Kochmodus einmal zu viel statt einmal zu wenig.
	const fassung = await rezept_fassung(params.id);
	const lesen = await rezept_entfalten(params.id, fuer);
	if (!lesen) error(404, 'Dieses Rezept gibt es nicht.');
	const beim_kochen = sitzung ? (sitzung.portionen ?? gefunden.portionen) : lesen.portionen;
	const kochen = beim_kochen === lesen.portionen ? lesen : (await rezept_entfalten(params.id, beim_kochen))!;

	// „Nach einer Zutat rechnen“ geht vom Rezept aus, nicht von schon gerundeten Mengen.
	const wie_im_rezept = lesen.portionen === gefunden.portionen ? lesen : (await rezept_entfalten(params.id))!;

	// Das Rezept, von dem es abstammt, und was sonst noch daraus wurde.
	const stamm = gefunden.varianteVon ?? params.id;
	const varianten = await db
		.select({ id: rezept.id, titel: rezept.titel })
		.from(rezept)
		.where(and(or(eq(rezept.id, stamm), eq(rezept.varianteVon, stamm), eq(rezept.varianteVon, params.id)), ne(rezept.id, params.id), eq(rezept.entwurf, false)))
		.orderBy(asc(rezept.titel));

	// Für "Auf den Plan" (2026-12-04, Paket B): diese und nächste Woche
	// als Tageschips, mit Punkt, wo schon etwas geplant ist.
	const heute = heute_als_text();
	const montag = wochenanfang(heute);
	const bis = tag_verschieben(montag, 13);
	const belegt = await db
		.selectDistinct({ datum: essensplan.datum })
		.from(essensplan)
		.where(and(gte(essensplan.datum, montag), lte(essensplan.datum, bis)));

	const [zuletzt] = await db
		.select({ datum: max(essensplan.datum) })
		.from(essensplan)
		.where(and(eq(essensplan.rezeptId, params.id), lte(essensplan.datum, heute)));
	const [demnaechst] = await db
		.select({ datum: sql<string | null>`min(${essensplan.datum})` })
		.from(essensplan)
		.where(and(eq(essensplan.rezeptId, params.id), gte(essensplan.datum, tag_verschieben(heute, 1))));

	const bedarf = await bedarf_fuer_rezept(params.id, lesen.portionen);
	const stand = new Map(bedarf.map((b) => [b.lebensmittelId, b]));

	return {
		rezept: gefunden,
		/** Für so viele stehen die Mengen da. */
		portionen: lesen.portionen,
		mengen_im_rezept: wie_im_rezept.liste.map(({ id, bezeichnung, menge, einheit, skaliert }) => ({ id, bezeichnung, menge, einheit, skaliert })),
		varianten,
		// Nur mit einer gekoppelten Küchenwaage holt der Kochmodus ihr Gewicht.
		waage: (await gekoppelte_waagen()) > 0,
		heute,
		montag,
		belegt: belegt.map((b) => b.datum),
		zuletzt: zuletzt?.datum ?? null,
		demnaechst: demnaechst?.datum ?? null,
		// Was für dieses Rezept fehlt oder knapp ist und nicht schon auf der Liste steht.
		fehlt: fehlendes(bedarf).map((b) => b.name),
		einkaufsstand: einkaufsstand(bedarf),
		// Steht etwas davon im Vorrat? Nur dann lohnt „Vorrat anpassen“ nach dem Kochen.
		im_vorrat: bedarf.some((b) => b.zustand !== 'fehlt'),
		// Je Zutat ein Wort fürs Lesen (2026-12-05, Kochbuch-Ansicht):
		// "fehlt", "knapp" oder "auf der Liste" – nichts, wenn es da ist.
		zutaten: lesen.liste.map((z) => {
			const b = z.lebensmittelId ? stand.get(z.lebensmittelId) : undefined;
			const status: 'fehlt' | 'knapp' | 'liste' | null = !b
				? null
				: b.zustand !== 'fehlt' && b.zustand !== 'knapp'
					? null
					: fehlt_noch(b)
						? b.zustand
						: 'liste';
			return { ...z, status };
		}),
		schritte: lesen.schritte,
		/** Für den Kochmodus, umgerechnet auf die Portionen, für die gekocht wird. */
		kochen: { ...kochen, fassung }
	};
};

export const actions: Actions = {
	/** "Einkaufen" in der Knopfreihe: Was fehlt oder knapp ist, auf die Liste. */
	einkaufen: async ({ params, request, locals }) =>
		tun(async () => {
			await rezept_vorhanden(params.id);
			const portionen = gewaehlte_portionen((await request.formData()).get('portionen'));
			return { erfolg: true, eingetragen: await rezept_einkaufen(params.id, locals.benutzer?.id, portionen) };
		}),

	/**
	 * "Auf den Essensplan …" (Paket B, wie "Torte für …" in der Torterei):
	 * Setzt das Rezept an einen Tag und trägt auf Wunsch gleich ein, was
	 * dafür fehlt. Vergangene Tage nimmt es nicht an – nachtragen geht im
	 * Essensplan selbst.
	 */
	planen: async ({ request, params, locals }) => {
		const daten = await request.formData();
		const datum = String(daten.get('datum') ?? '');
		if (!tag_gueltig(datum)) return fail(400, { fehler: 'Bitte einen Tag wählen.' });
		if (datum < heute_als_text()) return fail(400, { fehler: 'Dieser Tag ist schon vorbei.' });
		// Der Plan kennt nur ganze Portionen. Eingekauft wird für dieselbe Zahl.
		const gewaehlt = gewaehlte_portionen(daten.get('portionen'));
		const portionen = gewaehlt && Math.max(1, Math.round(gewaehlt));
		return tun(async () => {
			await rezept_vorhanden(params.id);
			// Der Plan kennt nur ganze Portionen.
			await essen_planen(
				{ datum, rezept_id: params.id, portionen, id: schluessel_lesen(daten.get('schluessel')) },
				locals.benutzer?.id
			);
			const eingetragen = daten.get('liste') === 'an' ? await rezept_einkaufen(params.id, locals.benutzer?.id, portionen) : 0;
			return { erfolg: true, geplant: datum, eingetragen };
		});
	},

};

/** Führt eine Änderung aus; ein Fachfehler wird zur Meldung auf der Seite. */
async function tun<T>(f: () => Promise<T>) {
	try {
		return await f();
	} catch (e) {
		return als_fail(e);
	}
}
