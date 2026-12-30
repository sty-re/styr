/**
 * Mitteilungen auf diesem Geraet an- und abmelden.
 *
 * Die Gegenseite steht in lib/server/push.ts. Hier geht es nur um das
 * eine Geraet, vor dem gerade jemand sitzt: Erlaubnis holen, beim
 * Push-Dienst des Browsers anmelden, die Anmeldung an Styr schicken.
 *
 * Auf dem iPhone geht das **nur in der installierten Fassung**. Im
 * Safari-Tab fehlt `PushManager` ganz, deshalb pruefen wir das und
 * sagen es, statt an einer Erlaubnisabfrage zu scheitern, die nie
 * erscheint.
 */

import { basis, pfad } from './pfad';

export type Zustand =
	/** Hier geht kein Push (iPhone im Tab, alte Fassung, Seitenleiste von Home Assistant). */
	| 'unmoeglich'
	/** Der Server hat keine VAPID-Schluessel. */
	| 'nicht_eingerichtet'
	/** Moeglich, aber dieses Geraet ist nicht angemeldet. */
	| 'aus'
	/** Angemeldet, Mitteilungen kommen an. */
	| 'an'
	/** Der Nutzer hat die Erlaubnis verweigert – nur in den
	 *  Systemeinstellungen zurueckzunehmen, nicht von hier. */
	| 'verweigert';

/**
 * In der Seitenleiste von Home Assistant gehört der Service Worker Home Assistant,
 * samt seiner Push-Anmeldung. Styr rührt beides nicht an, auch beim Abmelden nicht.
 */
export function push_moeglich(): boolean {
	return (
		!basis() &&
		typeof window !== 'undefined' &&
		'serviceWorker' in navigator &&
		'PushManager' in window &&
		'Notification' in window
	);
}

/**
 * Ohne https gibt der Browser Mitteilungen nirgends frei, auch nicht vom Home-Bildschirm. Ausgenommen ist nur der
 * Rechner selbst (localhost).
 */
export const ohne_https = (): boolean => typeof window !== 'undefined' && !window.isSecureContext;

/**
 * Laeuft Styr vom Home-Bildschirm? Auf dem iPhone ist das die
 * Voraussetzung fuer Mitteilungen.
 */
export function als_app_installiert(): boolean {
	if (typeof window === 'undefined') return false;
	return (
		window.matchMedia('(display-mode: standalone)').matches ||
		// Safari auf iOS kennt `display-mode` erst spaet, aber immer `standalone`.
		(navigator as unknown as { standalone?: boolean }).standalone === true
	);
}

/**
 * Grober Name fuers Wiedererkennen in der Liste: "Annas iPhone" tippt
 * niemand.
 *
 * **Das iPad luegt.** Seit iPadOS 13 meldet Safari dort standardmaessig
 * eine Macintosh-Kennung ("Desktop-Website"), und `iPad` steht gar
 * nicht mehr darin – ein iPad stand deshalb am 2026-11-17 als "Mac"
 * in der Liste. Unterscheiden laesst es sich am Touch: Ein echter Mac
 * meldet `maxTouchPoints` 0, ein iPad 5. Das ist der Weg, den auch
 * Apple selbst nennt.
 */
function geraetename(): string {
	const ua = navigator.userAgent;
	if (/iPhone/.test(ua)) return 'iPhone';
	if (/iPad/.test(ua)) return 'iPad';
	if (/Android/.test(ua)) return 'Android';
	if (/Macintosh/.test(ua)) {
		return navigator.maxTouchPoints > 1 ? 'iPad' : 'Mac';
	}
	if (/Windows/.test(ua)) return 'Windows';
	return 'Gerät';
}

/** Der VAPID-Schluessel kommt als base64url und muss als Bytes rein. */
function schluessel_lesen(base64url: string): Uint8Array {
	const gefuellt = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4))
		.replace(/-/g, '+')
		.replace(/_/g, '/');
	const roh = atob(gefuellt);
	return Uint8Array.from([...roh].map((z) => z.charCodeAt(0)));
}

/** So lange darf Styr für eine Antwort brauchen. Eine Probe geht erst noch an die Push-Dienste. */
const FRIST_MS = 10_000;
const PROBE_FRIST_MS = 25_000;
async function schicken(weg: string, inhalt?: unknown, frist = FRIST_MS): Promise<Response> {
	const antwort = await fetch(pfad(weg), {
		method: 'POST',
		...(inhalt === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(inhalt) }),
		signal: AbortSignal.timeout(frist)
	}).catch(() => null);
	if (!antwort || [502, 503, 504].includes(antwort.status)) throw new Error('Keine Verbindung zu Styr.');
	return antwort;
}

/**
 * Der Service Worker, ohne den es keine Mitteilungen gibt. Ging das Anmelden
 * beim Start schief, wartete `ready` für immer: deshalb notfalls noch einmal,
 * und nicht länger als zehn Sekunden warten.
 */
async function dienst(): Promise<ServiceWorkerRegistration> {
	const bereit = (async () => {
		if (!(await navigator.serviceWorker.getRegistration())) await worker_anmelden();
		return navigator.serviceWorker.ready;
	})();
	let frist: ReturnType<typeof setTimeout> | undefined;
	const zu_lang = new Promise<never>((_, nein) => (frist = setTimeout(() => nein(new Error()), FRIST_MS)));
	try {
		return await Promise.race([bereit, zu_lang]);
	} catch {
		throw new Error('Keine Verbindung zu Styr.');
	} finally {
		clearTimeout(frist);
	}
}

/** Beim Start (routes/+layout.svelte). */
export const worker_anmelden = () => navigator.serviceWorker.register('/service-worker.js', { type: 'module' });

async function anmeldung_holen(): Promise<PushSubscription | null> {
	// Ohne erteilte Erlaubnis gibt es keine Anmeldung. Die Frage danach
	// kann in WebKit hängen, deshalb gar nicht erst stellen.
	if (!push_moeglich() || Notification.permission !== 'granted') return null;
	const registrierung = await navigator.serviceWorker.getRegistration();
	return (await registrierung?.pushManager.getSubscription()) ?? null;
}

/**
 * Was auf diesem Geraet gerade gilt – ohne etwas zu veraendern. `bekannt` sind
 * die Endpunkte, an die Styr schickt: Hat der Push-Dienst das Geraet
 * abgemeldet, weiß der Browser davon nichts, und es stünde „Ausschalten“ da,
 * obwohl nie etwas ankommt.
 */
export async function zustand_lesen(eingerichtet: boolean, bekannt: string[]): Promise<Zustand> {
	if (!push_moeglich()) return 'unmoeglich';
	if (!eingerichtet) return 'nicht_eingerichtet';
	if (Notification.permission === 'denied') return 'verweigert';
	const hier = (await anmeldung_holen())?.endpoint;
	return hier && bekannt.includes(hier) ? 'an' : 'aus';
}

/**
 * Erlaubnis holen und anmelden. Muss aus einem Tippen heraus laufen –
 * die Abfrage erscheint sonst nicht (auf iOS ist das zwingend).
 */
export async function anmelden(oeffentlicher_schluessel: string, bekannt: string[]): Promise<Zustand> {
	if (!push_moeglich()) return 'unmoeglich';

	const erlaubnis = await Notification.requestPermission();
	if (erlaubnis !== 'granted') return erlaubnis === 'denied' ? 'verweigert' : 'aus';

	// Warten, bis der Service Worker wirklich steht – `getRegistration()`
	// kaeme beim ersten Besuch zu frueh zurueck.
	const registrierung = await dienst();

	let anmeldung = await registrierung.pushManager.getSubscription();
	// Kennt Styr sie nicht mehr, hat der Push-Dienst sie beendet. Noch einmal dieselbe wäre wieder tot.
	if (anmeldung && !bekannt.includes(anmeldung.endpoint)) {
		await anmeldung.unsubscribe().catch(() => false);
		anmeldung = null;
	}
	anmeldung ??= await registrierung.pushManager.subscribe({
		// Ohne das verweigern alle Browser die Anmeldung: Jeder Push
		// muss eine sichtbare Meldung zeigen.
		userVisibleOnly: true,
		applicationServerKey: schluessel_lesen(oeffentlicher_schluessel) as BufferSource
	});

	const antwort = await schicken('/push/anmelden', { anmeldung: anmeldung.toJSON(), geraetename: geraetename() });
	if (!antwort.ok) throw new Error(`Styr hat die Anmeldung nicht angenommen (${antwort.status}).`);

	return 'an';
}

/** Abmelden: erst bei Styr austragen, dann beim Browser. */
export async function abmelden(): Promise<Zustand> {
	const anmeldung = await anmeldung_holen();
	if (!anmeldung) return 'aus';

	const antwort = await schicken('/push/abmelden', { endpunkt: anmeldung.endpoint });
	// Sonst schickte Styr weiter an ein Gerät, das nichts mehr annimmt, und hier stünde „aus“.
	if (!antwort.ok) throw new Error(`Styr hat das Gerät nicht ausgetragen (${antwort.status}).`);
	await anmeldung.unsubscribe();

	return 'aus';
}

/** Hält nie auf: Was der Browser nach zwei Sekunden nicht beantwortet, zählt als `null`. */
const hoechstens = <T>(p: Promise<T>): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>((fertig) => setTimeout(() => fertig(null), 2000))]);

/** Wohin Mitteilungen auf dieses Gerät gehen, leer ohne. Ändert jemand das Passwort, bleibt nur dieses dabei. */
export const endpunkt_hier = async (): Promise<string> => (await hoechstens(anmeldung_holen()))?.endpoint ?? '';

/**
 * Abmelden von Styr (styr-intern #51). Der Server beendet die Sitzung und nimmt
 * dieses Gerät aus den Mitteilungen. Erst wenn das angekommen ist, endet die
 * Anmeldung auch im Browser: Sonst wären die Mitteilungen aus, und angemeldet
 * bliebe man trotzdem.
 *
 * Nicht als Formular: Lädt die Seite gerade etwas nach, bricht Safari das beim
 * Wechsel ab, SvelteKit springt auf die alte zurück, und das Abmelden käme nie
 * an. `null`: Es kam nicht an, alles ist wie vorher. Mit einem Satz hat der
 * Server abgelehnt (server/ingress.ts › formular_ablehnen).
 */
export async function vom_konto_abmelden(): Promise<true | string | null> {
	const anmeldung = await hoechstens(anmeldung_holen());
	const koerper = new URLSearchParams({ endpunkt: anmeldung?.endpoint ?? '' });
	const r = await fetch(pfad('/abmelden'), { method: 'POST', body: koerper, signal: AbortSignal.timeout(FRIST_MS) }).catch(() => null);
	if (!r?.ok) return ((await r?.json().catch(() => null)) as { fehler?: string } | null)?.fehler ?? null;
	if (anmeldung) await hoechstens(anmeldung.unsubscribe());
	return true;
}

/** Eine Probemitteilung an alle Geraete dieses Benutzers. */
export async function probe_senden(): Promise<number> {
	const antwort = await schicken('/push/probe', undefined, PROBE_FRIST_MS);
	if (!antwort.ok) throw new Error(`Der Versand hat nicht geklappt (${antwort.status}).`);
	const ergebnis = (await antwort.json()) as { zugestellt: number };
	return ergebnis.zugestellt;
}
