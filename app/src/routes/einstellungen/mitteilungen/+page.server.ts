import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { VAPID_PUBLIC_KEY } from '$app/env/public';
import { als_fail } from '#lib/server/fehler';
import { geraete_von, ist_schalter, melden_schalten, uhrzeit_setzen } from '#lib/server/mitteilungen';
import { push_bereit } from '#lib/server/push';
import { MORGENZEITEN } from '#lib/server/morgen';
import { abo_token } from '#lib/server/kalender_abo';

/**
 * Mitteilungen (2026-12-04, Paket C; seit 2026-12-06 die
 * Morgenmitteilung zum Essen, lib/server/morgen.ts; seit 2026-12-14 auch
 * abgelaufene Timer beim Kochen, lib/server/kochen.ts). Was gemeldet wird, gilt je Person
 * und auf allen ihren Geräten; ob ein Gerät überhaupt etwas bekommt,
 * entscheidet seine Anmeldung ("Dieses Gerät"), weil iOS die Erlaubnis
 * je Gerät vergibt.
 */
export const load: PageServerLoad = async ({ locals }) => {
	// Ohne VAPID-Schlüssel und in der Seitenleiste von Home Assistant gibt es keine Mitteilungen und keine Seite dafür.
	if (!push_bereit() || locals.ingressPfad) redirect(303, '/einstellungen');
	const b = locals.benutzer!;
	return {
		push_eingerichtet: push_bereit(),
		push_schluessel: VAPID_PUBLIC_KEY ?? null,
		geraete: await geraete_von(b.id, true),
		melden: {
			morgens: b.meldenMorgens,
			timer: b.meldenTimer,
			um: b.morgensUm
		},
		zeiten: MORGENZEITEN,
		abo: (await abo_token()) !== null
	};
};

export const actions: Actions = {
	schalten: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const daten = await request.formData();
		const welcher = String(daten.get('welcher') ?? '');
		if (!ist_schalter(welcher)) return fail(400, { fehler: 'Diesen Schalter gibt es nicht.' });
		await melden_schalten(locals.benutzer, welcher, daten.get('an') === 'an');
		return { erfolg: true };
	},

	uhrzeit: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		try {
			await uhrzeit_setzen(locals.benutzer.id, String((await request.formData()).get('um') ?? ''));
		} catch (f) {
			return als_fail(f);
		}
		return { erfolg: true };
	}
};
