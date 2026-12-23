#!/usr/bin/env node
// Setzt ein Bildschirmfoto in einen iPhone-Rahmen: Gehäuse, Dynamic Island,
// Statusleiste mit 9:41, Empfang, WLAN und Akku. Hintergrund durchsichtig.
//
// Das Foto zeigt nur, was unter der Statusleiste liegt: 393 × 793 bei
// doppelter Dichte (786 × 1586 px). Die Statusleiste (59 pt) kommt hier
// dazu, zusammen ergibt das den Bildschirm eines iPhone mit 393 × 852 pt.
// Ihre Farbe ist die des Fotos ganz oben, die Schrift richtet sich nach
// hell oder dunkel.
//
// Ergebnis: 846 × 1764 px. bildschirmfotos.mjs ruft das für jedes Foto auf.
// Von Hand, etwa für ein Foto aus einer anderen Quelle:
//
//   node website/werkzeuge/iphone-rahmen.mjs <foto.png> <ziel.png> [--dunkel]

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { playwright } from './playwright.mjs';
import { schrift_laden } from './schrift.mjs';

/** Größe des Fotos (ohne Statusleiste) in Punkten, wie bildschirmfotos.mjs es aufnimmt. */
export const FOTO = { breite: 393, hoehe: 793 };
/** Größe des fertigen Bildes in Pixeln (doppelte Dichte). */
export const RAHMEN = { breite: 846, hoehe: 1764 };

const STATUSLEISTE = 118; // 59 pt
const symbole = `<svg width="38" height="24" viewBox="0 0 19 12" fill="currentColor"><rect x="0" y="8" width="3.2" height="4" rx=".8"/><rect x="5" y="5.5" width="3.2" height="6.5" rx=".8"/><rect x="10" y="3" width="3.2" height="9" rx=".8"/><rect x="15" y="0" width="3.2" height="12" rx=".8"/></svg>
<svg width="34" height="24" viewBox="0 0 17 12" fill="currentColor"><path d="M8.5 2.3c2.4 0 4.6.9 6.3 2.5l1.2-1.2C14 1.6 11.4.5 8.5.5S3 1.6 1 3.6l1.2 1.2C3.9 3.2 6.1 2.3 8.5 2.3zm0 3.4c1.5 0 2.8.6 3.9 1.5l1.2-1.2C12.2 4.7 10.4 3.9 8.5 3.9S4.8 4.7 3.4 6l1.2 1.2c1.1-.9 2.4-1.5 3.9-1.5zm0 3.3c.6 0 1.1.2 1.5.6L8.5 11.1 7 9.6c.4-.4.9-.6 1.5-.6z"/></svg>
<svg width="56" height="26" viewBox="0 0 28 13"><rect x=".5" y=".5" width="24" height="12" rx="3.8" fill="none" stroke="currentColor" stroke-opacity=".4"/><rect x="2" y="2" width="21" height="9" rx="2.5" fill="currentColor"/><path d="M26 4.5v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2z" fill="currentColor" fill-opacity=".4"/></svg>`;

function seite(png_base64, dunkel) {
	return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{background:transparent;width:${RAHMEN.breite}px;height:${RAHMEN.hoehe}px;overflow:hidden}
body{font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased}
.gehaeuse{position:relative;width:${RAHMEN.breite}px;height:${RAHMEN.hoehe}px;border-radius:132px;padding:6px;
  background:linear-gradient(135deg,#8d8f93,#4a4c50 30%,#6f7175 55%,#3d3f42 80%,#7d7f83)}
.knopf{position:absolute;width:5px;background:#5a5c60;border-radius:3px}
.rand{height:100%;background:#000;border-radius:126px;padding:24px}
.schirm{position:relative;height:100%;border-radius:104px;overflow:hidden;background:#000}
.leiste{height:${STATUSLEISTE}px;position:relative;color:${dunkel ? '#fff' : '#000'}}
.insel{position:absolute;top:22px;left:50%;transform:translateX(-50%);width:252px;height:74px;border-radius:37px;background:#000;
  ${dunkel ? 'box-shadow:0 0 0 2px #1d1d1f' : ''}}
.zeit{position:absolute;top:34px;left:0;width:262px;text-align:center;font-size:35px;font-weight:600;letter-spacing:-.3px}
.symbole{position:absolute;top:40px;right:62px;display:flex;gap:14px;align-items:center}
img{display:block;width:786px}
</style></head><body>
<div class="gehaeuse">
 <div class="knopf" style="left:0;top:250px;height:50px"></div><div class="knopf" style="left:0;top:360px;height:100px"></div>
 <div class="knopf" style="left:0;top:480px;height:100px"></div><div class="knopf" style="right:0;top:400px;height:160px"></div>
 <div class="rand"><div class="schirm">
  <div class="leiste"><div class="zeit">9:41</div><div class="insel"></div><div class="symbole">${symbole}</div></div>
  <img src="data:image/png;base64,${png_base64}">
 </div></div>
</div>
<script>
// Die Statusleiste bekommt die Farbe der obersten Zeile des Fotos.
const b = document.querySelector('img');
b.decode().then(() => {
  const c = document.createElement('canvas'); c.width = 1; c.height = 1;
  const x = c.getContext('2d'); x.drawImage(b, 0, 0, 1, 1, 0, 0, 1, 1);
  const [r, g, bl] = x.getImageData(0, 0, 1, 1).data;
  document.querySelector('.schirm').style.background = 'rgb(' + r + ',' + g + ',' + bl + ')';
  document.body.dataset.fertig = '1';
});
</script></body></html>`;
}

/**
 * @param {import('playwright-core').Browser} browser
 * @param {Buffer} png  Foto 786 × 1586 px
 * @param {{ dunkel: boolean }} optionen
 * @returns {Promise<Buffer>}  846 × 1764 px, durchsichtiger Hintergrund
 */
export async function rahmen(browser, png, { dunkel }) {
	const k = await browser.newContext({
		viewport: { width: RAHMEN.breite, height: RAHMEN.hoehe },
		deviceScaleFactor: 1
	});
	try {
		await schrift_laden(k);
		const s = await k.newPage();
		await s.setContent(seite(png.toString('base64'), dunkel));
		await s.waitForSelector('body[data-fertig]');
		await s.evaluate(() => document.fonts.ready);
		return await s.screenshot({ omitBackground: true });
	} finally {
		await k.close();
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [quelle, ziel] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
	if (!quelle || !ziel) {
		console.error('Aufruf: node website/werkzeuge/iphone-rahmen.mjs <foto.png> <ziel.png> [--dunkel]');
		process.exit(2);
	}
	const { chromium } = await playwright();
	const browser = await chromium.launch();
	writeFileSync(ziel, await rahmen(browser, readFileSync(quelle), { dunkel: process.argv.includes('--dunkel') }));
	await browser.close();
	console.log(`rahmen  ${ziel}`);
}
