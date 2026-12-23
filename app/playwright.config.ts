import { defineConfig, devices } from '@playwright/test';

/**
 * Oberflächentests (2026-12-15): Styr im echten Browser bedienen, so wie
 * man es im Alltag tut. Die Logik prüft Vitest in tests/, hier geht es um
 * das, was man sieht und antippt.
 *
 * Der Server ist ein eigener Dev-Server auf Port 5177 mit einer frischen
 * Datenbank im Speicher und den Testdaten aus werkzeuge/testdaten.ts
 * (werkzeuge/e2e-server.sh). `npm run dev` auf 5176 bleibt unberührt.
 *
 * Drei Geräte, wie Styr benutzt wird: iPhone (WebKit, schwebende
 * Tab-Kapsel), iPad (WebKit, ab 768 px feste Seitenleiste) und der Mac
 * (Chromium, damit auch eine zweite Engine mitläuft).
 *
 * **Ein Worker:** Alle Tests teilen eine Datenbank, und PGlite nimmt nur
 * eine Verbindung an. Tests, die etwas ändern, räumen es selbst wieder
 * weg, damit die Testdaten für den nächsten gleich aussehen.
 */
const PORT = Number(process.env.E2E_PORT ?? 5177);

/**
 * Playwrights WebKit für Windows stürzt beim Seitenwechsel mit View
 * Transitions ab („Target crashed“) oder bleibt darin hängen
 * (lib/uebergang.ts). Mit „Bewegung reduzieren“ lässt Styr den Übergang
 * weg. Unter Linux (CI) und macOS läuft der Übergang mit.
 */
const webkit_windows = process.platform === 'win32' ? { reducedMotion: 'reduce' as const } : {};

export default defineConfig({
	testDir: 'tests-e2e',
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: 30_000,
	expect: { timeout: 5_000 },
	forbidOnly: !!process.env.CI,
	reporter: [['list'], ['html', { open: 'never', outputFolder: 'tests-e2e/bericht' }]],
	outputDir: 'tests-e2e/ergebnisse',
	// Unter Windows bleibt der Server sonst nach dem Lauf stehen (tests-e2e/aufraeumen.ts).
	globalTeardown: './tests-e2e/aufraeumen.ts',
	use: {
		baseURL: `http://127.0.0.1:${PORT}`,
		locale: 'de-DE',
		timezoneId: 'Europe/Berlin',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure'
	},
	projects: [
		{ name: 'iphone', use: { ...devices['iPhone 15 Pro'], ...webkit_windows } },
		{ name: 'ipad', use: { ...devices['iPad Pro 11'], ...webkit_windows } },
		{ name: 'mac', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } }
	],
	webServer: {
		command: 'sh werkzeuge/e2e-server.sh',
		url: `http://127.0.0.1:${PORT}/gesundheit`,
		// Nie einen fremden Server weiterbenutzen: Die Tests verlassen
		// sich auf frisch eingespielte Testdaten.
		reuseExistingServer: false,
		timeout: 120_000,
		stdout: 'ignore',
		stderr: 'pipe'
	}
});
