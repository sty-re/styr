/**
 * Erzeugt die PNG-Fassungen des App-Symbols aus static/symbol.svg und
 * werkzeuge/symbol-maskable.svg (Motiv auf 80 %, für `purpose: maskable`).
 * Rendert mit Chromium aus @playwright/test.
 *
 * Aufruf aus app/:  node werkzeuge/symbol-erzeugen.mjs
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const auftraege = [
	['static/symbol.svg', 'static/symbol-180.png', 180],
	['static/symbol.svg', 'static/symbol-192.png', 192],
	['static/symbol.svg', 'static/symbol-512.png', 512],
	['werkzeuge/symbol-maskable.svg', 'static/symbol-512-maskable.png', 512]
];

// Die freiwillig installierbaren Symbole haben einen festen dunklen Untergrund.
for (const art of ['akzent', 'farbe']) {
	const basis = 'static/dunkel/' + art;
	for (const px of [180, 192, 512]) {
		auftraege.push([basis + '.svg', basis + '-' + px + '.png', px]);
	}
	auftraege.push([basis + '.svg', basis + '-maskierbar.png', 512, 0.8]);
}

const browser = await chromium.launch();
const seite = await browser.newPage();
for (const [quelle, ziel, g, skala = 1] of auftraege) {
	const svg = readFileSync(quelle, 'utf8');
	await seite.setViewportSize({ width: g, height: g });
	await seite.setContent(`<style>body{margin:0;background:#111113}svg{display:block;width:${g}px;height:${g}px;transform:scale(${skala})}</style>${svg}`);
	await seite.screenshot({ path: ziel, clip: { x: 0, y: 0, width: g, height: g } });
	console.log(`  ${ziel}`);
}
await browser.close();
