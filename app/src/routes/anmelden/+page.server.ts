import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { HA_APP_SLUG } from '$app/env/private';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen, sitzungs_cookie_setzen, weiter_lesen } from '#lib/server/auth';
import { direkte_origin_lesen, ha_benutzer_lesen, ha_entfernt, ingress_konfig } from '#lib/server/ingress';
import { ist_leer } from '#lib/server/konten';
import { lokal_anmelden, wartezeit_text } from '#lib/server/passwort';

/**
 * Die Anmeldeseite zeigt nur, was eingerichtet ist:
 * - noch niemand angelegt → /einrichten
 * - nur OIDC → gleich weiter zum Anbieter (/anmelden/oidc)
 * - nur Home Assistant Ingress (LOKALE_KONTEN=aus, kein OIDC) → klarer Hinweis auf die HA-Seitenleiste
 * - lokale Konten → Benutzername und Passwort, mit OIDC darunter ein Knopf
 *
 * In der Seitenleiste von Home Assistant ist OIDC kein Weg hinein: Der Anbieter
 * schickt zur eigenen Adresse von Styr zurück, die Cookies dafür liegen aber bei
 * Home Assistant. Dort steht stattdessen, wie das Konto Zugang bekommt.
 */
export const load: PageServerLoad = async ({ url, locals, request }) => {
	const weiter = weiter_lesen(url.searchParams.get('weiter'));
	if (locals.benutzer) redirect(303, weiter);
	if (await ist_leer()) redirect(303, '/einrichten');

	const k = anmeldung_konfig();
	const ingress = ingress_konfig();
	const oidc_weg = `/anmelden/oidc${weiter === '/' ? '' : `?weiter=${encodeURIComponent(weiter)}`}`;
	const imIngress = Boolean(locals.ingressPfad);
	const oidc = imIngress ? null : k.oidc;
	// Als App in Home Assistant ohne eingetragene Adresse ist die eigene nur geraten, und dorthin schickte der Anbieter zurück.
	// Dann erst die Seite: Dort sagt AdressHinweis.svelte, was fehlt. Über https stimmt sie. Das sagt der Proxy davor oder der Browser, der den zweiten Kopf nur dann schickt.
	const geraten = !!HA_APP_SLUG && !direkte_origin_lesen() && !request.headers.has('x-forwarded-proto') && !request.headers.has('sec-fetch-mode');
	if (!k.lokal && oidc && !geraten) redirect(303, oidc_weg);
	return {
		weiter,
		lokal: k.lokal,
		oidc: oidc ? { name: oidc.name, weg: oidc_weg } : null,
		nurIngress: !k.lokal && !oidc && ingress.aktiv,
		imIngress,
		entfernt: imIngress && (await ha_entfernt(ha_benutzer_lesen(request.headers)))
	};
};

/** Die Adresse für die Bremse; im Test oder hinter seltsamen Proxys gibt es manchmal keine. */
function adresse_von(getClientAddress: () => string): string {
	try {
		return getClientAddress();
	} catch {
		return 'unbekannt';
	}
}

export const actions: Actions = {
	default: async ({ request, cookies, url, getClientAddress }) => {
		if (!anmeldung_konfig().lokal) return fail(404);
		const d = await request.formData();
		const name = String(d.get('benutzername') ?? '');
		const passwort = String(d.get('passwort') ?? '');
		const weiter = weiter_lesen(String(d.get('weiter') ?? ''));
		if (!name.trim() || !passwort) {
			return fail(400, { name, fehler: 'Bitte Benutzername und Passwort eingeben.' });
		}

		const e = await lokal_anmelden(name, passwort, adresse_von(getClientAddress));
		if (!e.ok) {
			if (e.grund === 'gesperrt') {
				return fail(429, {
					name,
					fehler: `Zu viele Fehlversuche. Bitte in ${wartezeit_text(e.warten_ms)} noch einmal versuchen.`
				});
			}
			return fail(400, { name, fehler: 'Benutzername oder Passwort stimmt nicht.' });
		}

		const { id } = await sitzung_anlegen(e.benutzer.id);
		sitzungs_cookie_setzen(cookies, url, id);
		console.log(`[anmeldung] ${e.benutzer.benutzername} angemeldet (lokal).`);
		redirect(303, weiter);
	}
};
