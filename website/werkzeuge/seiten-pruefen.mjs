#!/usr/bin/env node
// Fotografiert die laufende Vorführung (node website/vorfuehren.mjs) bei
// 393 und 1280 px, hell und dunkel, und meldet waagrechten Überlauf.
//
//   node website/werkzeuge/seiten-pruefen.mjs <ziel-ordner> [weg …]
//
// Ohne Wege: alle Seiten aus den Sitemaps von sty.re und der Doku.

import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { playwright, warte } from './playwright.mjs';

const [ziel_arg, ...wege_arg] = process.argv.slice(2);
if (!ziel_arg) {
	console.error('Aufruf: node website/werkzeuge/seiten-pruefen.mjs <ziel-ordner> [weg …]');
	process.exit(2);
}
const ziel = resolve(ziel_arg);
mkdirSync(ziel, { recursive: true });

const START = 'http://127.0.0.1:4321';
const DOCS = 'http://127.0.0.1:4322';
let wege = wege_arg;
if (!wege.length) {
	const sitemap = await (await fetch(`${DOCS}/sitemap.xml`)).text();
	const start = await (await fetch(`${START}/sitemap.xml`)).text();
	wege = [...[...start.matchAll(/<loc>https:\/\/sty\.re([^<]*)<\/loc>/g)].map((m) => START + m[1]), ...[...sitemap.matchAll(/<loc>https:\/\/docs\.sty\.re([^<]*)<\/loc>/g)].map((m) => DOCS + m[1])];
}

const { chromium } = await playwright();
const browser = await chromium.launch();
let ueberlauf = 0;
for (const breite of [393, 1280]) {
	for (const dunkel of [false, true]) {
		const k = await browser.newContext({
			viewport: { width: breite, height: breite < 600 ? 852 : 900 },
			deviceScaleFactor: 2,
			isMobile: breite < 600,
			hasTouch: breite < 600,
			colorScheme: dunkel ? 'dark' : 'light',
			locale: 'de-DE'
		});
		const s = await k.newPage();
		for (const url of wege) {
			await s.goto(url, { waitUntil: 'load' });
			// Bilder mit loading="lazy" laden erst beim Scrollen.
			await s.evaluate(async () => {
				for (let y = 0; y < document.body.scrollHeight; y += innerHeight) {
					scrollTo(0, y);
					await new Promise((weiter) => setTimeout(weiter, 50));
				}
				scrollTo(0, 0);
				await Promise.all([...document.images].map((b) => (b.complete ? null : new Promise((fertig) => b.addEventListener('load', fertig, { once: true })))));
			});
			await warte(200);
			const breiter = await s.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
			if (breiter > 0) {
				ueberlauf++;
				console.warn(`Überlauf ${breiter}px: ${url} bei ${breite}px`);
			}
			const name = (new URL(url).port === '4321' ? 'start' : 'docs') + '-' + (new URL(url).pathname.replace(/\//g, '') || 'index') + `-${breite}-${dunkel ? 'dunkel' : 'hell'}.png`;
			await s.screenshot({ path: join(ziel, name), fullPage: true });
		}
		await k.close();
	}
}
await browser.close();
console.log(`${wege.length} Seiten, ${ueberlauf ? `${ueberlauf}× Überlauf` : 'kein Überlauf'}, Fotos in ${ziel}`);
