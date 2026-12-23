import { eq } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { benutzer } from '#lib/server/db/schema';
import { ist_akzent } from '#lib/akzente';
import { abo_token } from '#lib/server/kalender_abo';
import { schluessel_von, system_schluessel_liste } from '#lib/server/api_schluessel';
import { stationen_an, stationen_lesen } from '#lib/server/station_geraet';
import { waagen_an, waagen_lesen } from '#lib/server/waage_geraet';
import { lagerorte_lesen } from '#lib/server/lagerorte';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { push_bereit } from '#lib/server/push';
import { pleje_lesen } from '#lib/server/pflege';
import { count, isNull } from 'drizzle-orm';

/**
 * Mitteilungen und Kalender haben seit 2026-12-04 eigene Seiten
 * (einstellungen/mitteilungen, einstellungen/kalender). Hier steht nur,
 * was die Zeilen dorthin als Wert anzeigen. Ohne VAPID-Schlüssel gibt es
 * die Zeile „Mitteilungen“ nicht (`push`).
 */
export const load: PageServerLoad = async ({ locals }) => {
	const b = locals.benutzer;
	const eigeneSchluessel = b ? (await schluessel_von(b.id)).length : 0;
	const systemSchluessel = (await system_schluessel_liste()).length;
	return {
		push: push_bereit(),
		mitteilungen: [b?.meldenMorgens && 'Morgens', b?.meldenTimer && 'Timer'].filter(Boolean).join(', ') || 'Aus',
		abo: (await abo_token()) !== null,
		schluessel: eigeneSchluessel + systemSchluessel,
		// null: Scanstationen sind ausgeschaltet (STATIONEN), die Zeile fehlt.
		stationen: stationen_an() ? (await stationen_lesen()).length : null,
		// null: Küchenwaagen sind ausgeschaltet (WAAGEN).
		waagen: waagen_an() ? (await waagen_lesen()).length : null,
		lagerorte: (await lagerorte_lesen()).length,
		personen: (await db.select({ n: count() }).from(benutzer).where(isNull(benutzer.entferntAm)))[0].n,
		verbindungen: (await pleje_lesen()) ? 'Pleje' : '',
		anmeldung: b?.passwortHash
			? 'Passwort'
			: b?.oidcSub
				? (anmeldung_konfig().oidc?.name ?? null)
				: b?.haBenutzerId
					? 'Home Assistant'
					: null
	};
};

export const actions: Actions = {
	/**
	 * Eigene Akzentfarbe. Gilt fuer den Benutzer, nicht fuers Geraet –
	 * wer sie am iPhone waehlt, sieht sie auch am iPad. Gespeichert wird
	 * nur ein Schluessel aus `#lib/akzente`, nie ein freier Farbwert.
	 */
	akzent: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		const wert = (await request.formData()).get('akzent');
		if (!ist_akzent(wert)) return fail(400, { fehler: 'Diese Farbe gibt es nicht.' });
		await db.update(benutzer).set({ akzent: wert }).where(eq(benutzer.id, locals.benutzer.id));
		// Ohne JavaScript rendert SvelteKit die Seite in derselben Anfrage
		// neu. Rahmen und Layout lesen `locals` – das stammt von vor dem
		// Speichern und muss hier nachgezogen werden.
		locals.benutzer.akzent = wert;
		return { akzent: wert };
	},

	/**
	 * Schritte der Zubereitung abhaken (2026-12-06, Entwurf „C“ –
	 * „nur optional in den Einstellungen“). Je Person, aus ab Werk.
	 */
	schritte: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		const an = (await request.formData()).get('an') === 'an';
		await db.update(benutzer).set({ schritteAbhaken: an }).where(eq(benutzer.id, locals.benutzer.id));
		locals.benutzer.schritteAbhaken = an;
		return { schritte: an };
	}
};
