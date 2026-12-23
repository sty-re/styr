import { defineConfig } from 'vitest/config';
import { transformWithOxc, type Plugin } from 'vite';
import { compileModule } from 'svelte/compiler';
import { fileURLToPath } from 'node:url';

/** Runen in `*.svelte.ts`, wie im Browser. Das übernimmt sonst das SvelteKit-Plugin. */
const runen: Plugin = {
	name: 'runen',
	enforce: 'pre',
	async transform(code, id) {
		if (!id.endsWith('.svelte.ts')) return;
		const js = await transformWithOxc(code, id, { target: 'esnext', tsconfig: false } as any);
		return compileModule(js.code, { filename: id, generate: 'client' }).js;
	}
};

/**
 * Eigene Konfiguration ohne das SvelteKit-Plugin: Die Tests laufen
 * gegen eine eingebettete Postgres-Datenbank im Speicher (PGlite) mit
 * denselben Migrationen wie in Betrieb – **nie** gegen eine Datenbank
 * in Betrieb.
 */
export default defineConfig({
	plugins: [runen],
	// tsconfig.json erbt von $app/tsconfig, das nur das SvelteKit-Plugin kennt.
	oxc: { tsconfig: false } as any,
	resolve: {
		alias: {
			'#lib': fileURLToPath(new URL('./src/lib', import.meta.url)),
			// Ohne SvelteKit-Plugin gibt es $app/env/private nicht; der
			// Ersatz liefert leere Werte (Push, Metriken, HA sind dann aus).
			'$app/env/private': fileURLToPath(new URL('./tests/umgebung.ts', import.meta.url)),
			'$app/env/public': fileURLToPath(new URL('./tests/umgebung.ts', import.meta.url)),
			// Nach den beiden oben: Vite nimmt den ersten passenden Eintrag.
			// Für hooks.server.ts (`dev`), in den Tests immer der gebaute Fall.
			'$app/env': fileURLToPath(new URL('./tests/app_env.ts', import.meta.url))
		}
	},
	test: {
		include: ['tests/**/*.test.ts'],
		// Wie im Container (Dockerfile): "heute" ist der Berliner Tag.
		env: { TZ: 'Europe/Berlin' },
		setupFiles: ['tests/setup.ts'],
		testTimeout: 30_000,
		hookTimeout: 60_000
	}
});
