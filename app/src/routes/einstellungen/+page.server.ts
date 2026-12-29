import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { benutzer } from '#lib/server/db/schema';
import { SITZUNGS_COOKIE } from '#lib/server/auth';
import { als_fail } from '#lib/server/fehler';
import { akzent_setzen, schritte_setzen } from '#lib/server/profil';
import { abo_token } from '#lib/server/kalender_abo';
import { schluessel_von, system_schluessel_liste } from '#lib/server/api_schluessel';
import { stationen_an, stationen_lesen } from '#lib/server/station_geraet';
import { waagen_an, waagen_lesen } from '#lib/server/waage_geraet';
import { lagerorte_lesen } from '#lib/server/lagerorte';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { push_bereit } from '#lib/server/push';
import { kvit_lesen } from '#lib/server/kvit';
import { pleje_lesen } from '#lib/server/pflege';
import { count, isNull } from 'drizzle-orm';

/**
 * Mitteilungen und Kalender haben seit 2026-12-04 eigene Seiten
 * (einstellungen/mitteilungen, einstellungen/kalender). Hier steht nur,
 * was die Zeilen dorthin als Wert anzeigen. Ohne VAPID-Schlüssel gibt es
 * die Zeile „Mitteilungen“ nicht (`push`), in der Seitenleiste von Home
 * Assistant auch nicht (lib/push.ts).
 */
export const load: PageServerLoad = async ({ locals, cookies }) => {
	const b = locals.benutzer;
	const eigeneSchluessel = b ? (await schluessel_von(b.id)).length : 0;
	const systemSchluessel = (await system_schluessel_liste()).length;
	return {
		push: push_bereit() && !locals.ingressPfad,
		mitteilungen: [b?.meldenMorgens && 'Morgens', b?.meldenTimer && 'Timer'].filter(Boolean).join(', ') || 'Aus',
		abo: (await abo_token()) !== null,
		schluessel: eigeneSchluessel + systemSchluessel,
		// null: Scanstationen sind ausgeschaltet (STATIONEN), die Zeile fehlt.
		stationen: stationen_an() ? (await stationen_lesen()).length : null,
		// null: Küchenwaagen sind ausgeschaltet (WAAGEN).
		waagen: waagen_an() ? (await waagen_lesen()).length : null,
		lagerorte: (await lagerorte_lesen()).length,
		personen: (await db.select({ n: count() }).from(benutzer).where(isNull(benutzer.entferntAm)))[0].n,
		verbindungen: [(await pleje_lesen()) && 'Pleje', (await kvit_lesen()) && 'Kvit'].filter(Boolean).join(', '),
		anmeldung: b?.passwortHash
			? 'Passwort'
			: b?.oidcSub
				? (anmeldung_konfig().oidc?.name ?? null)
				: b?.haBenutzerId
					? 'Home Assistant'
					: null,
		// Wen Home Assistant anmeldet, der wäre mit dem nächsten Aufruf wieder da. Zu beenden gibt es nur eine Sitzung in Styr.
		abmelden: !locals.ingressPfad || cookies.get(SITZUNGS_COOKIE) !== undefined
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
		let wert;
		try {
			wert = await akzent_setzen(locals.benutzer.id, (await request.formData()).get('akzent'));
		} catch (f) {
			return als_fail(f);
		}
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
		await schritte_setzen(locals.benutzer.id, an);
		locals.benutzer.schritteAbhaken = an;
		return { schritte: an };
	}
};
