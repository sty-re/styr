import { fail } from '@sveltejs/kit';
import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { essensplan, rezept } from '#lib/server/db/schema';
import { ab_heute, abschnitt_anfang, heute_als_text, tag_gueltig, woche_ab } from '#lib/termine';
import { ablauf_hinweise, bedarf_fuer, fehlt_noch } from '#lib/server/essensplan';
import { als_fail } from '#lib/server/fehler';
import { essen_aendern, essen_entfernen, essen_planen, essen_verschieben, essen_zuruecklegen, fehlendes_eintragen } from '#lib/server/plan';
import { zeilen_lesen } from '#lib/server/rueckgaengig';
import { schluessel_lesen } from '#lib/server/scannen';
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
			hatBild: sql<boolean>`${rezept.bildId} is not null`
		})
		.from(essensplan)
		.leftJoin(rezept, eq(rezept.id, essensplan.rezeptId))
		.where(and(gte(essensplan.datum, tage[0]), lte(essensplan.datum, tage[6])))
		.orderBy(asc(essensplan.datum), asc(essensplan.position), asc(essensplan.angelegtAm));

	// Mit Gedächtnis (2026-12-04): wann zuletzt, wann wieder geplant.
	const rezepte = await rezepte_mit_gedaechtnis(heute);

	// Nur, was noch gekocht wird: Für vergangene Tage kauft niemand ein.
	const kommend = ab_heute(tage, heute);
	const bedarf = (await bedarf_fuer(kommend)).map((b) => ({ ...b, fehlt_noch: fehlt_noch(b) }));

	return {
		tage,
		heute,
		/** Liegt der ganze Abschnitt in der Vergangenheit? */
		vorbei: kommend.length === 0,
		eintraege,
		rezepte,
		lange_nicht: lange_nicht(rezepte, heute),
		bedarf,
		fehlt: bedarf.filter((b) => b.fehlt_noch).length,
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
		const freitext = String(daten.get('freitext') ?? '');

		try {
			await essen_planen({ datum, rezept_id, freitext, id: schluessel_lesen(daten.get('schluessel')) }, locals.benutzer?.id);
		} catch (f) {
			return als_fail(f);
		}
		return { erfolg: true };
	},

	entfernen: async ({ request }) => {
		const id = String((await request.formData()).get('id') ?? '');
		if (!ist_uuid(id)) return fail(400, { fehler: 'Diesen Eintrag gibt es nicht.' });
		const weg = await essen_entfernen(id);
		return { erfolg: true, geloescht: weg ? [weg] : [] };
	},

	/** „Rückgängig“ nach dem Herausnehmen. */
	wiederherstellen: async ({ request }) => {
		try {
			const n = await essen_zuruecklegen(zeilen_lesen(essensplan, await request.formData()));
			return n === 0 ? fail(400) : { erfolg: true };
		} catch (f) {
			return als_fail(f);
		}
	},

	/** Einen Tag frueher oder spaeter (Kontextmenue, 2026-12-05). */
	verschieben: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const um = Number(daten.get('um'));
		if (!id || (um !== 1 && um !== -1)) return fail(400);
		try {
			await essen_verschieben(id, um);
		} catch (f) {
			return als_fail(f);
		}
		return { erfolg: true };
	},

	/** Für wie viele, je Eintrag (2026-12-23). Leer: wie im Rezept. */
	portionen: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const portionen = String(daten.get('portionen') ?? '');
		if (!ist_uuid(id)) return fail(400, { fehler: 'Diesen Eintrag gibt es nicht.' });
		try {
			await essen_aendern(id, { portionen: portionen ? Number(portionen) : null });
			return { erfolg: true };
		} catch (f) {
			return als_fail(f);
		}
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
		return { erfolg: true, eingetragen: await fehlendes_eintragen(bedarf, locals.benutzer?.id) };
	}
};
