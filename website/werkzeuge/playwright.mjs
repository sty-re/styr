// Lädt Playwright, ohne dass website/ ein eigenes Paket braucht.
//
// Gesucht wird in dieser Reihenfolge:
//   1. STYR_PLAYWRIGHT: ein Ordner oder eine package.json, unter der
//      playwright-core oder @playwright/test installiert ist
//   2. app/ dieses Repos (dort ist @playwright/test eine Entwicklungsabhängigkeit)
//   3. ein global oder neben website/ installiertes playwright-core
//
// Die Browser installiert `npx playwright install chromium` in app/.

import { createRequire } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = dirname(fileURLToPath(import.meta.url));
export const WEBSITE = resolve(HIER, '..');
export const REPO = resolve(WEBSITE, '..');

export async function playwright() {
	const orte = [process.env.STYR_PLAYWRIGHT, join(REPO, 'app'), WEBSITE].filter(Boolean);
	for (const ort of orte) {
		const anker = existsSync(ort) && statSync(ort).isDirectory() ? join(ort, 'package.json') : ort;
		const require = createRequire(anker);
		for (const paket of ['playwright-core', '@playwright/test', 'playwright']) {
			try {
				const pw = require(paket);
				if (pw.chromium) return pw;
			} catch {
				// weiter suchen
			}
		}
	}
	try {
		return await import('playwright-core');
	} catch {
		console.error(
			'Playwright nicht gefunden. In app/ `npm ci` ausführen, oder STYR_PLAYWRIGHT auf einen Ordner mit playwright-core setzen.'
		);
		process.exit(1);
	}
}

export const warte = (ms) => new Promise((r) => setTimeout(r, ms));
