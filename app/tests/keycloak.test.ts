/**
 * OIDC gegen einen echten Anbieter: Keycloak im Container
 * (werkzeuge/keycloak-test.sh startet ihn mit tests/keycloak/realm.json).
 * Ohne STYR_KEYCLOAK_URL wird übersprungen.
 *
 * Gespielt wird der ganze Weg: Anmeldung beginnen, das Login-Formular
 * von Keycloak ausfüllen wie ein Browser (Cookies mitführen), Code
 * tauschen, Konto anlegen, täglicher Abgleich per Refresh-Token und
 * Userinfo, Abmelden mit Widerruf.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import * as oidc from 'openid-client';
import { db } from '#lib/server/db';
import { benutzer, sitzung } from '#lib/server/db/schema';
import { konfig_setzen } from '#lib/server/anmeldung_konfig';
import {
	anmeldung_abschliessen,
	anmeldung_beginnen,
	sitzung_anlegen,
	sitzung_beenden,
	sitzungs_hash
} from '#lib/server/auth';
import { abgleichen } from '#lib/server/abgleich';
import { hole_konfiguration } from '#lib/server/anbieter';
import { oidc_zulassen } from '#lib/server/konten';
import { grund_von } from '#lib/server/anmeldefehler';

/** Auf den Widerruf wartet das Abmelden nicht. Hier muss man sehen, wann er durch ist. */
vi.mock('openid-client', async (echt) => {
	const alles = await echt<typeof oidc>();
	return { ...alles, tokenRevocation: vi.fn(alles.tokenRevocation) };
});

const BASIS = process.env.STYR_KEYCLOAK_URL;
const RUECKRUF = 'http://127.0.0.1:5199/anmelden/rueckruf';

/** Ein Browser in klein: folgt keinen Weiterleitungen von selbst und behält Cookies. */
function browser() {
	const kekse = new Map<string, string>();
	return async (adresse: string, init: RequestInit = {}) => {
		const antwort = await fetch(adresse, {
			...init,
			redirect: 'manual',
			headers: {
				...(init.headers as Record<string, string>),
				cookie: [...kekse].map(([k, v]) => `${k}=${v}`).join('; ')
			}
		});
		for (const zeile of antwort.headers.getSetCookie()) {
			const [paar] = zeile.split(';');
			const i = paar.indexOf('=');
			kekse.set(paar.slice(0, i).trim(), paar.slice(i + 1).trim());
		}
		return antwort;
	};
}

const entities = (s: string) => s.replaceAll('&amp;', '&').replaceAll('&#x2F;', '/').replaceAll('&#47;', '/');

/** Anmeldung beginnen und das Formular als anna abschicken; gibt die Rücksprungadresse zurück. */
async function einloggen() {
	const beginn = await anmeldung_beginnen(RUECKRUF);
	const holen = browser();
	let antwort = await holen(beginn.ziel);
	while (antwort.status >= 300 && antwort.status < 400) {
		antwort = await holen(new URL(antwort.headers.get('location')!, beginn.ziel).href);
	}
	expect(antwort.status).toBe(200);
	const html = await antwort.text();
	const formular = /<form[^>]*id="kc-form-login"[^>]*>/.exec(html)?.[0];
	const aktion = formular && /action="([^"]+)"/.exec(formular)?.[1];
	expect(aktion, 'Login-Formular von Keycloak').toBeTruthy();
	antwort = await holen(entities(aktion!), {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ username: 'anna', password: 'anna-passwort-123', credentialId: '' })
	});
	expect(antwort.status).toBe(302);
	return { ...beginn, zurueck: new URL(antwort.headers.get('location')!) };
}

const KEYCLOAK = {
	client_id: 'styr',
	client_secret: 'styr-test-geheim',
	name: 'Keycloak',
	anmeldung: 'eingeladen' as const,
	gruppen: [],
	emails: []
};

describe.skipIf(!BASIS)('OIDC gegen Keycloak', () => {
	afterAll(() => konfig_setzen(undefined));

	it('meldet an, legt das erste Konto an, gleicht ab und widerruft beim Abmelden', async () => {
		konfig_setzen({ oidc: { ...KEYCLOAK, issuer: `${BASIS}/realms/styr` }, lokal: false });

		// 1.–2. Beginnen (offline_access, weil Keycloak es anbietet) und das Formular ausfüllen.
		const { ziel, code_verifier, state, zurueck } = await einloggen();
		expect(new URL(ziel).searchParams.get('scope')).toBe('openid profile email offline_access');
		expect(zurueck.origin + zurueck.pathname).toBe(RUECKRUF);

		// 3. Code tauschen, Ansprüche lesen.
		const a = await anmeldung_abschliessen(zurueck, code_verifier, state);
		expect(a).toMatchObject({
			benutzername: 'anna',
			anzeigename: 'Anna Test',
			email: 'anna@example.org',
			email_bestaetigt: true,
			bild_url: null
		});
		expect(a.refresh_token).toBeTruthy();

		// 4. Leeres Styr: Die erste Anmeldung legt das erste Konto an.
		const person = await oidc_zulassen(a);
		expect(person.oidcSub).toBe(a.sub);
		const { id } = await sitzung_anlegen(person.id, a.refresh_token);

		// 5. Täglicher Abgleich: Refresh-Token tauschen, Userinfo holen, Name zurückholen.
		await db.update(benutzer).set({ anzeigename: 'Veraltet' }).where(eq(benutzer.id, person.id));
		const [veraltet] = await db.select().from(benutzer).where(eq(benutzer.id, person.id));
		expect(await abgleichen(veraltet)).toBe(true);
		const [frisch] = await db.select().from(benutzer).where(eq(benutzer.id, person.id));
		expect(frisch.anzeigename).toBe('Anna Test');
		expect(frisch.abgeglichenAm).not.toBeNull();
		const [s] = await db.select().from(sitzung).where(eq(sitzung.id, sitzungs_hash(id)));
		// Keycloak rotiert das Token (revokeRefreshToken im Realm), Styr hat das neue.
		expect(s.refreshToken).toBeTruthy();
		expect(s.refreshToken).not.toBe(a.refresh_token);

		// 6. Abmelden: Sitzung weg, Token bei Keycloak widerrufen.
		await sitzung_beenden(id);
		expect(await db.select().from(sitzung)).toHaveLength(0);
		// Nicht mit dem Token nachfragen, bis es so weit ist: Es gilt nur einmal, beim zweiten Mal lehnte Keycloak es auch ohne Widerruf ab.
		await vi.waitFor(() => expect(oidc.tokenRevocation).toHaveResolved(), 5000);
		await expect(oidc.refreshTokenGrant(await hole_konfiguration(), s.refreshToken!)).rejects.toMatchObject({
			error: 'invalid_grant'
		});
	});

	it('erkennt ein falsches Client-Secret als invalid_client', async () => {
		konfig_setzen({ oidc: { ...KEYCLOAK, client_secret: 'falsch', issuer: `${BASIS}/realms/styr` }, lokal: false });
		const { code_verifier, state, zurueck } = await einloggen();
		const fehler = await anmeldung_abschliessen(zurueck, code_verifier, state).catch((f) => f);
		expect(grund_von(fehler)).toBe('client');
	});
});
