/**
 * Bestätigung für `styr anmelden` (lib/server/cli_anmeldung.ts). Nur mit
 * Sitzung (hooks.server.ts leitet sonst zur Anmeldung und danach hierher
 * zurück). Bestätigt wird erst mit dem Knopf, nie durch das Öffnen des Links.
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { ist_api_bereich } from '#lib/server/api_schluessel';
import { cli_ablehnen, cli_anfrage, cli_bestaetigen } from '#lib/server/cli_anmeldung';
import { als_fail, Fachfehler } from '#lib/server/fehler';

export const load: PageServerLoad = async ({ locals, url }) => {
	const code = url.searchParams.get('code') ?? '';
	if (!code || !locals.benutzer) return { code: '', anfrage: null, fehler: null };
	try {
		const a = cli_anfrage(code, locals.benutzer.id);
		return { code: code.toUpperCase(), anfrage: { name: a.name, bereich: a.bereich, adresse: a.adresse }, fehler: null };
	} catch (f) {
		if (!(f instanceof Fachfehler)) throw f;
		return { code: '', anfrage: null, fehler: f.message };
	}
};

export const actions: Actions = {
	bestaetigen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const d = await request.formData();
		const bereich = d.get('bereich');
		if (!ist_api_bereich(bereich)) return fail(400, { fehler: 'Diesen Bereich gibt es nicht.' });
		try {
			await cli_bestaetigen(String(d.get('code') ?? ''), locals.benutzer.id, String(d.get('name') ?? ''), bereich);
		} catch (f) {
			return als_fail(f);
		}
		return { fertig: 'verbunden' as const };
	},

	ablehnen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		try {
			cli_ablehnen(String((await request.formData()).get('code') ?? ''), locals.benutzer.id);
		} catch (f) {
			return als_fail(f);
		}
		return { fertig: 'abgelehnt' as const };
	}
};
