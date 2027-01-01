import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { json, redirect, type RequestEvent } from '@sveltejs/kit';
import { dev } from '$app/env';
import { HA_APP_SLUG, SCHEIN_BENUTZER } from '$app/env/private';
import {
	SITZUNGS_COOKIE,
	benutzer_nach_namen,
	benutzer_uebernehmen,
	sitzung_pruefen,
	sitzungs_cookie_setzen
} from '#lib/server/auth';
import { adresse_von } from '#lib/server/absender';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { abgleich_wenn_faellig, alle_wenn_faellig } from '#lib/server/abgleich';
import { erlaubt as ha_erlaubt } from '#lib/server/ha_freigaben';
import { bereich_reicht, klopfschluessel_loeschen, schluessel_aufloesen, type SchluesselBereich } from '#lib/server/api_schluessel';
import { STATION_COOKIE, station_darf, station_pruefen, stationen_an, stations_cookie_optionen } from '#lib/server/station_geraet';
import { koppeln_bremsen, waage_pruefen, waagen_an } from '#lib/server/waage_geraet';
import { akzent_css, akzent_oder_standard } from '#lib/akzente';
import { db_schliessen } from '#lib/server/db';
import { ki_beschreiben } from '#lib/server/ki_konfig';
import { kochen_laden, kochen_sichern, kochen_stoppen } from '#lib/server/kochen';
import { alle_stroeme_schliessen } from '#lib/server/live';
import { fuers_log } from '#lib/server/log';
import { metriken_starten, metriken_stoppen } from '#lib/server/metriken';
import { morgen_starten, morgen_stoppen } from '#lib/server/morgen';
import { off_an, produktbilder_nachziehen } from '#lib/server/open_food_facts';
import { rezepte_umziehen } from '#lib/server/rezept_umzug';
import { zu_gross } from '#lib/server/zu_gross';
import { verbund_nachholen } from '#lib/server/verbund';
import {
	antwort_fuer_ingress,
	browser_ueber_https,
	csrf_erlaubt,
	direkte_origin_lesen,
	formular_ablehnen,
	ha_benutzer_lesen,
	ha_benutzer_zulassen,
	ingress_konfig,
	ingress_pfad_pruefen,
	ist_vertraute_ip,
	peer_ip_lesen,
	pfad_mit_basis
} from '#lib/server/ingress';

let off_zeitgeber: ReturnType<typeof setTimeout> | undefined;
let verbund_zeitgeber: ReturnType<typeof setTimeout> | undefined;
let verbund_taeglich: ReturnType<typeof setInterval> | undefined;
let shutdown_registriert = false;

/**
 * Beendet Zeitgeber, offene SSE-Ströme und den Postgres-Pool sauber
 * (ausgelöst durch `sveltekit:shutdown` bei SIGTERM/SIGINT).
 */
export async function herunterfahren(): Promise<void> {
	if (off_zeitgeber) {
		clearTimeout(off_zeitgeber);
		off_zeitgeber = undefined;
	}
	clearTimeout(verbund_zeitgeber);
	clearInterval(verbund_taeglich);
	alle_stroeme_schliessen();
	metriken_stoppen();
	morgen_stoppen();
	kochen_stoppen();
	// Höchstens drei Sekunden: Ist die Datenbank weg, soll Styr trotzdem ausgehen.
	await Promise.race([kochen_sichern(), new Promise<void>((r) => setTimeout(r, 3000).unref())]);
	await db_schliessen();
}

/**
 * Zeitgeber je Prozess: Zahlen nach VictoriaMetrics (nur mit METRIK_URL)
 * und die Morgenmitteilung (nur mit VAPID-Schlüsseln). Eine halbe Minute
 * nach dem Start holt Styr fehlende Produktfotos nach
 * (lib/server/produktbild.ts), im Hintergrund und nur mit
 * OPEN_FOOD_FACTS=an. Vorher ziehen alte Rezepte in Schritte um
 * (lib/server/rezept_umzug.ts); solange nimmt der Server nichts an.
 */
export const init: ServerInit = async () => {
	// Wirft mit einer Anleitung, wenn die Anmeldung nicht stimmig
	// eingerichtet ist (OIDC halb, oder gar kein Weg hinein).
	const anmeldung = anmeldung_konfig();
	const ingress = ingress_konfig();
	console.log(
		`Styr: Anmeldung ${[anmeldung.lokal && 'mit lokalen Konten', anmeldung.oidc && `über ${anmeldung.oidc.name} (${anmeldung.oidc.issuer})`, ingress.aktiv && `über Home Assistant Ingress (vertraut: ${ingress.vertraut.join(', ')})`].filter(Boolean).join(' und ')}.`
	);
	// Wirft ebenso, wenn dazu etwas fehlt. Schlüssel nennt der Satz nie.
	const lesen = ki_beschreiben();
	if (lesen) console.log(`Styr: ${lesen}`);
	await rezepte_umziehen();
	// Wer gerade kocht, soll vom Neustart nichts merken.
	await kochen_laden();
	void klopfschluessel_loeschen().catch((f) => console.warn('Styr: Schlüssel vom Anklopfen blieben liegen:', fuers_log(f)));
	metriken_starten();
	morgen_starten();
	if (off_an()) {
		off_zeitgeber = setTimeout(() => {
			off_zeitgeber = undefined;
			produktbilder_nachziehen()
				.then((n) => n > 0 && console.log(`Styr: ${n} Produktfotos von Open Food Facts nachgeholt.`))
				.catch((f) => console.error('Styr: Produktfotos nachholen ging nicht:', fuers_log(f)));
		}, 30_000);
		off_zeitgeber.unref?.();
	}
	// Hat Styr eine neue Adresse bekommen, erfährt Pleje sie so. Gefragt antwortet Pleje aus einem Stand, der bis zu 30 Sekunden alt ist, und der soll von nach dem Umzug sein.
	const nachsehen = () => void verbund_nachholen().catch((f) => console.warn('Styr: Nachfragen bei Pleje ging nicht:', fuers_log(f)));
	verbund_zeitgeber = setTimeout(nachsehen, 45_000);
	verbund_zeitgeber.unref?.();
	verbund_taeglich = setInterval(nachsehen, 24 * 60 * 60_000);
	verbund_taeglich.unref?.();
	if (!shutdown_registriert) {
		shutdown_registriert = true;
		// Ein Fehler, auf den niemand wartet, beendet Node sonst sofort, und mit ihm jede Kochsitzung samt Uhr.
		process.on('unhandledRejection', (f) => console.error('Styr: Fehler, den niemand abgefangen hat:', fuers_log(f)));
		// Offene SSE-Ströme sofort schließen, damit `httpServer.close()` nicht 30 s wartet.
		const stroeme_beenden = () => alle_stroeme_schliessen();
		process.on('SIGTERM', stroeme_beenden);
		process.on('SIGINT', stroeme_beenden);
		process.on('sveltekit:shutdown', () => {
			// Hängt noch eine Anfrage nach draußen, etwa an Home Assistant, lebte der Prozess weiter, bis Docker ihn hart beendet.
			void herunterfahren()
				.catch((f) => console.error('Styr: Fehler beim Herunterfahren:', fuers_log(f)))
				.finally(() => process.exit(0));
		});
	}
};

/** Was niemand abgefangen hat. Ohne die Werte der Abfrage (lib/server/log.ts). */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	// Der Weg, nicht der Pfad: In dem stünden die Token aus /einladung/…, /passwort/… und dem Kalender-Abo.
	if (kind === 'unknown') console.error(`Styr: ${event.request.method} ${event.route.id ?? '?'}: ${fuers_log(error)}`);
};

/** Aendert sich nur mit dem Code, also einmal beim Start. */
const AKZENT_CSS = akzent_css();

/** Kommt die Anfrage aus einem Skript, das eine Antwort liest, und nicht aus der Navigation oder einem Formular? */
function will_daten(anfrage: Request, ist_action_oder_data: boolean): boolean {
	const accept = anfrage.headers.get('accept') ?? '';
	if (ist_action_oder_data || accept.includes('text/html')) return false;
	return accept.includes('application/json') || !['GET', 'HEAD'].includes(anfrage.method);
}

/** Wege, die ohne Anmeldung erreichbar sein muessen. */
const offen = [
	// Anmeldeseite, OIDC-Ablauf, Rückruf und Fehlerseite.
	'/anmelden',
	'/abmelden',
	'/abgemeldet',
	// Erstes Konto, solange niemand angelegt ist (routes/einrichten).
	'/einrichten',
	// Einladungslink: Wer ihn öffnet, hat noch kein Konto.
	'/einladung/',
	// Link zum neuen Passwort (styr-intern #93): Wer ihn öffnet, kommt gerade nicht hinein.
	'/passwort/',
	'/gesundheit',
	'/manifest.webmanifest',
	// Koppeln einer Scanstation (styr-intern #74): Das Gerät hat noch nichts.
	'/station/koppeln',
	// Kalender-Abo: Die Kalender-App hat keine Sitzung, der Token im
	// Dateinamen schützt (lib/server/kalender_abo.ts).
	'/kalender/abo/',
	// SvelteKit liefert den Service Worker unter diesem Namen aus und
	// meldet ihn selbst an. Er darf nicht in den Login umgeleitet
	// werden, sonst gibt es keine Mitteilungen.
	'/service-worker.js'
];

/**
 * Der vierte Weg hinein (2026-12-18, docs/waage.md): Unter `/waage/v1/`
 * gilt nur der Schlüssel einer gekoppelten Küchenwaage, keine Sitzung,
 * kein Stations-Cookie, kein Kurzbefehl-Schlüssel. Offen sind nur das
 * Koppeln, gebremst auf fünf Versuche je Minute und Absender, und die
 * CA des Tors (`/waage/v1/ca`), die die Waage vor dem Koppeln holt. Antworten
 * sind JSON, nie eine Umleitung: Die Waage kann keiner folgen. Ohne
 * WAAGEN=an gibt es keinen dieser Wege.
 */
async function waage_einlass(event: RequestEvent, resolve: Parameters<Handle>[0]['resolve']) {
	if (!waagen_an()) return json({ fehler: 'Küchenwaagen sind in diesem Styr ausgeschaltet (WAAGEN).' }, { status: 404 });
	if (event.url.pathname === '/waage/v1/koppeln') {
		if (!koppeln_bremsen(adresse_von(event))) {
			return json({ fehler: 'Zu viele Versuche. In einer Minute noch einmal.' }, { status: 429 });
		}
		return (await ohne_anmeldung(event)) ?? resolve(event);
	}
	if (event.url.pathname === '/waage/v1/ca') return resolve(event);
	const kopf = event.request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i);
	const w = kopf ? await waage_pruefen(kopf[1]) : null;
	if (!w) return json({ fehler: 'Diese Waage ist nicht (mehr) gekoppelt.' }, { status: 401 });
	event.locals.waage = w;
	return resolve(event);
}

/** Zwei Schlüssel stellt der Verbund selbst aus (lib/server/api_schluessel.ts). Sie öffnen genau das hier und sonst nichts, auch nichts, was später dazukommt. */
const NUR: Partial<Record<SchluesselBereich, { wege: RegExp; satz: string }>> = {
	klopfen: { wege: /^(GET \/api\/v1\/info|POST \/api\/v1\/verbund|DELETE \/api\/v1\/verbund\/(pleje|kvit))$/, satz: 'Dieser Schlüssel taugt nur zum Verbinden.' },
	kassenbon: { wege: /^(GET \/api\/v1\/info|POST \/api\/v1\/(verbund|befehle\/kassenbon\.[a-z]+)|DELETE \/api\/v1\/verbund\/kvit)$/, satz: 'Dieser Schlüssel gilt nur für Kassenbons.' }
};

/**
 * Keine andere Seite darf Styr einbetten und jemanden darin etwas antippen lassen, was er nicht sieht. In der Seitenleiste von Home
 * Assistant geht es weiter: Dort ist es dieselbe Adresse.
 */
const SCHUTZ = { 'content-security-policy': "frame-ancestors 'self'", 'x-frame-options': 'SAMEORIGIN', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' };

/**
 * Nennt eine Anfrage ihre Person (`x-styr-person`, lib/rezept_leitung.ts),
 * trägt die Antwort das Kennzeichen `x-styr`, gleich mit welchem Status.
 * Daran unterscheidet der Rezepteditor eine Antwort von Styr von der eines
 * Proxys, einer Anmeldeseite davor oder einer falschen Adresse. Eigene Fehler
 * tragen es immer: Den 502 eines Proxys, während Styr neu startet, soll der
 * Service Worker nicht zeigen, einen von Styr selbst schon. Und ein Haken soll
 * nicht verloren gehen, weil ein Proxy mit 404 antwortet.
 */
export const handle: Handle = async (anfrage) => {
	ohne_nullzeichen(anfrage.event.request);
	const antwort = await einlass(anfrage);
	for (const [k, w] of Object.entries(SCHUTZ)) if (!antwort.headers.has(k)) antwort.headers.set(k, w);
	if (antwort.status >= 400 || anfrage.event.request.headers.has('x-styr-person')) antwort.headers.set('x-styr', '1');
	return antwort;
};

/** Ein Nullzeichen nimmt Postgres in keinem Text an, das endete mit einem Fehler 500. In einer echten Eingabe steht keins, also fällt es weg. */
function ohne_nullzeichen(anfrage: Request): void {
	if (anfrage.method === 'GET' || anfrage.method === 'HEAD') return;
	const sauber = (t: string) => t.replaceAll('\0', '');
	const formular = anfrage.formData.bind(anfrage);
	const text = anfrage.text.bind(anfrage);
	Object.defineProperties(anfrage, {
		formData: {
			value: async () => {
				const roh = await formular();
				if (![...roh.values()].some((w) => typeof w === 'string' && w.includes('\0'))) return roh;
				const daten = new FormData();
				for (const [k, w] of roh) daten.append(k, typeof w === 'string' ? sauber(w) : w);
				return daten;
			}
		},
		json: {
			value: async () => {
				const roh = await text();
				return /\\u0000/i.test(roh) ? JSON.parse(roh, (_, w) => (typeof w === 'string' ? sauber(w) : w)) : JSON.parse(roh);
			}
		}
	});
}

/** Was jemand ohne Anmeldung schickt, darf nicht groß sein. Danach steht eine neue Anfrage da, und auch aus der fallen Nullzeichen heraus. */
async function ohne_anmeldung(event: RequestEvent): Promise<Response | null> {
	const { request } = event;
	const nein = await zu_gross(event);
	if (event.request !== request) ohne_nullzeichen(event.request);
	return nein;
}

const einlass: Handle = async ({ event, resolve }) => {
	// Auch der Weg zählt: In der Adresse kann `/waage/v1/` verschlüsselt stehen (`%761`).
	if (event.url.pathname.startsWith('/waage/v1/') || event.route?.id?.startsWith('/waage/v1/')) return waage_einlass(event, resolve);

	// MCP (lib/server/mcp.ts): Eine Webseite schickt immer einen Origin, ein MCP-Client meist keinen.
	// Vor allem anderen, damit ein fremder nicht einmal erfährt, ob ein Schlüssel gilt (DNS-Rebinding).
	if (event.url.pathname === '/api/mcp' || event.route?.id === '/api/mcp') {
		const origin = event.request.headers.get('origin');
		if (origin !== null && origin !== event.url.origin) {
			return json({ jsonrpc: '2.0', error: { code: -32600, message: 'Diese Herkunft ist nicht erlaubt.' } }, { status: 403 });
		}
	}

	/*
	 * Home Assistant Ingress (lib/server/ingress.ts): Nur wenn HA_INGRESS=an
	 * UND die Gegenstelle in HA_INGRESS_VERTRAUT steht, gelten X-Ingress-Path
	 * und X-Remote-User-*. Sonst werden alle Köpfe vollständig ignoriert.
	 */
	const ingress = ingress_konfig();
	const ingress_vertraut = ingress.aktiv && ist_vertraute_ip(peer_ip_lesen(event), ingress.vertraut);
	const ingress_pfad = ingress_vertraut
		? ingress_pfad_pruefen(event.request.headers.get('x-ingress-path'))
		: '';
	const ha_nutzer = ingress_vertraut ? ha_benutzer_lesen(event.request.headers) : null;
	event.locals.ingressPfad = ingress_pfad;

	/*
	 * CSRF-Herkunftsprüfung (ersetzt SvelteKits statische Prüfung, siehe vite.config.ts):
	 * Strikt gegen `event.url.origin`; zusätzlich gegen den weitergeleiteten Host, wenn
	 * HA_INGRESS=an UND die Anfrage von einem vertrauten Supervisor mit X-Ingress-Path kommt.
	 */
	if (!csrf_erlaubt(event.request, event.url, ingress_vertraut, ingress_pfad)) return formular_ablehnen(event.request, event.url.pathname, ingress_pfad);

	// `/__data.json` nimmt SvelteKit vorher vom Pfad ab; daran erkennt man den Seitenwechsel also nicht.
	const ist_action_oder_data = event.request.headers.get('x-sveltekit-action') === 'true' || event.isDataRequest;
	const fertigen = (antwort: Response) =>
		ingress_pfad ? antwort_fuer_ingress(antwort, ingress_pfad, ist_action_oder_data, browser_ueber_https(event.request.headers)) : antwort;
	// Der Adresshinweis vergleicht direkt mit location.origin. Über die Seitenleiste
	// gehören der Host und der Sitzungspfad zu Home Assistant, nicht zu Styrs ORIGIN.
	// Leer auch, wenn man sich nur dort anmelden kann: Die richtige Adresse hülfe nicht.
	// Ohne ORIGIN kommt sie aus der Kopfzeile Host, und dort könnte ein Anführungszeichen stehen.
	const anmeldung = anmeldung_konfig();
	const basis_adresse = ingress_pfad || !(anmeldung.lokal || anmeldung.oidc) ? '' : event.url.origin.replace(/["&]/g, encodeURIComponent);
	// Als App in Home Assistant steht die Adresse nicht in einer .env, und fehlt sie dort, ist `event.url.origin` nur geraten.
	const ha_app = !HA_APP_SLUG ? '' : direkte_origin_lesen() ? 'mit-adresse' : 'ohne-adresse';
	/** Eine Seite mit allen Platzhaltern aus app.html, für Personen und Stationen dieselben: Was hier fehlt, stünde roh im HTML. */
	const seite = (akzent: string) =>
		resolve(event, {
			transformPageChunk: ({ html }) =>
				html
					.replace('%styr.akzent%', akzent)
					.replace('%styr.akzent-css%', AKZENT_CSS)
					.replace('%styr.adresse%', () => basis_adresse)
					.replace('%styr.ha-app%', ha_app)
		});

	/*
	 * Schnittstelle für Kurzbefehle, Sprachassistenten und Home Assistant
	 * (lib/server/api_schluessel.ts): Ein Schlüssel öffnet nur `/api/` und
	 * `/metrics`, keine Seite. Ein Schlüssel mit Bereich `liste` darf nur
	 * `/api/liste` und `/metrics`, für `/api/v1/` ist der Bereich `haushalt`
	 * nötig. Die Befehle (`/api/v1/befehle`, `/api/mcp`) prüfen den Bereich je
	 * Befehl selbst (lib/server/befehle/). Ohne Schlüssel gilt unter `/api/`
	 * wie überall die Sitzung. Ausnahmen sind Anfragen zum Verbinden.
	 */
	const ist_api = event.url.pathname.startsWith('/api/');
	const ist_metrics = event.url.pathname === '/metrics';
	const ist_api_v1 = event.url.pathname === '/api/v1' || event.url.pathname.startsWith('/api/v1/');
	const ist_befehl = /^\/api\/v1\/befehle(\/|$)/.test(event.url.pathname);
	// Wer von nebenan klopft, hat noch keinen Schlüssel (lib/server/klopfen.ts).
	if (event.url.pathname === '/api/v1/anklopfen' || event.url.pathname === '/api/v1/home-assistant') return fertigen((await ohne_anmeldung(event)) ?? (await resolve(event)));
	if (ist_api || ist_metrics) {
		const kopf = event.request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i);
		if (kopf) {
			const treffer = await schluessel_aufloesen(kopf[1], { probe: event.url.pathname === '/api/v1/info' });
			if (!treffer) return json({ fehler: 'Dieser Schlüssel gilt nicht (mehr).' }, { status: 401 });
			if (treffer.freigaben) {
				if (!ha_erlaubt(treffer.freigaben, event.request.method, event.url.pathname)) {
					return json({ fehler: 'Prüfe die Freigaben in Styr unter Einstellungen › Kurzbefehle.' }, { status: 403 });
				}
				event.locals.haFreigaben = treffer.freigaben;
			}
			const nur = NUR[treffer.bereich];
			if (nur && !nur.wege.test(`${event.request.method} ${event.url.pathname}`)) return json({ fehler: nur.satz }, { status: 403 });
			if (treffer.benutzer) event.locals.benutzer = treffer.benutzer;
			if (treffer.system) event.locals.apiSystem = { id: treffer.id, name: treffer.name };
			event.locals.apiBereich = treffer.bereich;
			event.locals.apiSchluessel = treffer.herkunft;
			if (ist_api_v1 && !ist_befehl && !nur && !bereich_reicht(treffer.bereich, 'haushalt')) {
				return json(
					{
						fehler:
							'Dieser Schlüssel gilt nur für die Einkaufsliste. Für /api/v1/ wird ein Schlüssel mit Bereich „Haushalt“ benötigt.'
					},
					{ status: 403 }
				);
			}
			return fertigen(await resolve(event));
		}
	}
	// Prometheus soll merken, dass der Schlüssel fehlt, und nicht die Anmeldeseite lesen.
	if (ist_metrics) {
		return json(
			{ fehler: 'Schlüssel fehlt (Authorization: Bearer …).' },
			{ status: 401, headers: { 'www-authenticate': 'Bearer' } }
		);
	}

	const sitzungs_id = event.cookies.get(SITZUNGS_COOKIE);

	if (dev && SCHEIN_BENUTZER) {
		// Lokal (npm run dev, .env.lokal.example): angemeldet ohne
		// Anmeldung. Im gebauten Server ist `dev` falsch, dort greift das nie.
		event.locals.benutzer =
			(await benutzer_nach_namen(SCHEIN_BENUTZER)) ??
			(await benutzer_uebernehmen({
				sub: `schein:${SCHEIN_BENUTZER}`,
				benutzername: SCHEIN_BENUTZER,
				anzeigename: SCHEIN_BENUTZER.charAt(0).toUpperCase() + SCHEIN_BENUTZER.slice(1),
				email: null,
				bild_url: null
			}));
	} else if (sitzungs_id) {
		const ergebnis = await sitzung_pruefen(sitzungs_id);
		if (ergebnis) {
			event.locals.benutzer = ergebnis.benutzer;
			// Name und Bild vom Anbieter täglich nachziehen, im Hintergrund.
			abgleich_wenn_faellig(ergebnis.benutzer);
			alle_wenn_faellig();
			// Rollierende Verlaengerung: wer die App benutzt, bleibt drin.
			if (ergebnis.verlaengert_bis) sitzungs_cookie_setzen(event.cookies, event.url, sitzungs_id);
		} else {
			event.cookies.delete(SITZUNGS_COOKIE, { path: '/' });
		}
	}

	// Anmeldung über Home Assistant Ingress (nur wenn HA_INGRESS=an und vertraute IP).
	if (!event.locals.benutzer && ha_nutzer) {
		const einladung_token = event.cookies.get('styr_einladung') ?? null;
		const b = await ha_benutzer_zulassen(ha_nutzer, einladung_token, ingress);
		if (b) {
			event.locals.benutzer = b;
			if (einladung_token) event.cookies.delete('styr_einladung', { path: '/' });
		}
	}

	/*
	 * Gekoppelte Scanstation (2026-12-06, styr-intern #74): kein Mensch, ein
	 * eigenes Cookie. Es öffnet nur die Wege aus `station_darf()`, alles
	 * andere führt zur Station. Ist eine Person angemeldet, gilt die.
	 * Nur mit STATIONEN=an; sonst ist das Cookie wirkungslos.
	 */
	const stations_cookie = event.cookies.get(STATION_COOKIE);
	if (!event.locals.benutzer && stations_cookie && !ist_api && stationen_an()) {
		const s = await station_pruefen(stations_cookie);
		if (s) {
			event.locals.station = s.station;
			if (s.frisch) event.cookies.set(STATION_COOKIE, stations_cookie, stations_cookie_optionen(event.url));
			const pfad = event.url.pathname;
			if (!station_darf(pfad) && !offen.some((o) => pfad.startsWith(o))) {
				redirect(303, pfad_mit_basis(ingress_pfad, '/vorrat/station'));
			}
			return fertigen(await seite(akzent_oder_standard(null)));
		}
		// Entfernt oder neu gekoppelt: zurück zum Koppeln, nicht zur Anmeldung.
		event.cookies.delete(STATION_COOKIE, { path: '/' });
		if (event.url.pathname.startsWith('/vorrat/station')) {
			redirect(303, pfad_mit_basis(ingress_pfad, '/station/koppeln'));
		}
	}

	// Eine Schnittstelle leitet nicht zur Anmeldung um, sie sagt 401.
	if (ist_api && !event.locals.benutzer && !event.locals.apiSystem) {
		return json({ fehler: 'Bitte mit einem Schlüssel aus Styr › Einstellungen › Kurzbefehle.' }, { status: 401 });
	}

	/*
	 * Dasselbe für jede Anfrage, die keine Seite will, sondern Daten: Einer
	 * Umleitung folgt `fetch` von selbst, und die Anmeldeseite mit Status 200
	 * sah für den Rezepteditor aus wie „gesichert“. `x-styr-person` sagt, für
	 * wen die Daten sind: Meldet sich am selben Gerät jemand anderes an,
	 * landet nichts in dessen Namen.
	 */
	const fuer = event.request.headers.get('x-styr-person');
	if (fuer && event.locals.benutzer && fuer !== event.locals.benutzer.id) {
		return json({ fehler: 'Hier ist inzwischen jemand anderes angemeldet.' }, { status: 401 });
	}

	const ist_offen = offen.some((pfad) => event.url.pathname.startsWith(pfad));
	if (!event.locals.benutzer && !ist_offen) {
		if (will_daten(event.request, ist_action_oder_data)) return json({ fehler: 'Bitte anmelden.' }, { status: 401 });
		// Wohin der Nutzer wollte, merken – nach der Anmeldung geht es
		// dorthin zurueck statt stumpf auf die Startseite.
		// Ein Formular nennt hier seine Aktion (`?/umschalten`), die Seite dazu genügt.
		const ziel = event.url.pathname + (event.url.search.startsWith('?/') ? '' : event.url.search);
		redirect(303, pfad_mit_basis(ingress_pfad, `/anmelden?weiter=${encodeURIComponent(ziel)}`));
	}

	const nein = event.locals.benutzer ? null : await ohne_anmeldung(event);
	if (nein) return fertigen(nein);

	// Die Akzentfarbe steht schon im ausgelieferten HTML. Ueber das
	// Layout allein kaeme sie erst nach dem Laden des Skripts an, und die
	// Seite blitzte kurz in Petrol auf.
	return fertigen(await seite(akzent_oder_standard(event.locals.benutzer?.akzent)));
};

