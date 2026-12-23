import { fail } from '@sveltejs/kit';
import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { essensplan, rezept, rezeptBild } from '#lib/server/db/schema';
import { name_aufraeumen } from '#lib/eingabe';
import { ab_heute, abschnitt_anfang, heute_als_text, tag_gueltig, tag_verschieben, woche_ab } from '#lib/termine';
import { liste_geaendert, melden } from '#lib/server/live';
import { ablauf_hinweise, auf_die_liste, bedarf_fuer, fehlendes } from '#lib/server/essensplan';
import { rezepte_mit_gedaechtnis } from '#lib/server/gedaechtnis';
import { lange_nicht } from '#lib/gedaechtnis';
import { ist_uuid } from '#lib/uuid';

/**
 * Sieben Tage ab heute, oder der Abschnitt mit dem Tag aus der Adresse
 * (2026-12-13, vorher Montag bis Sonntag). Bei Unsinn ab heute (styr-intern #24).
 */
function tage_aus(url: URL, heute: string): string[] {
	const gewuenscht = url.searchParams.get('woche') ?? '';
	return woche_ab(tag_gueltig(gewuenscht) ? abschnitt_anfang(gewuenscht, heute) : heute);
}

export const load: PageServerLoad = async ({ url }) => {
	const heute = heute_als_text();
	const tage = tage_aus(url, heute);

	const eintraege = await db
		.select({
			id: essensplan.id,
			datum: essensplan.datum,
			rezeptId: essensplan.rezeptId,
			freitext: essensplan.freitext,
			portionen: essensplan.portionen,
			im_rezept: rezept.portionen,
			titel: rezept.titel,
			hatBild: sql<boolean>`${rezeptBild.id} is not null`
		})
		.from(essensplan)
		.leftJoin(rezept, eq(rezept.id, essensplan.rezeptId))
		.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, essensplan.rezeptId))
		.where(and(gte(essensplan.datum, tage[0]), lte(essensplan.datum, tage[6])))
		.orderBy(asc(essensplan.datum), asc(essensplan.position), asc(essensplan.angelegtAm));

	// Mit Gedächtnis (2026-12-04): wann zuletzt, wann wieder geplant.
	const rezepte = await rezepte_mit_gedaechtnis(heute);

	// Nur, was noch gekocht wird: Für vergangene Tage kauft niemand ein.
	const kommend = ab_heute(tage, heute);
	const bedarf = await bedarf_fuer(kommend);

	return {
		tage,
		heute,
		/** Liegt der ganze Abschnitt in der Vergangenheit? */
		vorbei: kommend.length === 0,
		eintraege,
		rezepte,
		lange_nicht: lange_nicht(rezepte, heute),
		bedarf,
		fehlt: fehlendes(bedarf).length,
		/** „Mozzarella läuft vorher ab · bis So“ je Eintrag (styr-intern #86). */
		ablauf: await ablauf_hinweise(eintraege)
	};
};

export const actions: Actions = {
	planen: async ({ request, locals }) => {
		const daten = await request.formData();
		const datum = String(daten.get('datum') ?? '');
		if (!tag_gueltig(datum)) return fail(400, { fehler: 'Kein gültiger Tag.' });

		// Zwei Felder können `rezept_id` tragen: die Auswahlliste und ein
		// getippter Vorschlag „Lange nicht gegessen“. Es gilt das gefüllte.
		const rezept_id =
			daten
				.getAll('rezept_id')
				.map((v) => String(v).trim())
				.find(Boolean) ?? '';
		const freitext = name_aufraeumen(String(daten.get('freitext') ?? '').trim());

		// Eins von beidem muss es sein. Das Rezept hat Vorrang: Wer eins
		// gewaehlt hat, meint es auch, selbst wenn im Textfeld noch
		// etwas stehen geblieben ist.
		if (!rezept_id && !freitext) {
			return fail(400, { fehler: 'Bitte ein Rezept wählen oder etwas eintragen.' });
		}

		if (rezept_id) {
			const [r] = ist_uuid(rezept_id)
				? await db.select({ id: rezept.id }).from(rezept).where(and(eq(rezept.id, rezept_id), eq(rezept.entwurf, false)))
				: [];
			if (!r) return fail(400, { fehler: 'Dieses Rezept gibt es nicht mehr.' });
		}

		const [letzter] = await db
			.select({ hoechste: sql<number>`coalesce(max(${essensplan.position}), -1)` })
			.from(essensplan)
			.where(eq(essensplan.datum, datum));

		await db.insert(essensplan).values({
			datum,
			rezeptId: rezept_id || null,
			freitext: rezept_id ? null : freitext,
			position: (letzter?.hoechste ?? -1) + 1,
			angelegtVon: locals.benutzer?.id
		});
		melden('essensplan');

		return { erfolg: true };
	},

	entfernen: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		if (!id) return fail(400);
		await db.delete(essensplan).where(eq(essensplan.id, id));
		melden('essensplan');
		return { erfolg: true };
	},

	/** Einen Tag frueher oder spaeter (Kontextmenue, 2026-12-05). */
	verschieben: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const um = Number(daten.get('um'));
		if (!id || (um !== 1 && um !== -1)) return fail(400);
		const [e] = await db.select({ datum: essensplan.datum }).from(essensplan).where(eq(essensplan.id, id));
		if (!e) return fail(404);
		await db
			.update(essensplan)
			.set({ datum: tag_verschieben(e.datum, um) })
			.where(eq(essensplan.id, id));
		melden('essensplan');
		return { erfolg: true };
	},

	/** Für wie viele, je Eintrag (2026-12-23). So viele wie im Rezept heißt: keine eigene Angabe. */
	portionen: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const portionen = Number(daten.get('portionen'));
		if (!ist_uuid(id) || !Number.isInteger(portionen) || portionen < 1 || portionen > 99) return fail(400);
		const [e] = await db
			.select({ im_rezept: rezept.portionen })
			.from(essensplan)
			.innerJoin(rezept, eq(rezept.id, essensplan.rezeptId))
			.where(eq(essensplan.id, id));
		if (!e) return fail(404);
		await db
			.update(essensplan)
			.set({ portionen: portionen === e.im_rezept ? null : portionen })
			.where(eq(essensplan.id, id));
		melden('essensplan');
		return { erfolg: true };
	},

	/**
	 * Der Knopf, auf den alles hinauslaeuft: Was die angezeigten Tage
	 * ab heute brauchen und der Vorrat nicht hergibt, wandert auf die
	 * Einkaufsliste. `ab` ist der erste angezeigte Tag; gerechnet wird
	 * genau das, was auf der Seite stand, auch kurz nach Mitternacht.
	 */
	auf_die_liste: async ({ request, locals }) => {
		const daten = await request.formData();
		const ab = String(daten.get('ab') ?? '');
		const heute = heute_als_text();
		const tage = woche_ab(tag_gueltig(ab) ? ab : heute);
		const bedarf = await bedarf_fuer(ab_heute(tage, heute));
		const anzahl = await auf_die_liste(bedarf, locals.benutzer?.id);
		if (anzahl > 0) liste_geaendert();
		return { erfolg: true, eingetragen: anzahl };
	}
};
