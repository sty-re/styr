import { error, fail, redirect } from '@sveltejs/kit';
import { and, asc, eq, gte, lte, max, sql } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { essensplan, lebensmittel, rezept, rezeptBild, rezeptZutat } from '#lib/server/db/schema';
import { bekannte_lebensmittel } from '#lib/server/lebensmittel';
import { als_fail } from '#lib/server/fehler';
import { essen_planen, rezept_einkaufen } from '#lib/server/plan';
import {
	rezept_bearbeiten,
	rezept_loeschen,
	rezept_vorhanden,
	zutat_entfernen,
	zutat_hinzufuegen
} from '#lib/server/rezepte';
import { bedarf_fuer_rezept, einkaufsstand, fehlendes } from '#lib/server/essensplan';
import { heute_als_text, tag_gueltig, tag_verschieben, wochenanfang } from '#lib/termine';
import { schrittbilder_von } from '#lib/server/schrittbilder';
import { gekoppelte_waagen } from '#lib/server/waage_geraet';
import { ist_uuid } from '#lib/uuid';

export const load: PageServerLoad = async ({ params }) => {
	// Eine kaputte Adresse ist „gibt es nicht“, kein Serverfehler
	// (Postgres lehnt eine Nicht-UUID sonst mit 500 ab).
	if (!ist_uuid(params.id)) error(404, 'Dieses Rezept gibt es nicht.');
	const [gefunden] = await db
		.select({
			id: rezept.id,
			titel: rezept.titel,
			anleitung: rezept.anleitung,
			portionen: rezept.portionen,
			dauerMinuten: rezept.dauerMinuten,
			quelle: rezept.quelle,
			hatBild: sql<boolean>`${rezeptBild.id} is not null`
		})
		.from(rezept)
		.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
		.where(eq(rezept.id, params.id))
		.limit(1);

	if (!gefunden) error(404, 'Dieses Rezept gibt es nicht.');

	// Der Name kommt aus `lebensmittel`, nicht aus der Zutat: Wird ein
	// Lebensmittel spaeter einmal umbenannt, stimmt das Rezept mit.
	// `freitext` traegt nur, was sich nicht als Lebensmittel fassen
	// laesst ("eine Prise Liebe").
	const zutaten = await db
		.select({
			id: rezeptZutat.id,
			menge: rezeptZutat.menge,
			einheit: rezeptZutat.einheit,
			freitext: rezeptZutat.freitext,
			lebensmittelId: rezeptZutat.lebensmittelId,
			name: lebensmittel.name
		})
		.from(rezeptZutat)
		.leftJoin(lebensmittel, eq(rezeptZutat.lebensmittelId, lebensmittel.id))
		.where(eq(rezeptZutat.rezeptId, params.id))
		.orderBy(asc(rezeptZutat.position), asc(rezeptZutat.id));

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

	const bedarf = await bedarf_fuer_rezept(params.id);
	const stand = new Map(bedarf.map((b) => [b.lebensmittelId, b]));

	return {
		rezept: gefunden,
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
		zutaten: zutaten.map(({ lebensmittelId, ...z }) => {
			const b = lebensmittelId ? stand.get(lebensmittelId) : undefined;
			const status: 'fehlt' | 'knapp' | 'liste' | null = !b
				? null
				: (b.zustand === 'fehlt' || b.zustand === 'knapp') && b.stehtAufDerListe
					? 'liste'
					: b.zustand === 'fehlt' || b.zustand === 'knapp'
						? b.zustand
						: null;
			return { ...z, status, bezeichnung: z.name ?? z.freitext ?? 'Ohne Namen' };
		}),
		// Dieselbe Liste wie in der Einkaufsliste, fuer dieselben
		// Vorschlaege beim Tippen. Nur Name und Einheit, ein paar
		// Kilobyte.
		bekannte: await bekannte_lebensmittel(),
		// Fotos zu einzelnen Schritten (2026-12-06), nur Id und Stelle.
		schrittbilder: await schrittbilder_von(params.id)
	};
};

export const actions: Actions = {
	/**
	 * "500 g Mehl" in einem Feld – dieselbe Zerlegung wie in
	 * Einkaufsliste und Vorrat, und dasselbe Lebensmittel dahinter.
	 * Genau das ist spaeter die Grundlage fuer "was kann ich kochen".
	 */
	zutat_hinzufuegen: async ({ request, params }) =>
		tun(async () => {
			await zutat_hinzufuegen(params.id, String((await request.formData()).get('eingabe') ?? ''));
			return { erfolg: true };
		}),

	zutat_entfernen: async ({ request }) => {
		const id = String((await request.formData()).get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);
		await zutat_entfernen(id);
		return { erfolg: true };
	},

	zubereitung_sichern: async ({ request, params }) =>
		tun(async () => {
			await rezept_bearbeiten(params.id, { anleitung: String((await request.formData()).get('anleitung') ?? '') });
			return { erfolg: true, gesichert: true };
		}),

	/**
	 * Name und Portionen aus dem Blatt "Bearbeiten" (Paket B). Löschen
	 * bleibt eine eigene Aktion, nach Rückfrage im Aktionsblatt.
	 */
	bearbeiten: async ({ request, params }) =>
		tun(async () => {
			const daten = await request.formData();
			await rezept_bearbeiten(params.id, {
				titel: String(daten.get('titel') ?? ''),
				portionen: Number(daten.get('portionen')),
				// Seit 2026-12-05 bearbeitet man alles an einer Stelle (wie in
				// Kontakte); die Zubereitung kommt dann mit. Fehlt das Feld, bleibt sie.
				...(daten.has('anleitung') ? { anleitung: String(daten.get('anleitung') ?? '') } : {})
			});
			return { erfolg: true, bearbeitet: true };
		}),

	/** "Einkaufen" in der Knopfreihe: Was fehlt oder knapp ist, auf die Liste. */
	einkaufen: async ({ params, locals }) =>
		tun(async () => {
			await rezept_vorhanden(params.id);
			return { erfolg: true, eingetragen: await rezept_einkaufen(params.id, locals.benutzer?.id) };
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
		return tun(async () => {
			await rezept_vorhanden(params.id);
			await essen_planen({ datum, rezept_id: params.id }, locals.benutzer?.id);
			const eingetragen = daten.get('liste') === 'an' ? await rezept_einkaufen(params.id, locals.benutzer?.id) : 0;
			return { erfolg: true, geplant: datum, eingetragen };
		});
	},

	/** Zutaten und Bild haengen am Fremdschluessel und gehen mit. */
	loeschen: async ({ params }) => {
		try {
			await rezept_loeschen(params.id);
		} catch (f) {
			return als_fail(f);
		}
		redirect(303, '/rezepte');
	}
};

/** Führt eine Änderung aus; ein Fachfehler wird zur Meldung auf der Seite. */
async function tun<T>(f: () => Promise<T>) {
	try {
		return await f();
	} catch (e) {
		return als_fail(e);
	}
}
