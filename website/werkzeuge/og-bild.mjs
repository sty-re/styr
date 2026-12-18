#!/usr/bin/env node
// Erzeugt website/bilder/og.png (1200 × 630) aus dem Styr-Symbol und dem
// Namen, als Bildschirmfoto einer kleinen HTML-Vorlage.
//
//   node website/werkzeuge/og-bild.mjs

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { playwright, REPO, WEBSITE } from './playwright.mjs';

const symbol = readFileSync(join(WEBSITE, 'bilder/marke.svg')).toString('base64');

const vorlage = `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><style>
html, body { margin: 0; width: 1200px; height: 630px; background: #ffffff; }
body {
	display: flex; align-items: center; gap: 64px; padding: 0 120px; box-sizing: border-box;
	font-family: -apple-system, BlinkMacSystemFont, system-ui, 'Segoe UI', Roboto, sans-serif; color: #1c1c1e;
}
img { width: 183px; height: 240px; }
h1 { font-size: 120px; line-height: 1; margin: 0 0 24px; font-weight: 700; letter-spacing: -0.02em; }
p { font-size: 40px; line-height: 1.3; margin: 0; color: #66666a; }
</style></head><body>
<img src="data:image/svg+xml;base64,${symbol}" alt="">
<div><h1>Styr</h1><p>Der Haushalt im Griff.</p></div>
</body></html>`;

const { chromium } = await playwright();
const browser = await chromium.launch();
const seite = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await seite.setContent(vorlage, { waitUntil: 'load' });
const ziel = join(WEBSITE, 'bilder/og.png');
await seite.screenshot({ path: ziel });
await browser.close();
console.log(`geschrieben: ${ziel}`);
