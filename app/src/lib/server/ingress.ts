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
import { count, eq, sql } from 'drizzle-orm';
import { HA_APP_SLUG, HA_INGRESS, HA_INGRESS_ANMELDUNG, HA_INGRESS_VERTRAUT } from '$app/env/private';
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
	if (!sauber) return null;
	try {
		const u = new URL(sauber);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
		return u.origin;
	} catch {
		return null;
	}
}

/** Seite von Styr in Home Assistant, wenn es dort als App läuft. */
export const ha_seitenpfad = () => (HA_APP_SLUG ? `/hassio/ingress/${HA_APP_SLUG}` : null);

/** Für Tests: direktes `ORIGIN` gezielt setzen (`undefined` stellt `process.env.ORIGIN` wieder her). */
export function direkte_origin_setzen(origin: string | null | undefined): void {
	origin_override = origin;
}

const MUTIERENDE_METHODEN = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const FORMULAR_TYPEN = new Set([
	'application/x-www-form-urlencoded',
	'multipart/form-data',
	'text/plain',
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
 *   `ORIGIN` für den Direktzugriff gesetzt ist.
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
	if (geparst.host.toLowerCase() !== zielHost) return false;

	const fwdProto = request.headers.get('x-forwarded-proto')?.split(',', 1)[0].trim().toLowerCase();
	if (fwdProto) {
		if (fwdProto !== 'http' && fwdProto !== 'https') return false;
		// Downgrade von https auf http ablehnen; https-Origin bei http-X-Forwarded-Proto
		// zulassen (typisch bei HA hinter Reverse-Proxy/Tunnel mit TLS-Terminierung vor Core).
		if (fwdProto === 'https' && geparst.protocol !== 'https:') return false;
	}

	return true;
}

export const INGRESS_EINLADUNG_HINWEIS =
	'Über Home Assistant Ingress lässt sich kein Einladungslink teilen, weil die Ingress-Adresse nur für deine Sitzung gilt. Ohne direkte Adresse (ORIGIN) öffnen weitere Personen Styr einfach über die Seitenleiste von Home Assistant – dafür in den App-Einstellungen „Alle Home-Assistant-Konten“ wählen oder eine direkte Adresse (ORIGIN) hinterlegen.';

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
	if (!ingressPfad) {
		return { adresse: `${urlOrigin}/${art}/${token}`, direktUeberOrigin: false };
	}
	const direkt = direkte_origin_lesen();
	if (direkt) {
		return { adresse: `${direkt}/${art}/${token}`, direktUeberOrigin: true };
	}
	return { adresse: null, hinweis: art === 'passwort' ? INGRESS_PASSWORT_HINWEIS : INGRESS_EINLADUNG_HINWEIS };
}

/** Prüft, ob die anfragende IP zu den vertrauenswürdigen Proxys gehört. */
export function ist_vertraute_ip(ip: string | null | undefined, vertraut: readonly string[]): boolean {
	if (!ip) return false;
	const norm = ip_normalisieren(ip);
	if (!norm) return false;
	return vertraut.some((v) => ip_normalisieren(v) === norm);
}

/**
 * Liest die echte Peer-Adresse (bevorzugt direkt aus dem Node-Socket, damit
 * ein gesetztes `ADDRESS_HEADER=x-forwarded-for` nicht zur Fälschung der
 * Supervisor-IP taugt; Rückfall auf `getClientAddress()` für Dev und Tests).
 */
export function peer_ip_lesen(event: {
	platform?: unknown;
	getClientAddress?: () => string;
}): string | null {
	const sock = (event.platform as { req?: { socket?: { remoteAddress?: string } } } | undefined)
		?.req?.socket?.remoteAddress;
	if (sock) return sock;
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
	const id = headers.get('x-remote-user-id')?.trim();
	if (!id || id.length > 128) return null;
	const name = headers.get('x-remote-user-name')?.trim() || id;
	const anzeige = headers.get('x-remote-user-display-name')?.trim() || name;
	return {
		id,
		benutzername: name.slice(0, 60),
		anzeigename: anzeige.slice(0, 60)
	};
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
				const [zurueck] = await tx
					.update(benutzer)
					.set({ entferntAm: null, anzeigename: ha.anzeigename || vorhanden.anzeigename, zuletztGesehenAm: new Date() })
					.where(eq(benutzer.id, vorhanden.id))
					.returning();
				if (!(await einladung_einloesen(tx, einladungToken, vorhanden.id))) throw new EinladungUngueltigFehler();
				return zurueck;
			})
			.catch((f) => {
				if (f instanceof EinladungUngueltigFehler) return null;
				throw f;
			});
	}
	if (vorhanden) {
		const [aktualisiert] = await db
			.update(benutzer)
			.set({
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

/** Setzt `basis` vor einen absoluten App-Pfad (`/heute` → `/api/hassio_ingress/…/heute`). */
export function pfad_mit_basis(basis: string, ziel: string): string {
	if (!basis || !ziel.startsWith('/') || ziel.startsWith('//')) return ziel;
	if (ziel === basis || ziel.startsWith(`${basis}/`) || ziel.startsWith(`${basis}?`)) return ziel;
	return `${basis}${ziel}`;
}

/** Passt `Path=…` in einem `Set-Cookie`-Wert an den Ingress-Präfix an. */
export function set_cookie_mit_basis(cookieKopf: string, basis: string): string {
	if (!basis) return cookieKopf;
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
 * - `Set-Cookie`-Köpfe werden auf `Path=<basis>/…` eingegrenzt.
 * - SvelteKit-Action- und `__data.json`-JSON-Antworten mit `location` erhalten
 *   ebenfalls den Präfix, damit `use:enhance` und der Client-Router im Ingress bleiben.
 * - SSE-Ströme (`text/event-stream`) und andere Antworten bleiben unangetastet.
 */
export async function antwort_fuer_ingress(
	antwort: Response,
	basis: string,
	ist_action_oder_data: boolean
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
			koepfe.append('set-cookie', set_cookie_mit_basis(c, basis));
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
