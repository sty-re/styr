#!/usr/bin/env node
// Zeigt die gebauten Seiten lokal:
//
//   node website/vorfuehren.mjs          baut und startet
//   node website/vorfuehren.mjs --ohne-bau
//
//   http://127.0.0.1:4321  sty.re
//   http://127.0.0.1:4322  docs.sty.re
//
// Verweise zwischen den beiden Seiten (https://sty.re, https://docs.sty.re)
// schreibt der Server in HTML beim Ausliefern auf die lokalen Adressen um.
// Die Dateien in dist/ bleiben, wie sie veröffentlicht werden.

import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HIER = dirname(fileURLToPath(import.meta.url));
const HOST = '127.0.0.1';
const SEITEN = [
	{ name: 'sty.re', port: 4321, echt: 'https://sty.re' },
	{ name: 'docs.sty.re', port: 4322, echt: 'https://docs.sty.re' }
];

if (!process.argv.includes('--ohne-bau')) {
	const bau = spawnSync(process.execPath, [join(HIER, 'bauen.mjs')], { stdio: 'inherit' });
	if (bau.status !== 0) process.exit(bau.status ?? 1);
}

const TYPEN = {
	'.html': 'text/html; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.svg': 'image/svg+xml',
	'.webp': 'image/webp',
	'.wasm': 'application/wasm',
	'.txt': 'text/plain; charset=utf-8',
	'.xml': 'application/xml; charset=utf-8'
};

function umschreiben(html) {
	for (const s of SEITEN) html = html.replaceAll(`href="${s.echt}`, `href="http://${HOST}:${s.port}`);
	return html;
}

for (const seite of SEITEN) {
	const wurzel = join(HIER, 'dist', seite.name);
	createServer((anfrage, antwort) => {
		let pfad;
		try {
			pfad = decodeURIComponent(new URL(anfrage.url, 'http://x').pathname);
		} catch {
			antwort.writeHead(400).end();
			return;
		}
		let datei = normalize(join(wurzel, pfad));
		if (datei !== wurzel && !datei.startsWith(wurzel + sep)) {
			antwort.writeHead(403).end();
			return;
		}
		if (existsSync(datei) && statSync(datei).isDirectory()) {
			if (!pfad.endsWith('/')) {
				antwort.writeHead(301, { location: pfad + '/' }).end();
				return;
			}
			datei = join(datei, 'index.html');
		}
		let status = 200;
		if (!existsSync(datei)) {
			status = 404;
			datei = join(wurzel, '404.html');
		}
		const typ = TYPEN[extname(datei)] ?? 'application/octet-stream';
		let inhalt = readFileSync(datei);
		if (typ.startsWith('text/html')) inhalt = umschreiben(inhalt.toString('utf8'));
		antwort.writeHead(status, { 'content-type': typ, 'cache-control': 'no-store' });
		antwort.end(inhalt);
	}).listen(seite.port, HOST, () => console.log(`${seite.name.padEnd(12)} http://${HOST}:${seite.port}`));
}
