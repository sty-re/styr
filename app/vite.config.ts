import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-node';
import { defineConfig, type Plugin } from 'vite';

/**
 * SvelteKit 3 schreibt bei öffentlichen Env-Variablen `from "/_app/env.js"`
 * in den gebauten Service Worker. Relativ (`./_app/env.js`) funktioniert
 * derselbe Build sowohl unter `/` als auch hinter Home Assistant Ingress
 * (`/api/hassio_ingress/<token>/service-worker.js`).
 */
function service_worker_relativ(): Plugin {
	return {
		name: 'styr-service-worker-relativ',
		enforce: 'post',
		generateBundle(_options, bundle) {
			const sw = bundle['service-worker.js'];
			if (sw && sw.type === 'chunk') {
				sw.code = sw.code.replace(/(from\s*["'])\/_app\/env\.js(["'])/g, '$1./_app/env.js$2');
			}
		}
	};
}

/**
 * Seit SvelteKit 3 steht die Kit-Konfiguration hier statt in einer
 * eigenen svelte.config.js.
 */
export default defineConfig({
	// Mehrere Server aus demselben node_modules (Oberflächentests je Gerät, Worktrees) nähmen sich sonst die Zwischenablage weg.
	cacheDir: process.env.VITE_ZWISCHENABLAGE || undefined,
	plugins: [
		sveltekit({
			adapter: adapter(),
			// Die CSRF-Herkunftsprüfung übernimmt `hooks.server.ts` (`csrf_erlaubt()`):
			// So funktionieren Formular-POSTs sowohl direkt über ein festes `ORIGIN`
			// als auch über Home Assistant Ingress (nur von `HA_INGRESS_VERTRAUT`
			// mit gültigem `X-Ingress-Path`, geprüft gegen den weitergeleiteten Host).
			// Für alle anderen Anfragen bleibt die Prüfung strikt auf `event.url.origin`.
			csrf: { trustedOrigins: ['*'] },
			// Angemeldet wird in routes/+layout.svelte, nur außerhalb von
			// Ingress: Home Assistant liefert dort keine Service Worker aus.
			serviceWorker: { register: false }
		}),
		service_worker_relativ()
	],
	server: {
		host: '127.0.0.1',
		port: 5176,
		watch: {
			// Playwright schreibt während der Oberflächentests Spuren mit
			// HTML-Dateien nach tests-e2e/. Vite lud dann jede offene Seite
			// neu, und ein Test brach mitten im Seitenwechsel ab.
			ignored: ['**/tests-e2e/**']
		}
	}
});
