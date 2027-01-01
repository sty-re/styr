import { fail, type RequestEvent } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { HA_APP_SLUG } from '$app/env/private';
import { ist_ha_panel } from '#lib/verbund';
import type { Partner } from '#lib/klopfen';
import type { Benutzer } from '#lib/server/db/schema';
import { als_fail } from '#lib/server/fehler';
import { ablehnen, erlauben, ist_partner, klopfen, zuruecknehmen, type Lage } from '#lib/server/klopfen';
import { pflege_zeigen_setzen } from '#lib/server/profil';
import { kvit_lesen, kvit_trennen } from '#lib/server/kvit';
import { VerbundFehler, pleje_stand, trennen, verbinden } from '#lib/server/verbund';

/** Der Supervisor kennt den internen Namen. Nur Home Assistant kennt den freigegebenen Port. */
function kvit_link(adresse: string, ingress: boolean): string | null {
	const app = /^http:\/\/(local|[0-9a-f]{8})-kvit:3000$/.exec(adresse);
	if (!app) return adresse;
	if (ingress) return `/config/app/${app[1]}_kvit/info`;
	return HA_APP_SLUG ? null : adresse;
}

/** Verbindungen zu anderen Apps (lib/server/verbund.ts, kvit.ts), für den ganzen Haushalt. */
export const load: PageServerLoad = async ({ locals }) => {
	const kvit = await kvit_lesen();
	return {
		haApp: !!HA_APP_SLUG,
		pleje: await pleje_stand(),
		pflege_zeigen: locals.benutzer?.pflegeZeigen ?? true,
		kvit: kvit && { url: kvit.url, link: kvit_link(kvit.link ?? kvit.url, !!locals.ingressPfad), seit: kvit.geaendertAm.toISOString() }
	};
};

/** Die Adresse von Ingress gilt nur für diese Sitzung. */
const vorschlag = (e: Pick<RequestEvent, 'locals' | 'url'>) => (e.locals.ingressPfad ? null : e.url.origin);

/** Anklopfen statt Schlüssel kopieren (lib/server/klopfen.ts). */
const am_klopfen = (tun: (app: Partner, d: { nr: number; url: string }, ich: Benutzer) => Promise<Lage | void>) => async (e: RequestEvent) => {
	if (!e.locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
	const d = await e.request.formData();
	const app = d.get('app');
	if (!ist_partner(app)) return fail(400, { fehler: 'Diese App kennt Styr nicht.' });
	try {
		return (await tun(app, { nr: Number(d.get('nr')), url: String(d.get('url') ?? '') }, e.locals.benutzer)) ?? { ok: true };
	} catch (f) {
		return als_fail(f);
	}
};

export const actions: Actions = {
	klopfen: am_klopfen((app, { url }, ich) => klopfen(app, url, ich)),
	klopfen_zurueck: am_klopfen((app) => zuruecknehmen(app)),
	klopfen_erlauben: am_klopfen((app, { nr }, ich) => erlauben(app, nr, ich)),
	klopfen_ablehnen: am_klopfen((app, { nr }) => ablehnen(app, nr)),

	/** Prüft Adresse und Schlüssel, sichert nur bei Erfolg und meldet Styr gleich bei Pleje an. */
	verbinden: async (e) => {
		const { request, locals } = e;
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		const daten = await request.formData();
		const adresse = String(daten.get('url') ?? '').slice(0, 300);
		try {
			const r = await verbinden(
				{ url: adresse, schluessel: String(daten.get('schluessel') ?? ''), vorschlag: vorschlag(e) },
				{ von: locals.benutzer.id }
			);
			return { verbunden: true, grund: r.gegenseitig ? null : r.grund };
		} catch (f) {
			if (f instanceof VerbundFehler) return fail(f.status === 422 ? 400 : f.status, { fehler: f.message, url: ist_ha_panel(adresse) ? '' : adresse });
			throw f;
		}
	},

	/** Kachel auf „Heute“, je Person. */
	kachel: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		const an = (await request.formData()).get('an') === 'an';
		await pflege_zeigen_setzen(locals.benutzer.id, an);
		locals.benutzer.pflegeZeigen = an;
		return { kachel: an };
	},

	trennen: async ({ locals }) => {
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		// Dort steht Styr weiter drin, bis jemand auch dort trennt.
		const weiss_es = await trennen();
		return { getrennt: true, ...(weiss_es ? {} : { grund: 'Getrennt. Pleje hat es nicht bestätigt. Trenne dort auch.' }) };
	},

	kvit_trennen: async ({ locals }) => {
		if (!locals.benutzer) return fail(401, { fehler: 'Nicht angemeldet.' });
		await kvit_trennen();
		return { getrennt: true };
	}
};
