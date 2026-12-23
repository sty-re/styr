import { error, fail, redirect } from '@sveltejs/kit';
import { and, asc, eq, gte, lte, max, sql } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { essensplan, lebensmittel, rezept, rezeptBild, rezeptZutat } from '#lib/server/db/schema';
import { eingabe_zerlegen, name_aufraeumen, einheit_waehlen } from '#lib/eingabe';
import { bekannte_lebensmittel, lebensmittel_finden } from '#lib/server/lebensmittel';
import { auf_die_liste, bedarf_fuer_rezept, einkaufsstand, fehlendes } from '#lib/server/essensplan';
import { liste_geaendert, melden } from '#lib/server/live';
import { heute_als_text, tag_gueltig, tag_verschieben, wochenanfang } from '#lib/termine';
import { schrittbilder_nachziehen, schrittbilder_von } from '#lib/server/schrittbilder';
import { gekoppelte_waagen } from '#lib/server/waage_geraet';
import { ist_uuid } from '#lib/uuid';

/**
 * Gibt es das Rezept (noch)? Wer es in einem anderen Fenster gelöscht
 * hat, bekommt sonst beim Sichern einen Fehler 500 statt eines Satzes
 * (styr-intern #22).
 */
async function gibt_es(id: string) {
	if (!ist_uuid(id)) return false;
	const [r] = await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, id));
	return Boolean(r);
}
const WEG = { fehler: 'Dieses Rezept gibt es nicht mehr.' };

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
	zutat_hinzufuegen: async ({ request, params }) => {
		const daten = await request.formData();
		const eingabe = String(daten.get('eingabe') ?? '').trim();
		if (!eingabe) return fail(400, { fehler: 'Bitte etwas eintragen.' });
		if (eingabe.length > 200) return fail(400, { fehler: 'Das ist zu lang.' });

		const zerlegt = eingabe_zerlegen(eingabe);
		const name = name_aufraeumen(zerlegt.name);
		if (!name) return fail(400, { fehler: 'Bitte etwas eintragen.' });
		if (!(await gibt_es(params.id))) return fail(404, WEG);

		const eintrag = await lebensmittel_finden(name, zerlegt.einheit);

		// Ans Ende der Liste: Die Reihenfolge der Zutaten ist beim Kochen
		// die Reihenfolge, in der man sie hinstellt.
		const [letzte] = await db
			.select({ hoechste: sql<number>`coalesce(max(${rezeptZutat.position}), -1)` })
			.from(rezeptZutat)
			.where(eq(rezeptZutat.rezeptId, params.id));

		await db.insert(rezeptZutat).values({
			rezeptId: params.id,
			lebensmittelId: eintrag.id,
			menge: zerlegt.menge,
			einheit: einheit_waehlen(zerlegt.menge, zerlegt.einheit, eintrag.standardEinheit),
			position: (letzte?.hoechste ?? -1) + 1
		});
		melden('rezepte');

		return { erfolg: true };
	},

	zutat_entfernen: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);
		await db.delete(rezeptZutat).where(eq(rezeptZutat.id, id));
		melden('rezepte');
		return { erfolg: true };
	},

	zubereitung_sichern: async ({ request, params }) => {
		const daten = await request.formData();
		const anleitung = String(daten.get('anleitung') ?? '').trim();
		if (!ist_uuid(params.id)) return fail(404, WEG);
		const [vorher] = await db.select({ anleitung: rezept.anleitung }).from(rezept).where(eq(rezept.id, params.id));
		if (!vorher) return fail(404, WEG);
		await db
			.update(rezept)
			.set({ anleitung: anleitung || null })
			.where(eq(rezept.id, params.id));
		// Schrittfotos folgen ihrem Schritt (lib/server/schrittbilder.ts).
		await schrittbilder_nachziehen(params.id, vorher?.anleitung ?? null, anleitung || null);
		melden('rezepte');
		return { erfolg: true, gesichert: true };
	},

	/**
	 * Name und Portionen aus dem Blatt "Bearbeiten" (Paket B). Löschen
	 * bleibt eine eigene Aktion, nach Rückfrage im Aktionsblatt.
	 */
	bearbeiten: async ({ request, params }) => {
		const daten = await request.formData();
		const titel = name_aufraeumen(String(daten.get('titel') ?? '').trim());
		if (!titel) return fail(400, { fehler: 'Ohne Namen geht es nicht.' });
		if (titel.length > 120) return fail(400, { fehler: 'Das ist zu lang.' });
		const portionen = Number(daten.get('portionen'));
		if (!Number.isInteger(portionen) || portionen < 1 || portionen > 99) {
			return fail(400, { fehler: 'Portionen bitte als ganze Zahl von 1 bis 99.' });
		}
		// Seit 2026-12-05 bearbeitet man alles an einer Stelle (wie in
		// Kontakte); die Zubereitung kommt dann mit. Fehlt das Feld, bleibt sie.
		const anleitung = daten.has('anleitung') ? String(daten.get('anleitung') ?? '').trim() || null : undefined;
		if (!ist_uuid(params.id)) return fail(404, WEG);
		const [vorher] = await db.select({ anleitung: rezept.anleitung }).from(rezept).where(eq(rezept.id, params.id));
		if (!vorher) return fail(404, WEG);
		await db
			.update(rezept)
			.set({ titel, portionen, ...(anleitung !== undefined ? { anleitung } : {}) })
			.where(eq(rezept.id, params.id));
		// Schrittfotos folgen ihrem Schritt (lib/server/schrittbilder.ts).
		if (anleitung !== undefined && anleitung !== (vorher?.anleitung ?? null)) {
			await schrittbilder_nachziehen(params.id, vorher?.anleitung ?? null, anleitung);
		}
		melden('rezepte');
		return { erfolg: true, bearbeitet: true };
	},

	/** "Einkaufen" in der Knopfreihe: Was fehlt oder knapp ist, auf die Liste. */
	einkaufen: async ({ params, locals }) => {
		if (!(await gibt_es(params.id))) return fail(404, WEG);
		const eingetragen = await auf_die_liste(await bedarf_fuer_rezept(params.id), locals.benutzer?.id);
		if (eingetragen > 0) liste_geaendert();
		return { erfolg: true, eingetragen };
	},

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

		if (!(await gibt_es(params.id))) return fail(404, WEG);

		const [letzter] = await db
			.select({ hoechste: sql<number>`coalesce(max(${essensplan.position}), -1)` })
			.from(essensplan)
			.where(eq(essensplan.datum, datum));
		await db.insert(essensplan).values({
			datum,
			rezeptId: params.id,
			position: (letzter?.hoechste ?? -1) + 1,
			angelegtVon: locals.benutzer?.id
		});
		melden('essensplan');

		let eingetragen = 0;
		if (daten.get('liste') === 'an') {
			eingetragen = await auf_die_liste(await bedarf_fuer_rezept(params.id), locals.benutzer?.id);
			if (eingetragen > 0) liste_geaendert();
		}
		return { erfolg: true, geplant: datum, eingetragen };
	},

	/** Zutaten und Bild haengen am Fremdschluessel und gehen mit. */
	loeschen: async ({ params }) => {
		if (!ist_uuid(params.id)) return fail(404, WEG);
		await db.delete(rezept).where(eq(rezept.id, params.id));
		melden('rezepte');
		redirect(303, '/rezepte');
	}
};
