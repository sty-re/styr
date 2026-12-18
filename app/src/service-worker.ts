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
 *    Sie ändert sich nur mit einem Einspielen; die alte Fassung wird
 *    beim Übernehmen gelöscht.
 * 2. **Nur die Einkaufsliste** wird als Seite gemerkt, und zwar jedes
 *    Mal, wenn sie frisch vom Server kommt. Kommt der Server nicht
 *    (oder nicht binnen vier Sekunden – im Laden ist das Netz oft da,
 *    aber zäh), zeigt der Worker die gemerkte Liste und schreibt ihr
 *    `data-zwischenspeicher="<Zeit>"` an das `<html>`. Die Seite zeigt
 *    daraufhin „Ohne Verbindung · Stand HH:MM“ (Verbindung.svelte).
 *    Jede andere Seite ohne Netz führt zur gemerkten Liste.
 *    Der Start (`/`, `/heute`) wartet so lange wie die Liste und
 *    führt dann ebenfalls zu ihr (2026-12-06).
 * 3. **Daten** (`__data.json`, Formulare, /live) gehen nie über den
 *    Zwischenspeicher. Haken ohne Netz merkt sich die Seite selbst
 *    (lib/warteschlange.svelte.ts).
 * 4. **Abmelden** (und jede Anmeldeseite) löscht die gemerkte Liste.
 *
 * SvelteKit meldet diese Datei selbst an (`/service-worker.js`,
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

// Die Startbilder holt iOS selbst; sie vorzuhalten wären 900 kB umsonst.
// (Kit 3: Dateilisten in `$app/manifest`; im Entwickeln ist `immutable` leer.)
const vorrat = [...immutable, ...assets]
	.map((f) => f.path.replace(/^\//, ''))
	.filter((f) => !f.startsWith('start/'))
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
			for (const name of await caches.keys()) {
				if (name.startsWith('huelle-') && name !== HUELLE) await caches.delete(name);
			}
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

async function liste_merken(antwort: Response) {
	const art = antwort.headers.get('content-type') ?? '';
	if (!antwort.ok || antwort.redirected || antwort.type !== 'basic' || !art.includes('text/html')) return;
	const kopf = new Headers(antwort.headers);
	kopf.set('x-styr-stand', new Date().toISOString());
	const kopie = new Response(await antwort.clone().arrayBuffer(), { status: 200, headers: kopf });
	await (await caches.open(SEITEN)).put(LISTE, kopie);
}

/** Erst das Netz, mit Geduld; sonst zur gemerkten Liste. */
async function start_laden(event: FetchEvent): Promise<Response> {
	const netz = fetch(event.request);
	const zu_lange = new Promise<'zu_lange'>((fertig) => setTimeout(() => fertig('zu_lange'), GEDULD_MS));
	const gemerkt = async () => (await caches.open(SEITEN)).match(LISTE);
	try {
		const erste = await Promise.race([netz, zu_lange]);
		if (erste !== 'zu_lange') return erste;
		return (await gemerkt()) ? Response.redirect(LISTE, 302) : await netz;
	} catch {
		return (await gemerkt()) ? Response.redirect(LISTE, 302) : Response.error();
	}
}

/** Erst das Netz, mit Geduld; sonst die gemerkte Liste. */
async function liste_laden(event: FetchEvent): Promise<Response> {
	const netz = fetch(event.request).then((a) => {
		event.waitUntil(liste_merken(a));
		return a;
	});
	const zu_lange = new Promise<'zu_lange'>((fertig) => setTimeout(() => fertig('zu_lange'), GEDULD_MS));
	try {
		const erste = await Promise.race([netz, zu_lange]);
		if (erste !== 'zu_lange') return erste;
		return (await gemerkte_liste()) ?? (await netz);
	} catch {
		return (await gemerkte_liste()) ?? Response.error();
	}
}

self.addEventListener('fetch', (event) => {
	const anfrage = event.request;
	const url = new URL(anfrage.url);
	if (url.origin !== self.location.origin) return;

	if (url.pathname.startsWith(mit_basis('abmelden')) || url.pathname.startsWith(mit_basis('anmelden'))) {
		event.waitUntil(caches.delete(SEITEN));
		return;
	}
	if (anfrage.method !== 'GET') return;

	if (in_der_huelle.has(url.pathname)) {
		event.respondWith(caches.match(url.pathname).then((a) => a ?? fetch(anfrage)));
		return;
	}

	if (anfrage.mode !== 'navigate') return;

	if (url.pathname === LISTE) {
		event.respondWith(liste_laden(event));
		return;
	}

	// Der Start (2026-12-06: `/` führt nach `/heute`). Im Laden ist das
	// Netz oft zäh; dann soll die App nicht auf den Überblick warten,
	// sondern nach derselben Geduld die gemerkte Liste zeigen.
	if (START.has(url.pathname)) {
		event.respondWith(start_laden(event));
		return;
	}

	// Jede andere Seite: wie immer übers Netz. Nur wenn das scheitert
	// und eine Liste gemerkt ist, dorthin statt auf Safaris Fehlerseite.
	event.respondWith(
		fetch(anfrage).catch(async () => {
			const gemerkt = await (await caches.open(SEITEN)).match(LISTE);
			return gemerkt ? Response.redirect(LISTE, 302) : Response.error();
		})
	);
});

/*
 * Die Seite meldet „liste_merken“, wenn sie in den Hintergrund geht
 * oder die Liste zeigt. Innerhalb der App lädt SvelteKit nur Daten, nie
 * die ganze Seite – ohne diesen Anstoß wäre die gemerkte Liste so alt
 * wie der letzte Kaltstart. Höchstens einmal pro Minute.
 */
let zuletzt_gemerkt = 0;
self.addEventListener('message', (event) => {
	if (event.data !== 'liste_merken' || Date.now() - zuletzt_gemerkt < 60_000) return;
	zuletzt_gemerkt = Date.now();
	event.waitUntil(
		fetch(LISTE, { credentials: 'same-origin', redirect: 'manual' })
			.then(liste_merken)
			.catch(() => {})
	);
});

type Nutzlast = { titel: string; text?: string; pfad?: string; marke?: string };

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

	event.waitUntil(
		self.registration.showNotification(daten.titel, {
			body: daten.text,
			icon: mit_basis('symbol-192.png'),
			badge: mit_basis('symbol-192.png'),
			data: { pfad: mit_basis(daten.pfad ?? '/heute') },
			// Gleiche Marke ersetzt die vorige Meldung, statt den
			// Sperrbildschirm vollzustapeln.
			tag: daten.marke ?? 'styr',
			renotify: true
		})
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
					await f.focus();
					if ('navigate' in f) await f.navigate(pfad);
					return;
				}
			}

			await self.clients.openWindow(pfad);
		})()
	);
});
