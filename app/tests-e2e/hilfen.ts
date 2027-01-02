/**
 * Gemeinsames für die Oberflächentests (playwright.config.ts).
 *
 * `test` ersetzt das von Playwright: Jeder Test sammelt nebenbei
 * Konsolenfehler und Abstürze der Seite und scheitert daran, auch wenn
 * alles andere stimmt. Eine Seite, die gut aussieht, aber im Hintergrund
 * wirft, ist nicht in Ordnung.
 */
import { test as basis, expect, type Locator, type Page, type Request, type TestInfo } from '@playwright/test';

export { expect };

/** Die fünf Bereiche in der Reihenfolge der Navigation (lib/navigation.ts). */
export const BEREICHE = [
	{ pfad: '/heute', name: 'Heute', titel: 'Heute' },
	{ pfad: '/essen', name: 'Essen', titel: 'Essen' },
	{ pfad: '/liste', name: 'Liste', titel: 'Einkaufsliste' },
	{ pfad: '/vorrat', name: 'Vorrat', titel: 'Vorrat' },
	// Ab 1100 × 500 px heißt die Übersicht nach dem, was sie zeigt (Seitenkopf `titel_breit`).
	{ pfad: '/rezepte', name: 'Rezepte', titel: 'Rezepte', titel_breit: 'Das geht mit dem Vorrat' }
] as const;

/** Wartezeit beim Abhaken, bevor es zum Server geht (lib/abhaken.svelte.ts). */
export const HALTEN_MS = 1400;

/**
 * Konsolenmeldungen, die kein Fehler von Styr sind. Bewusst kurz halten
 * und jeden Eintrag begründen.
 */
const HARMLOS: RegExp[] = [
	// Vite meldet im Dev-Server abgebrochene HMR-Verbindungen beim Seitenwechsel.
	/\[vite\] (server connection lost|failed to connect)/i
];

export const test = basis.extend<{ fehlerwache: void; erwartete_fehler: RegExp[] }>({
	/*
	 * Playwrights WebKit unter Linux (CI) meldet `navigator.onLine === false`,
	 * obwohl der Server erreichbar ist, auch mit `setOffline(false)`. Styr
	 * hält dann jede Navigation an und zeigt „Keine Verbindung“
	 * (beforeNavigate im Layout, lib/netz.ts). Die Tests laufen immer mit
	 * Netz, deshalb sagt der Browser hier, was stimmt.
	 */
	context: async ({ context, browserName }, use) => {
		if (browserName === 'webkit' && process.platform === 'linux') {
			await context.addInitScript(() =>
				Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => true })
			);
		}
		await use(context);
	},
	/** Ein Test, der einen Fehler absichtlich auslöst (404), trägt ihn hier ein. */
	erwartete_fehler: async ({}, use) => use([]),
	fehlerwache: [
		async ({ page, erwartete_fehler }, use, info) => {
			beobachten(page);
			const fehler: string[] = [];
			page.on('pageerror', (e) => fehler.push(`Absturz: ${e.message}`));
			page.on('console', (m) => {
				if (m.type() !== 'error') return;
				const text = m.text();
				if ([...HARMLOS, ...erwartete_fehler].some((r) => r.test(text))) return;
				fehler.push(`Konsole: ${text}`);
			});
			await use();
			if (info.status === info.expectedStatus) {
				expect(fehler, 'Fehler in der Konsole oder Absturz der Seite').toEqual([]);
			}
		},
		{ auto: true }
	]
});

/**
 * Seite öffnen und warten, bis Svelte sie übernommen hat. Vorher sieht
 * eine Seite fertig aus, aber Knöpfe ohne Formular tun noch nichts.
 *
 * Zwei Bedingungen: SvelteKit setzt `sveltekit:metadata` in
 * history.state, sobald der Router läuft – beim ersten Aufruf einer
 * Seite im Dev-Server aber noch **bevor** alle Komponenten hydriert sind
 * (am 2026-12-15 gesehen: Fokus im Vorschlagsfeld ging an `onfocus`
 * vorbei, es kamen keine Vorschläge). Deshalb zusätzlich warten, bis
 * keine Module mehr nachgeladen werden. Der offene Ereigniskanal `/live`
 * hält `networkidle` nicht auf.
 *
 * Steht schon eine Seite offen, wartet es vorher, bis sie nichts mehr
 * speichert oder nachlädt: Nach einer Aktion lädt SvelteKit die Daten neu
 * und schreibt den Verlauf, und WebKit bricht ein `goto` mittendrin ab
 * („interrupted by another navigation“).
 */
export async function oeffnen(page: Page, pfad: string) {
	if (page.url() !== 'about:blank') await still(page);
	await page.goto(pfad);
	await bereit(page);
}

/**
 * Anfragen, die eine Seite gerade offen hat. Der Ereigniskanal `/live`
 * bleibt immer offen und zählt nicht.
 */
const unterwegs = new WeakMap<Page, { offen: Set<Request>; zuletzt: number }>();

export function beobachten(page: Page) {
	const stand = { offen: new Set<Request>(), zuletzt: Date.now() };
	unterwegs.set(page, stand);
	const fertig = (r: Request) => {
		stand.offen.delete(r);
		stand.zuletzt = Date.now();
	};
	page.on('request', (r) => {
		if (new URL(r.url()).pathname === '/live') return;
		stand.offen.add(r);
		stand.zuletzt = Date.now();
	});
	page.on('requestfinished', fertig);
	page.on('requestfailed', fertig);
}

/**
 * Warten, bis die Seite nichts mehr lädt oder speichert (300 ms Ruhe).
 * `waitForLoadState('networkidle')` hilft nach einem Klick nicht: Es
 * kehrt sofort zurück, wenn die Seite schon einmal still war.
 */
export async function still(page: Page) {
	const stand = unterwegs.get(page)!;
	await expect
		.poll(() => stand.offen.size === 0 && Date.now() - stand.zuletzt >= 300, { intervals: [100] })
		.toBe(true);
}

/**
 * Neu laden, erst wenn nichts mehr unterwegs ist. Ein Neuladen mitten
 * in eine Aktion bricht sie ab, WebKit meldet dann „Frame load interrupted“.
 */
export async function neu_laden(page: Page) {
	await still(page);
	await page.reload();
	await bereit(page);
}

/**
 * Zwischen zwei Knöpfen an derselben Stelle: So schnell wie ein Test tippt
 * niemand. Binnen einer halben Sekunde zählt es als Doppeltipp auf den ersten
 * (lib/doppelklick.ts), und der zweite Knopf bekommt nichts davon mit.
 */
export const absetzen = (page: Page) => page.waitForTimeout(550);

/** Nach einem Seitenwechsel im Browser: warten, bis die App wieder steht. */
export async function bereit(page: Page) {
	await page.waitForLoadState('networkidle');
	await page.waitForFunction(() => !!history.state && 'sveltekit:metadata' in history.state);
}

/** Läuft der Test im iPhone-Projekt (schwebende Tab-Kapsel statt Seitenleiste)? */
export const ist_iphone = (info: TestInfo) => info.project.name === 'iphone';

/** Sichtbarer Text der Seitenüberschrift (ohne die per CSS versteckte Fassung). */
export const ueberschrift = (page: Page) => page.getByRole('heading', { level: 1 }).first().innerText();

/** Name eines Tabs, ohne die Zahl dahinter („Liste , 9“). */
export const tab = (page: Page, name: string) =>
	page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: new RegExp(`^${name}\\b`) });

/** Eindeutiger Name für etwas, das ein Test anlegt und wieder löscht. */
export const testname = (art: string) => `${art} e2e ${Math.random().toString(36).slice(2, 7)}`;

/** Breit genug, dass die Seitenleiste offen steht und sich einklappen lässt (ab 1100 × 500 px)? */
export const ist_breit = (page: Page) => page.viewportSize()!.width >= 1100 && page.viewportSize()!.height >= 500;

/**
 * Name einer Zeile der Einkaufsliste: sichtbarer Text („Zwiebeln 3“, mit
 * Ladenmarke), dann die Handlung (#UX-2). Der Test kennt meist nur die
 * Bezeichnung, Menge und Laden dürfen dazwischen stehen.
 */
export const listenzeile = (bezeichnung: string, handlung = 'abhaken|zurück auf die Liste') =>
	new RegExp(`^${bezeichnung.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: .+)? (?:${handlung})$`);

/**
 * Ein Mikrofon haben die Testbrowser nicht alle. Nachgebaut ist nur das
 * Gerät, der Weg danach ist echt. Was gesagt wird, steht in `window.sagt`,
 * der nachgebaute Anbieter liest es aus der Aufnahme (werkzeuge/ki-spielen.mjs).
 */
export async function mikrofon_nachbauen(page: Page) {
	await page.addInitScript(() => {
		class Recorder {
			static isTypeSupported = () => true;
			state = 'inactive';
			mimeType = 'audio/webm';
			ondataavailable?: (e: { data: Blob }) => void;
			onstop?: () => void;
			start() {
				this.state = 'recording';
			}
			stop() {
				this.state = 'inactive';
				setTimeout(() => {
					this.ondataavailable?.({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]), `SAGT:${(window as unknown as { sagt?: string }).sagt ?? '800 Gramm Tomaten dazugeben, 45 Minuten köcheln.'};`], { type: 'audio/webm' }) });
					this.onstop?.();
				});
			}
		}
		Object.assign(window, { MediaRecorder: Recorder });
		Object.defineProperty(Navigator.prototype, 'mediaDevices', { configurable: true, get: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }) });
	});
}

/** Steht „Sichern“ grau da, weil es nichts zu sichern gibt? */
export const ist_grau = (knopf: Locator) =>
	knopf.evaluate((k) => {
		const probe = document.createElement('i');
		probe.style.background = 'var(--ruhend)';
		k.append(probe);
		const grau = getComputedStyle(probe).backgroundColor;
		probe.remove();
		return getComputedStyle(k).backgroundColor === grau;
	});
