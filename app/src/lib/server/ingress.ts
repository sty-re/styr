/**
 * Home Assistant Ingress (Laufzeit-Basis-Pfad und Anmeldung über Supervisor-Köpfe).
 *
 * Nur aktiv, wenn `HA_INGRESS=an` UND die TCP-Gegenstelle in `HA_INGRESS_VERTRAUT`
 * steht (Standard: `172.30.32.2`, der Home Assistant Supervisor). Ohne beides
 * werden `X-Ingress-Path` und `X-Remote-User-*` vollständig ignoriert.
 *
 * Zusammenspiel mit SvelteKit 3:
 * SvelteKit 3 rendert Assets und Boot-Skripte bei Standardeinstellung
 * `paths.relative: true` bereits relativ (`./_app/…`, `../_app/…`) und berechnet
 * im Browser `base = new URL(".", location).pathname.slice(0, -1)` automatisch
 * als `/api/hassio_ingress/<token>`. Dieser Helfer ergänzt die Serverseite:
 * Weiterleitungen (HTTP 3xx und SvelteKit-Action-/Data-JSON), Cookie-Pfade
 * (`Path=…`) und die Anmeldung über `X-Remote-User-*`.
 */
import { json } from '@sveltejs/kit';
import { and, count, eq, isNotNull, ne, sql } from 'drizzle-orm';
import { HA_APP_SLUG, HA_INGRESS, HA_INGRESS_ANMELDUNG, HA_INGRESS_VERTRAUT } from '$app/env/private';
import { ADRESSE_EINTRAGEN, EINLADUNG_HINWEIS } from '#lib/ha_app';
import { ist_ha_panel } from '#lib/verbund';
import { db } from './db';
import { benutzer, type Benutzer } from './db/schema';
import { einladung_einloesen } from './einladung';

/** Dieselbe Advisory-Sperre wie in `konten.ts` ("styr"). */
const ERSTES_KONTO = 0x73747972;

export type IngressKonfig = {
	aktiv: boolean;
	vertraut: string[];
	anmeldung: 'eingeladen' | 'alle';
};

export type HaBenutzer = {
	id: string;
	benutzername: string;
	anzeigename: string;
};

let konfig_override: IngressKonfig | undefined;
let origin_override: string | null | undefined;

/** Normalisiert IP-Adressen (entfernt IPv4-in-IPv6-Präfix `::ffff:`). */
export function ip_normalisieren(ip: string): string {
	return ip.trim().replace(/^::ffff:/i, '').toLowerCase();
}

export function ingress_konfig(): IngressKonfig {
	if (konfig_override) return konfig_override;
	return {
		aktiv: HA_INGRESS === 'an',
		vertraut: (HA_INGRESS_VERTRAUT ?? ['172.30.32.2']).map(ip_normalisieren),
		anmeldung: HA_INGRESS_ANMELDUNG ?? 'eingeladen'
	};
}

/** Für Tests: Ingress-Konfiguration gezielt umschalten. */
export function ingress_konfig_setzen(k: IngressKonfig | undefined): void {
	konfig_override = k
		? { ...k, vertraut: k.vertraut.map(ip_normalisieren) }
		: undefined;
}

/**
 * Liest das fest konfigurierte `ORIGIN` (z. B. `https://styr.example.org`),
 * unter dem Styr direkt erreichbar ist. Leer/ungültig → `null`.
 */
export function direkte_origin_lesen(): string | null {
	const roh = origin_override !== undefined ? origin_override : process.env.ORIGIN;
	if (!roh) return null;
	const sauber = roh.trim().replace(/\/+$/, '');
	if (!sauber || ist_ha_panel(sauber)) return null;
	try {
		const u = new URL(sauber);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
		return u.origin;
	} catch {
		return null;
	}
}

/**
 * Unter welcher Adresse ein anderes Gerät Styr erreicht: für Links, Kurzbefehle, das
 * Kalender-Abo und Scanstationen. In der Seitenleiste ist `url.origin` ohne ORIGIN die Adresse
 * von Home Assistant. `null`: Styr kennt seine eigene nicht (lib/ha_app.ts sagt, was zu tun ist).
 */
export const direkte_adresse = (urlOrigin: string, ingressPfad: string | undefined): string | null =>
	ingressPfad ? direkte_origin_lesen() : urlOrigin;

/** Seite von Styr in Home Assistant, wenn es dort als App läuft. */
export const ha_seitenpfad = () => (HA_APP_SLUG ? `/app/${HA_APP_SLUG}` : null);

/** Für Tests: direktes `ORIGIN` gezielt setzen (`undefined` stellt `process.env.ORIGIN` wieder her). */
export function direkte_origin_setzen(origin: string | null | undefined): void {
	origin_override = origin;
}

const MUTIERENDE_METHODEN = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const FORMULAR_TYPEN = new Set([
	'application/x-www-form-urlencoded',
	'multipart/form-data',
	'text/plain',
	// Ein Verweis mit `ping` schickt auch das von einer fremden Seite aus.
	'text/ping',
	'application/x-sveltekit-formdata'
]);

function ist_formular_anfrage(request: Request): boolean {
	if (!MUTIERENDE_METHODEN.has(request.method)) return false;
	const ct = request.headers.get('content-type');
	if (!ct) return true;
	const medientyp = ct.split(';', 1)[0].trim().toLowerCase();
	return FORMULAR_TYPEN.has(medientyp);
}

/**
 * Prüft CSRF-Herkunft (entspricht SvelteKits eigener Prüfung, erweitert um
 * vertrauenswürdiges Home Assistant Ingress):
 * - Gilt für mutierende Formular-Anfragen (POST/PUT/PATCH/DELETE ohne Content-Type
 *   oder mit Formular-Content-Type). API-Aufrufe mit `Authorization: Bearer …` und
 *   ohne Formular-Content-Type (z. B. leeres `POST /api/v1/liste/aufraeumen`) bleiben frei.
 * - Normalfall: `Origin` muss exakt `url.origin` entsprechen.
 * - Bei `HA_INGRESS=an`, vertrauenswürdiger Supervisor-IP und gültigem `X-Ingress-Path`:
 *   akzeptiert zusätzlich einen `Origin`, dessen Host (und falls mitgesendet Protokoll)
 *   zum weitergeleiteten `X-Forwarded-Host` (oder `Host`) passt – auch wenn ein festes
 *   `ORIGIN` für den Direktzugriff gesetzt ist. Der Port muss nicht passen: Ein Proxy vor
 *   Home Assistant reicht oft nur den Namen weiter.
 * - Dort gilt auch `Origin: null`. Home Assistant schickt mit jeder Antwort
 *   `Referrer-Policy: no-referrer`, und dann nennt der Browser bei einem Formular, das er
 *   selbst abschickt, bevor das Skript da ist, keine Herkunft. Eine fremde Seite kommt so
 *   nicht herein: Sie kennt den Sitzungspfad nicht, und das Cookie von Home Assistant
 *   bekommt sie nicht mit (`SameSite=Strict`).
 * - Sagt der Browser selbst, dass es dieselbe Seite ist (`Sec-Fetch-Site`, nur über https und
 *   auf localhost), genügt das: Manche Proxys nennen Home Assistant nur einen inneren Namen.
 */
export function csrf_erlaubt(
	request: Request,
	url: URL,
	ingressVertraut: boolean,
	ingressPfad: string
): boolean {
	if (!ist_formular_anfrage(request)) return true;

	// API-Aufrufe mit Bearer-Schlüssel (nicht Cookie-gebunden) ohne Formular-Body zulassen.
	const ct = request.headers.get('content-type');
	if (
		url.pathname.startsWith('/api/') &&
		!ct &&
		/^Bearer\s+\S+$/i.test(request.headers.get('authorization')?.trim() ?? '')
	) {
		return true;
	}

	const requestOrigin = request.headers.get('origin');
	if (!requestOrigin) return false;
	if (requestOrigin === url.origin) return true;

	if (!ingressVertraut || !ingressPfad) return false;

	const sagt_der_browser = request.headers.get('sec-fetch-site');
	if (sagt_der_browser === 'same-origin') return true;
	if (requestOrigin === 'null') return sagt_der_browser === null;

	let geparst: URL;
	try {
		geparst = new URL(requestOrigin);
	} catch {
		return false;
	}
	if (geparst.protocol !== 'http:' && geparst.protocol !== 'https:') return false;

	const fwdHostRoh = request.headers.get('x-forwarded-host');
	const hostRoh = fwdHostRoh !== null ? fwdHostRoh : request.headers.get('host');
	const zielHost = hostRoh?.split(',', 1)[0].trim().toLowerCase();
	if (!zielHost) return false;
	if (geparst.host.toLowerCase() !== zielHost && !(sagt_der_browser === null && geparst.hostname.toLowerCase() === zielHost.replace(/:\d+$/, ''))) return false;

	const fwdProto = request.headers.get('x-forwarded-proto')?.split(',', 1)[0].trim().toLowerCase();
	if (fwdProto) {
		if (fwdProto !== 'http' && fwdProto !== 'https') return false;
		// Downgrade von https auf http ablehnen; https-Origin bei http-X-Forwarded-Proto
		// zulassen (typisch bei HA hinter Reverse-Proxy/Tunnel mit TLS-Terminierung vor Core).
		if (fwdProto === 'https' && geparst.protocol !== 'https:') return false;
	}

	return true;
}

const NUR_HIER = /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:|$)/;
/**
 * Die Antwort auf ein Formular, das `csrf_erlaubt()` nicht durchlässt. Fremd ist die Seite dahinter selten: Meist kommt jemand nach einem
 * Umzug über das alte Lesezeichen, ist dort noch angemeldet, sieht alles und kann nichts ändern. Dann steht dabei, wo es weitergeht. Das
 * sagt der Server und nicht die Seite: Lag sie beim Umzug schon offen, kennt nur er die neue Adresse. Als Ergebnis einer Aktion steht
 * der Satz da, wo auch andere Fehler stehen.
 */
export function formular_ablehnen(request: Request, pfad: string, ingressPfad: string): Response {
	const hier = request.headers.get('origin');
	const eigene = direkte_origin_lesen();
	const fremd = !hier || hier === 'null' || ['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site') ?? '');
	let fehler: string | null = null;
	// In der Seitenleiste gehört die Adresse zu Home Assistant.
	if (!fremd && !ingressPfad && hier !== eigene) {
		// localhost aus der Vorlage führt nur am Server selbst ans Ziel.
		const erreichbar = eigene && (!NUR_HIER.test(eigene) || NUR_HIER.test(hier)) ? eigene : null;
		// Vor der Anmeldung steht auf der Seite schon, was zu tun ist (AdressHinweis.svelte).
		const weiter = /^\/(einrichten|anmelden|einladung|passwort|verbinden)(\/|$)/.test(pfad) ? '' : erreichbar ? ` Öffne ${erreichbar}.` : ` ${HA_APP_SLUG ? ADRESSE_EINTRAGEN : 'Trag sie auf dem Server als ORIGIN ein.'}`;
		fehler = `Unter dieser Adresse nimmt Styr nichts an.${weiter}`;
	}
	const text = fehler ?? `Cross-site ${request.method} form submissions are forbidden`;
	// Der Browser hat selbst abgeschickt, bevor das Skript da war.
	if (request.headers.get('accept')?.includes('text/html')) return new Response(text, { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } });
	// `data` so verpackt, wie SvelteKit das Ergebnis einer Aktion verschickt.
	return json(fehler ? { type: 'failure', status: 403, data: JSON.stringify([{ fehler: 1 }, fehler]), fehler } : { message: text }, { status: 403 });
}

export const INGRESS_PASSWORT_HINWEIS =
	'Über Home Assistant Ingress lässt sich kein Link zum neuen Passwort teilen, weil die Ingress-Adresse nur für deine Sitzung gilt. Dafür in den App-Einstellungen eine direkte Adresse (ORIGIN) hinterlegen.';

/**
 * Baut die Adresse eines Links für eine andere Person (Einladung oder neues
 * Passwort) so, dass sie ihn wirklich öffnen kann:
 * - Direktzugriff: `${urlOrigin}/${art}/${token}`.
 * - Über Ingress mit gesetztem `ORIGIN`: `${direkteOrigin}/${art}/${token}` (ohne Ingress-Token).
 * - Über Ingress ohne `ORIGIN`: kein teilbarer Link möglich → `adresse: null` mit Erklärung.
 */
export function einladungs_adresse_bauen(
	token: string,
	urlOrigin: string,
	ingressPfad: string,
	art: 'einladung' | 'passwort' = 'einladung'
): { adresse: string; direktUeberOrigin: boolean } | { adresse: null; hinweis: string } {
	const direkt = direkte_adresse(urlOrigin, ingressPfad);
	if (direkt) return { adresse: `${direkt}/${art}/${token}`, direktUeberOrigin: Boolean(ingressPfad) };
	return { adresse: null, hinweis: art === 'passwort' ? INGRESS_PASSWORT_HINWEIS : EINLADUNG_HINWEIS };
}

/** Prüft, ob die anfragende IP zu den vertrauenswürdigen Proxys gehört. */
export function ist_vertraute_ip(ip: string | null | undefined, vertraut: readonly string[]): boolean {
	if (!ip) return false;
	const norm = ip_normalisieren(ip);
	if (!norm) return false;
	return vertraut.some((v) => ip_normalisieren(v) === norm);
}

/**
 * Liest die echte Peer-Adresse, direkt aus dem Node-Socket: Mit
 * `ADDRESS_HEADER=x-forwarded-for` nennt `getClientAddress()`, was in der
 * Anfrage steht, und damit gäbe sich jeder als Supervisor aus. Trennt die
 * Gegenseite sofort wieder, hat der Socket keine Adresse mehr. Dann ist sie
 * unbekannt. Nur in Dev und Tests, wo es keinen gibt, zählt `getClientAddress()`.
 */
export function peer_ip_lesen(event: {
	platform?: unknown;
	getClientAddress?: () => string;
}): string | null {
	const { req } = (event.platform ?? {}) as { req?: { socket?: { remoteAddress?: string } } };
	if (req) return req.socket?.remoteAddress ?? null;
	try {
		return event.getClientAddress?.() ?? null;
	} catch {
		return null;
	}
}

/**
 * Prüft und bereinigt `X-Ingress-Path` (z. B. `/api/hassio_ingress/abc123`).
 * Lehnt fremde Ursprünge (`//`), Pfadwechsel (`..`) und Steuer-/HTML-Zeichen ab.
 * Liefert immer ohne abschließenden Schrägstrich, oder `''`.
 */
export function ingress_pfad_pruefen(roh: string | null | undefined): string {
	if (!roh) return '';
	const sauber = roh.trim().replace(/\/+$/, '');
	if (!sauber) return '';
	if (!sauber.startsWith('/') || sauber.startsWith('//')) return '';
	if (sauber.includes('..') || sauber.includes('\\')) return '';
	if (/[\s"'<>`\r\n\0]/.test(sauber)) return '';
	return sauber;
}

/** Liest die HA-Supervisor-Benutzerköpfe aus einer Anfrage. */
export function ha_benutzer_lesen(headers: Headers): HaBenutzer | null {
	/** Home Assistant schickt UTF-8, Node liest Kopfzeilen als Latin-1: Aus „Jörg“ wurde „JÃ¶rg“. */
	const lies = (n: string) => {
		const roh = headers.get(n) ?? '';
		const t = Buffer.from(roh, 'latin1').toString('utf8');
		return (t.includes('\ufffd') ? roh : t).trim();
	};
	const id = lies('x-remote-user-id');
	if (!id || id.length > 128) return null;
	const name = lies('x-remote-user-name') || id;
	const anzeige = lies('x-remote-user-display-name') || name;
	return {
		id,
		benutzername: name.slice(0, 60),
		anzeigename: anzeige.slice(0, 60)
	};
}

/** Repariert nur den bekannten Latin-1-Schaden, wenn Home Assistant den richtigen Namen bestätigt. */
function ha_benutzername_berichtigen(alt: string, aktuell: string): string | null {
	const repariert = Buffer.from(alt, 'latin1').toString('utf8');
	return repariert !== alt && !repariert.includes('\ufffd') && repariert === aktuell ? repariert : null;
}

/**
 * Verknüpft eine HA-Benutzer-ID mit dem bestehenden Styr-Konto oder legt nach
 * denselben Regeln wie bei OIDC ein neues an:
 * - Bestehende `ha_benutzer_id` darf (Name wird aufgefrischt), außer die Person
 *   wurde entfernt: Dann nimmt sie nur eine gültige Einladung wieder auf.
 * - Erstes Konto in einem leeren Styr wird immer angelegt (unter Advisory-Sperre).
 * - Mit gültiger Einladung wird ein Konto angelegt und die Einladung eingelöst.
 * - Bei `HA_INGRESS_ANMELDUNG=alle` erhält jede HA-Person automatisch ein Konto.
 * - Bei `HA_INGRESS_ANMELDUNG=eingeladen` ohne Einladung gibt es `null`.
 */
export async function ha_benutzer_zulassen(
	ha: HaBenutzer,
	einladungToken: string | null = null,
	konfig: IngressKonfig = ingress_konfig()
): Promise<Benutzer | null> {
	const [vorhanden] = await db
		.select()
		.from(benutzer)
		.where(eq(benutzer.haBenutzerId, ha.id))
		.limit(1);
	if (vorhanden?.entferntAm) {
		// Aus dem Haushalt entfernt (styr-intern #94): wie bei OIDC nimmt nur eine
		// Einladung sie wieder auf, auch HA_INGRESS_ANMELDUNG=alle nicht.
		if (!einladungToken) return null;
		return db
			.transaction(async (tx) => {
				// Erst einlösen, wie in konten.ts.
				if (!(await einladung_einloesen(tx, einladungToken, vorhanden.id))) throw new EinladungUngueltigFehler();
				const [zurueck] = await tx
					.update(benutzer)
					.set({ entferntAm: null, anzeigename: ha.anzeigename || vorhanden.anzeigename, zuletztGesehenAm: new Date() })
					.where(eq(benutzer.id, vorhanden.id))
					.returning();
				return zurueck;
			})
			.catch((f) => {
				if (f instanceof EinladungUngueltigFehler) return null;
				throw f;
			});
	}
	if (vorhanden) {
		const namensKorrektur = ha_benutzername_berichtigen(vorhanden.benutzername, ha.benutzername);
		const [konflikt] = namensKorrektur && vorhanden.passwortHash
			? await db
					.select({ id: benutzer.id })
					.from(benutzer)
					.where(
						and(
							ne(benutzer.id, vorhanden.id),
							isNotNull(benutzer.passwortHash),
							sql`lower(${benutzer.benutzername}) = lower(${namensKorrektur})`
						)
					)
					.limit(1)
			: [];
		const [aktualisiert] = await db
			.update(benutzer)
			.set({
				...(namensKorrektur && !konflikt ? { benutzername: namensKorrektur } : {}),
				anzeigename: ha.anzeigename || vorhanden.anzeigename,
				zuletztGesehenAm: new Date()
			})
			.where(eq(benutzer.id, vorhanden.id))
			.returning();
		return aktualisiert ?? vorhanden;
	}

	return db.transaction(async (tx) => {
		await tx.execute(sql`select pg_advisory_xact_lock(${ERSTES_KONTO})`);
		const [inzwischen] = await tx
			.select()
			.from(benutzer)
			.where(eq(benutzer.haBenutzerId, ha.id))
			.limit(1);
		if (inzwischen) return inzwischen;

		const [{ n }] = await tx.select({ n: count() }).from(benutzer);
		const anlegen = async () => {
			const [neu] = await tx
				.insert(benutzer)
				.values({
					haBenutzerId: ha.id,
					benutzername: ha.benutzername,
					anzeigename: ha.anzeigename,
					zuletztGesehenAm: new Date()
				})
				.returning();
			return neu;
		};

		if (einladungToken) {
			const b = await anlegen();
			if (!(await einladung_einloesen(tx, einladungToken, b.id))) {
				// Einladung ungültig: Transaktion sauber zurückrollen lassen.
				throw new EinladungUngueltigFehler();
			}
			return b;
		}

		if (n === 0 || konfig.anmeldung === 'alle') {
			return anlegen();
		}

		return null;
	}).catch((f) => {
		if (f instanceof EinladungUngueltigFehler) return null;
		throw f;
	});
}

class EinladungUngueltigFehler extends Error {}

/** Hat jemand die Person hinter diesem Konto aus dem Haushalt entfernt? Dann hilft keine Option der App, nur „Zurückholen“. */
export async function ha_entfernt(ha: HaBenutzer | null): Promise<boolean> {
	if (!ha) return false;
	const [b] = await db.select({ am: benutzer.entferntAm }).from(benutzer).where(eq(benutzer.haBenutzerId, ha.id)).limit(1);
	return !!b?.am;
}

/** Setzt `basis` vor einen absoluten App-Pfad (`/heute` → `/api/hassio_ingress/…/heute`). */
export function pfad_mit_basis(basis: string, ziel: string): string {
	if (!basis || !ziel.startsWith('/') || ziel.startsWith('//')) return ziel;
	if (ziel === basis || ziel.startsWith(`${basis}/`) || ziel.startsWith(`${basis}?`)) return ziel;
	return `${basis}${ziel}`;
}

/**
 * Steht vor Home Assistant HTTPS? `event.url` sagt es nicht: Mit einem festen `ORIGIN` gilt überall dessen Protokoll, auch wenn der
 * Browser Home Assistant über http geöffnet hat.
 */
export const browser_ueber_https = (kopf: Headers) => kopf.get('x-forwarded-proto')?.split(',', 1)[0].trim().toLowerCase() === 'https';

/** Passt `Path=…` in einem `Set-Cookie`-Wert an den Ingress-Präfix an. Ohne HTTPS fällt `Secure` weg, sonst verwirft der Browser das Cookie. */
export function set_cookie_mit_basis(cookieKopf: string, basis: string, https = true): string {
	if (!basis) return cookieKopf;
	if (!https) cookieKopf = cookieKopf.replace(/;\s*secure(?=\s*(;|$))/i, '');
	if (!/;\s*path=/i.test(cookieKopf)) {
		return `${cookieKopf}; Path=${basis}/`;
	}
	return cookieKopf.replace(/(;\s*path=)([^;]*)/i, (_m, schluessel: string, wert: string) => {
		const p = wert.trim() || '/';
		if (p === basis || p.startsWith(`${basis}/`)) return `${schluessel}${p}`;
		if (p === '/') return `${schluessel}${basis}/`;
		if (p.startsWith('/')) return `${schluessel}${basis}${p}`;
		return `${schluessel}${basis}/${p}`;
	});
}

/**
 * Passt eine Server-Antwort für den Betrieb hinter `X-Ingress-Path` an:
 * - HTTP-3xx-`Location`-Köpfe erhalten den Präfix.
 * - `Set-Cookie`-Köpfe werden auf `Path=<basis>/…` eingegrenzt, ohne `https` auch ohne `Secure`.
 * - SvelteKit-Action- und `__data.json`-JSON-Antworten mit `location` erhalten
 *   ebenfalls den Präfix, damit `use:enhance` und der Client-Router im Ingress bleiben.
 * - SSE-Ströme (`text/event-stream`) und andere Antworten bleiben unangetastet.
 */
export async function antwort_fuer_ingress(
	antwort: Response,
	basis: string,
	ist_action_oder_data: boolean,
	https = true
): Promise<Response> {
	if (!basis) return antwort;

	const loc = antwort.headers.get('location');
	const cookies = antwort.headers.getSetCookie?.() ?? [];
	const art = antwort.headers.get('content-type') ?? '';
	const braucht_json = ist_action_oder_data && art.includes('application/json');

	const neue_loc = loc ? pfad_mit_basis(basis, loc) : null;
	const aendert_loc = neue_loc !== null && neue_loc !== loc;
	const aendert_cookies = cookies.length > 0;

	if (!aendert_loc && !aendert_cookies && !braucht_json) {
		return antwort;
	}

	const koepfe = new Headers(antwort.headers);
	if (aendert_loc && neue_loc) {
		koepfe.set('location', neue_loc);
	}
	if (aendert_cookies) {
		koepfe.delete('set-cookie');
		for (const c of cookies) {
			koepfe.append('set-cookie', set_cookie_mit_basis(c, basis, https));
		}
	}

	if (braucht_json) {
		const text = await antwort.text();
		let neu_text = text;
		try {
			const daten = JSON.parse(text) as Record<string, unknown>;
			if (daten && typeof daten === 'object' && !Array.isArray(daten) && typeof daten.location === 'string') {
				const umgeschrieben = pfad_mit_basis(basis, daten.location);
				if (umgeschrieben !== daten.location) {
					daten.location = umgeschrieben;
					neu_text = JSON.stringify(daten);
					koepfe.delete('content-length');
				}
			}
		} catch {
			// Kein umzuschreibendes JSON
		}
		return new Response(neu_text, {
			status: antwort.status,
			statusText: antwort.statusText,
			headers: koepfe
		});
	}

	return new Response(antwort.body, {
		status: antwort.status,
		statusText: antwort.statusText,
		headers: koepfe
	});
}
