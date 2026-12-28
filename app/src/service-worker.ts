/**
 * Service Worker von Styr: Mitteilungen und ein knapper Offline-Weg.
 *
 * Bis 2026-12-05 legte er bewusst nichts in den Zwischenspeicher:
 * „Eine veraltete Liste im Supermarkt ist schlimmer als gar keine.“ Das
 * gilt weiter – deshalb ist der Offline-Weg eng geschnitten und sagt
 * immer, wie alt das Gezeigte ist (Entscheidung vom 2026-12-05,
 * docs/oberflaeche.md › Offline-Mittelweg):
 *
 * 1. **Die Hülle** (Skripte, Stile, Symbole einer Fassung) liegt vor.
 *    Sie ändert sich nur mit einem Einspielen. Die davor bleibt noch
 *    liegen: Eine Seite, die beim Einspielen offen war, holt vielleicht
 *    noch etwas nach, und der Server hat es nicht mehr.
 * 2. **Nur die Einkaufsliste** wird als Seite gemerkt, und zwar jedes
 *    Mal, wenn sie frisch vom Server kommt. Kommt der Server nicht
 *    (oder nicht binnen vier Sekunden – im Laden ist das Netz oft da,
 *    aber zäh), zeigt der Worker die gemerkte Liste und schreibt ihr
 *    `data-zwischenspeicher="<Zeit>"` an das `<html>`. Die Seite zeigt
 *    daraufhin „Ohne Verbindung · Stand HH:MM“ (Verbindung.svelte).
 *    Jede andere Seite ohne Netz führt zur gemerkten Liste.
 *    Der Start (`/`, `/heute`) wartet so lange wie die Liste und
 *    führt dann ebenfalls zu ihr (2026-12-06).
 * 3. **Antwortet der Proxy davor** mit 502 bis 504, startet Styr meist
 *    gerade neu (2026-12-27). Seine leere Seite bliebe in der App vom
 *    Home-Bildschirm für immer stehen. Liste und Start zeigen dann die
 *    gemerkte Liste, jede andere Seite „Keine Verbindung“; sie versucht
 *    es von selbst wieder. Dieselbe kommt, wenn nichts gemerkt ist.
 * 4. **Daten** (`__data.json`, Formulare, /live) gehen nie über den
 *    Zwischenspeicher. Haken ohne Netz merkt sich die Seite selbst
 *    (lib/warteschlange.svelte.ts).
 * 5. **Abmelden** (und jede Anmeldeseite) löscht die gemerkte Liste.
 *
 * Der Rahmen meldet diese Datei an (routes/+layout.svelte,
 * `type: 'module'`). Sie steht nicht unter `npm run check`
 * (`tsconfig.json` schließt sie aus, hier gelten die Worker-Typen).
 */
import { self } from '$app/service-worker';
import { immutable, assets } from '$app/manifest';
import { version } from '$app/environment';

// Laufzeit-Basis-Pfad: leer im Normalbetrieb, `/api/hassio_ingress/<token>` hinter Ingress.
const BASIS = self.location.pathname.replace(/\/service-worker\.js$/, '');
const mit_basis = (p: string) => `${BASIS}/${p.replace(/^\//, '')}`;

const HUELLE = `huelle-${version}`;
const SEITEN = 'seiten';
const LISTE = mit_basis('liste');
const START = new Set([BASIS || '/', `${BASIS}/`, mit_basis('heute')]);
const GEDULD_MS = 4000;
/** Alle anderen Seiten dürfen länger brauchen. Danach hängt vermutlich die Leitung, iOS selbst gäbe erst nach einer Minute auf. */
const HOECHSTENS_MS = 12_000;

// Die Startbilder holt iOS selbst. Die Symbolwahl braucht nur Safari beim Hinzufügen.
// (Kit 3: Dateilisten in `$app/manifest`; im Entwickeln ist `immutable` leer.)
const vorrat = [...immutable, ...assets]
	.map((f) => f.path.replace(/^\//, ''))
	.filter((f) => !f.startsWith('start/') && !f.startsWith('dunkel/'))
	.map(mit_basis);
const in_der_huelle = new Set(vorrat);

/** Die neue Fassung übernimmt sofort, statt auf das Schließen zu warten. */
self.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			// Einzeln und ohne Abbruch: Fehlte eine Datei, bliebe sonst
			// der alte Worker stehen – und mit ihm alte Mitteilungen.
			const c = await caches.open(HUELLE);
			await Promise.allSettled(vorrat.map((f) => c.add(f)));
			await self.skipWaiting();
		})()
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			// Die Namen stehen in der Reihenfolge, in der sie entstanden: Die letzte davor bleibt.
			const alte = (await caches.keys()).filter((n) => n.startsWith('huelle-') && n !== HUELLE);
			for (const name of alte.slice(0, -1)) await caches.delete(name);
			await self.clients.claim();
		})()
	);
});

/** Die gemerkte Liste, markiert mit ihrem Stand – oder nichts. */
async function gemerkte_liste(): Promise<Response | undefined> {
	const alt = await (await caches.open(SEITEN)).match(LISTE);
	if (!alt) return undefined;
	const stand = alt.headers.get('x-styr-stand') ?? '';
	const html = (await alt.text()).replace('<html', `<html data-zwischenspeicher="${stand}"`);
	return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

/** Zählt jedes Abmelden. Eine Liste, nach der davor gefragt wurde, kommt danach nicht mehr in den Speicher. */
let abgemeldet = 0;

/** `true`, wenn sie jetzt gemerkt ist. */
async function liste_merken(antwort: Response, seit: number): Promise<boolean> {
	const art = antwort.headers.get('content-type') ?? '';
	if (!antwort.ok || antwort.redirected || antwort.type !== 'basic' || !art.includes('text/html')) return false;
	const kopf = new Headers(antwort.headers);
	kopf.set('x-styr-stand', new Date().toISOString());
	const kopie = new Response(await antwort.clone().arrayBuffer(), { status: 200, headers: kopf });
	const c = await caches.open(SEITEN);
	if (seit !== abgemeldet) return false;
	await c.put(LISTE, kopie);
	return true;
}

const gemerkt = async () => (await (await caches.open(SEITEN)).match(LISTE)) !== undefined;

/** Styr kennzeichnet seine eigenen Fehler (hooks.server.ts). Ohne das Zeichen antwortet der Proxy davor. */
const vom_proxy = (a: Response) => [502, 503, 504].includes(a.status) && !a.headers.has('x-styr');

const OHNE_NETZ = `<!doctype html>
<html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f2f2f7">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000000">
<title>Keine Verbindung – Styr</title>
<style>
:root{color-scheme:light dark;--grund:#f2f2f7;--text:#000;--zweit:#6c6c70;--akzent:#0b6274;--auf:#fff}
@media (prefers-color-scheme:dark){:root{--grund:#000;--text:#fff;--zweit:#98989f;--akzent:#6ccfdd;--auf:#000}}
html,body{margin:0;height:100%;background:var(--grund);color:var(--text);font:-apple-system-body;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif}
main{min-height:100%;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:12px;padding:max(24px,env(safe-area-inset-top)) 32px max(24px,env(safe-area-inset-bottom))}
svg{width:56px;height:56px;color:var(--zweit)}
h1{font-size:1.4em;margin:8px 0 0}
p{margin:0;color:var(--zweit);max-width:22rem;line-height:1.4}
button,a{min-height:44px;padding:0 24px;border:0;border-radius:999px;font:inherit;font-weight:600;display:inline-flex;align-items:center;text-decoration:none}
button{margin-top:12px;background:var(--akzent);color:var(--auf)}
a{color:var(--akzent)}
button:active,a:active{opacity:.6}
</style></head>
<body><main>
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1" fill="currentColor"/><path d="M3 3l18 18"/></svg>
<h1>Keine Verbindung</h1>
<p>Styr ist gerade nicht zu erreichen und versucht es gleich noch einmal.</p>
<button onclick="location.reload()">Erneut versuchen</button>
<!--liste-->
</main>
<script>addEventListener('online',()=>location.reload());let laeuft=false;const nachsehen=()=>{if(laeuft||!navigator.onLine)return;laeuft=true;fetch('${mit_basis('gesundheit')}',{cache:'no-store',signal:AbortSignal.timeout(5000)}).then(a=>a.ok&&location.reload()).catch(()=>{}).finally(()=>laeuft=false)};for(const s of [1,3,6])setTimeout(nachsehen,s*1000);setInterval(nachsehen,10000);document.addEventListener('visibilitychange',()=>document.visibilityState==='visible'&&nachsehen())</script>
</body></html>`;

async function ohne_netz(): Promise<Response> {
	const html = OHNE_NETZ.replace('<!--liste-->', (await gemerkt()) ? `<a href="${LISTE}">Zur Einkaufsliste</a>` : '');
	return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

type Ausgang = { art: 'da'; antwort: Response } | { art: 'proxy' | 'netz' | 'zu_lange' };

/** Holt die Seite und sagt, woran es lag, wenn nicht. */
async function holen(event: FetchEvent, ms: number): Promise<Ausgang> {
	const seit = abgemeldet;
	const liste = new URL(event.request.url).pathname === LISTE;
	const netz = fetch(event.request).then(
		(antwort): Ausgang => {
			if (vom_proxy(antwort)) return { art: 'proxy' };
			if (liste) event.waitUntil(liste_merken(antwort, seit).catch(() => false));
			return { art: 'da', antwort };
		},
		(): Ausgang => ({ art: 'netz' })
	);
	const zu_lange = new Promise<Ausgang>((fertig) => setTimeout(() => fertig({ art: 'zu_lange' }), ms));
	const erste = await Promise.race([netz, zu_lange]);
	// Ist nichts gemerkt, was wir stattdessen zeigen könnten, darf es noch etwas dauern.
	if (erste.art !== 'zu_lange' || ms >= HOECHSTENS_MS || (await gemerkt())) return erste;
	return Promise.race([netz, new Promise<Ausgang>((fertig) => setTimeout(() => fertig({ art: 'zu_lange' }), HOECHSTENS_MS - ms))]);
}

async function seite_laden(event: FetchEvent): Promise<Response> {
	const { pathname } = new URL(event.request.url);
	const start = START.has(pathname);
	const r = await holen(event, start || pathname === LISTE ? GEDULD_MS : HOECHSTENS_MS);
	if (r.art === 'da') return r.antwort;
	if (pathname === LISTE) return (await gemerkte_liste()) ?? ohne_netz();
	// Startet Styr nur neu, ist die Seite gleich da: warten, statt woandershin zu gehen.
	if (!start && r.art === 'proxy') return ohne_netz();
	return (await gemerkt()) ? Response.redirect(LISTE, 302) : ohne_netz();
}

/** Zuerst die eigene Fassung: Ein Symbol heißt in jeder gleich. Was es nur in der davor gibt, braucht eine Seite, die noch offen ist. */
async function aus_der_huelle(anfrage: Request, pfad: string): Promise<Response> {
	return (await (await caches.open(HUELLE)).match(pfad)) ?? (await caches.match(pfad)) ?? fetch(anfrage);
}

self.addEventListener('fetch', (event) => {
	const anfrage = event.request;
	const url = new URL(anfrage.url);
	if (url.origin !== self.location.origin) return;

	if (url.pathname.startsWith(mit_basis('abmelden')) || url.pathname.startsWith(mit_basis('anmelden'))) {
		abgemeldet++;
		event.waitUntil(caches.delete(SEITEN));
		// Die Anmeldeseite selbst soll nicht an einem Neustart hängen bleiben.
		if (anfrage.mode === 'navigate' && anfrage.method === 'GET') event.respondWith(fetch(anfrage).then((a) => (vom_proxy(a) ? ohne_netz() : a), ohne_netz));
		return;
	}
	if (anfrage.method !== 'GET') return;

	if (in_der_huelle.has(url.pathname) || url.pathname.startsWith(mit_basis('_app/immutable/'))) {
		event.respondWith(aus_der_huelle(anfrage, url.pathname));
		return;
	}

	if (anfrage.mode === 'navigate') event.respondWith(seite_laden(event));
});

/*
 * Die Seite meldet „liste_merken“, wenn sie in den Hintergrund geht
 * oder die Liste zeigt. Innerhalb der App lädt SvelteKit nur Daten, nie
 * die ganze Seite – ohne diesen Anstoß wäre die gemerkte Liste so alt
 * wie der letzte Kaltstart. Höchstens einmal pro Minute; was nicht
 * geklappt hat, zählt nicht.
 */
let zuletzt_gemerkt = 0;
let merkt = false;
self.addEventListener('message', (event) => {
	if (event.data !== 'liste_merken' || merkt || Date.now() - zuletzt_gemerkt < 60_000) return;
	merkt = true;
	const seit = abgemeldet;
	event.waitUntil(
		fetch(LISTE, { credentials: 'same-origin', redirect: 'manual', signal: AbortSignal.timeout(20_000) })
			.then((a) => liste_merken(a, seit))
			.then((ja) => void (ja && (zuletzt_gemerkt = Date.now())))
			.catch(() => {})
			.finally(() => (merkt = false))
	);
});

type Nutzlast = {
	titel: string;
	text?: string;
	pfad?: string;
	marke?: string;
	/** Daran erkennt die Seite sie in der Mitteilungszentrale wieder (lib/angetippt.ts). */
	nr?: string;
};

/**
 * Nimmt weg, was dieselbe Marke trägt. iOS ersetzt das nicht von selbst,
 * und in den ersten 30 Sekunden lässt es sich auch nicht wegnehmen.
 * Vor dem Zeigen: Danach träfe es in anderen Browsern die neue. Und nie
 * länger als eine halbe Sekunde, die Mitteilung geht vor.
 */
function vorige_weg(marke: string): Promise<unknown> {
	const weg = async () => {
		for (const n of await self.registration.getNotifications({ tag: marke })) if (n.tag === marke) n.close();
	};
	return Promise.race([weg().catch(() => undefined), new Promise((fertig) => setTimeout(fertig, 500))]);
}

self.addEventListener('push', (event) => {
	// Ohne lesbare Nutzlast lieber eine schlichte Meldung als gar keine:
	// `userVisibleOnly` ist Pflicht, ein stiller Push kostet sonst die
	// Erlaubnis.
	let daten: Nutzlast = { titel: 'Styr' };
	try {
		if (event.data) daten = { ...daten, ...(event.data.json() as Nutzlast) };
	} catch {
		daten = { titel: 'Styr', text: event.data?.text() };
	}

	const pfad = mit_basis(daten.pfad ?? '/heute');
	// Gleiche Marke ersetzt die vorige Meldung, statt den Sperrbildschirm vollzustapeln.
	const marke = daten.marke ?? 'styr';
	// `renotify` und `navigate` kennen die Typen nicht überall.
	const angaben = { body: daten.text, icon: mit_basis('symbol-192.png'), badge: mit_basis('symbol-192.png'), data: { pfad, nr: daten.nr }, tag: marke, renotify: true } as NotificationOptions;
	// Mit `navigate` öffnet iOS die Seite selbst. Ohne fragt es den Service
	// Worker, und läuft Styr schon, geht der Tipp dabei verloren (WebKit 268797).
	const mit_ziel = { ...angaben, navigate: new URL(pfad, self.location.origin).href } as NotificationOptions;

	event.waitUntil(
		vorige_weg(marke)
			.then(() => self.registration.showNotification(daten.titel, mit_ziel))
			// Lieber eine Mitteilung ohne Ziel als gar keine.
			.catch(() => self.registration.showNotification(daten.titel, angaben))
	);
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const pfad = (event.notification.data?.pfad as string | undefined) ?? mit_basis('heute');

	event.waitUntil(
		(async () => {
			const fenster = await self.clients.matchAll({
				type: 'window',
				includeUncontrolled: true
			});

			// Laeuft Styr schon, wird dieses Fenster nach vorn geholt und
			// weitergeschickt – sonst oeffnet jede Mitteilung ein zweites.
			for (const f of fenster) {
				if (new URL(f.url).origin === self.location.origin) {
					// Lässt es sich nicht nach vorn holen, soll es trotzdem dort stehen, wenn man es öffnet.
					await f.focus().catch(() => undefined);
					// Ein Fenster, das dieser Worker noch nicht führt, lässt sich nicht weiterschicken.
					if (await f.navigate(pfad).then(() => true, () => false)) return;
					f.postMessage({ art: 'oeffnen', pfad });
					return;
				}
			}

			await self.clients.openWindow(pfad);
		})()
	);
});
