import { fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { benutzer, benutzerBild } from '#lib/server/db/schema';
import { bild_adresse } from '#lib/server/benutzerbild';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { einladung_anlegen, einladung_widerrufen, einladungen_offen } from '#lib/server/einladung';
import {
	INGRESS_EINLADUNG_HINWEIS,
	direkte_origin_lesen,
	einladungs_adresse_bauen
} from '#lib/server/ingress';
import { ist_uuid } from '#lib/uuid';
import { passwort_link_anlegen, person_entfernen, person_zurueckholen, PersonFehler } from '#lib/server/personen';

/**
 * Personen im Haushalt und Einladungen (lib/server/einladung.ts). Jede
 * angemeldete Person darf einladen und offene Einladungen zurückziehen,
 * wie bei den Scanstationen: Styr gehört dem Haushalt. Ebenso darf sie
 * andere entfernen und zurückholen (styr-intern #94) und für ein lokales Konto einen
 * Link zum neuen Passwort erzeugen (styr-intern #93), lib/server/personen.ts.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const k = anmeldung_konfig();
	const personen = await db
		.select({
			id: benutzer.id,
			anzeigename: benutzer.anzeigename,
			benutzername: benutzer.benutzername,
			farbe: benutzer.farbe,
			lokal: benutzer.passwortHash,
			oidc: benutzer.oidcSub,
			ha: benutzer.haBenutzerId,
			entferntAm: benutzer.entferntAm,
			geholtAm: benutzerBild.geholtAm
		})
		.from(benutzer)
		.leftJoin(benutzerBild, eq(benutzerBild.benutzerId, benutzer.id))
		.orderBy(asc(benutzer.angelegtAm));
	const zeile = (p: (typeof personen)[number]) => ({
		id: p.id,
		anzeigename: p.anzeigename,
		benutzername: p.benutzername,
		farbe: p.farbe,
		bildUrl: bild_adresse(p.id, p.geholtAm),
		art: p.lokal ? 'Passwort' : p.oidc ? (k.oidc?.name ?? 'SSO') : p.ha ? 'Home Assistant' : null,
		// Ein Link zum neuen Passwort nützt nur, wenn lokale Konten an sind.
		passwort: !!p.lokal && k.lokal
	});
	const ingressOhneOrigin = Boolean(locals.ingressPfad) && !direkte_origin_lesen();
	return {
		ich: locals.benutzer?.id ?? null,
		ingressOhneOrigin,
		ingressHinweis: ingressOhneOrigin ? INGRESS_EINLADUNG_HINWEIS : null,
		personen: personen.filter((p) => !p.entferntAm).map(zeile),
		entfernt: personen
			.filter((p) => p.entferntAm)
			.map((p) => ({ ...zeile(p), seit: p.entferntAm!.toISOString() })),
		einladungen: (await einladungen_offen()).map((e) => ({
			id: e.id,
			von: e.von,
			bis: e.laeuftAbAm.toISOString()
		}))
	};
};

export const actions: Actions = {
	/** Der Link kommt genau einmal zurück, gespeichert ist nur sein Hash. */
	einladen: async ({ locals, url }) => {
		if (!locals.benutzer) return fail(401);
		const ingressPfad = locals.ingressPfad ?? '';
		const vorschau = einladungs_adresse_bauen('probe', url.origin, ingressPfad);
		if (vorschau.adresse === null) {
			return { ingressHinweis: vorschau.hinweis };
		}
		const { token, bis } = await einladung_anlegen(locals.benutzer.id);
		const gebaut = einladungs_adresse_bauen(token, url.origin, ingressPfad);
		if (gebaut.adresse === null) {
			return { ingressHinweis: gebaut.hinweis };
		}
		return {
			einladung: {
				adresse: gebaut.adresse,
				bis: bis.toISOString(),
				direktUeberOrigin: gebaut.direktUeberOrigin
			}
		};
	},

	entfernen: async ({ request, locals }) => personen_aktion(request, locals, async (id, ich) => {
		const b = await person_entfernen(id, ich);
		return { entfernt: b.anzeigename };
	}),

	zurueckholen: async ({ request, locals }) => personen_aktion(request, locals, async (id) => {
		const b = await person_zurueckholen(id);
		return { zurueckgeholt: b.anzeigename };
	}),

	/** Wie bei Einladungen: Der Link kommt genau einmal zurück. */
	passwort_link: async ({ request, locals, url }) => personen_aktion(request, locals, async (id, ich) => {
		// Über Ingress ohne ORIGIN gibt es keine Adresse, die die Person öffnen kann.
		const ingressPfad = locals.ingressPfad ?? '';
		const vorschau = einladungs_adresse_bauen('probe', url.origin, ingressPfad, 'passwort');
		if (vorschau.adresse === null) return fail(400, { fehler: vorschau.hinweis });
		const { token, bis, anzeigename } = await passwort_link_anlegen(id, ich);
		const { adresse } = einladungs_adresse_bauen(token, url.origin, ingressPfad, 'passwort');
		return { passwort_link: { adresse: adresse!, bis: bis.toISOString(), fuer: anzeigename } };
	}),

	widerrufen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const id = String((await request.formData()).get('id') ?? '');
		if (!ist_uuid(id) || !(await einladung_widerrufen(id))) return fail(404, { fehler: 'Diese Einladung gibt es nicht mehr.' });
		return { widerrufen: true };
	}
};

async function personen_aktion<T>(
	request: Request,
	locals: App.Locals,
	tun: (id: string, ich: string) => Promise<T>
) {
	if (!locals.benutzer) return fail(401);
	const id = String((await request.formData()).get('id') ?? '');
	if (!ist_uuid(id)) return fail(404, { fehler: 'Diese Person gibt es nicht.' });
	try {
		return await tun(id, locals.benutzer.id);
	} catch (f) {
		if (f instanceof PersonFehler) return fail(f.status, { fehler: f.message });
		throw f;
	}
}
