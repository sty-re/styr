#!/usr/bin/env node
// Bildschirmfotos für sty.re und docs.sty.re aus einer laufenden Styr-Instanz,
// in iPhone-Größe (393 × 852, doppelte Dichte), hell und dunkel, jedes in
// einem iPhone-Rahmen mit Statusleiste (iphone-rahmen.mjs).
//
//   node website/werkzeuge/bildschirmfotos.mjs <basis-url> [optionen]
//
//   --nur heute,liste      nur diese Fotos
//   --rezept <id>          dieses Rezept für „rezept“ und „kochen“ (sonst das erste)
//   --ziel <ordner>        statt website/bilder/
//   --ohne-rahmen          nur das Foto, 393 × 852, ohne Rahmen und Statusleiste
//
// Anmeldung: Läuft die Instanz mit `npm run dev` und SCHEIN_BENUTZER, ist
// man ohne Weiteres angemeldet. Sonst Benutzername und Passwort eines
// lokalen Kontos über die Umgebung: STYR_BENUTZER und STYR_PASSWORT.
//
// „einrichten“ gibt es nur, solange die Datenbank leer ist, „anmelden“ nur
// ohne Schein-Anmeldung. Was nicht geht, wird übersprungen und gemeldet.
// Die Instanz sollte neutrale Testdaten haben (`npm run db:testdaten`).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { playwright, warte, WEBSITE } from './playwright.mjs';
import { FOTO, rahmen } from './iphone-rahmen.mjs';

const args = process.argv.slice(2);
const wert = (name) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
};
const basis = args[0] && !args[0].startsWith('--') ? args[0].replace(/\/$/, '') : null;
if (!basis) {
	console.error('Aufruf: node website/werkzeuge/bildschirmfotos.mjs <basis-url> [--nur a,b] [--rezept id] [--ziel ordner]');
	process.exit(2);
}
const ziel = resolve(wert('--ziel') ?? join(WEBSITE, 'bilder'));
const nur = wert('--nur')?.split(',').map((s) => s.trim());
const rezept_id = wert('--rezept');
const mit_rahmen = !args.includes('--ohne-rahmen');
const BENUTZER = process.env.STYR_BENUTZER;
const PASSWORT = process.env.STYR_PASSWORT;
mkdirSync(ziel, { recursive: true });

/** Name → wie man hinkommt. `ohne_anmeldung`: in einem frischen Kontext. */
const FOTOS = [
	{ name: 'einrichten', weg: '/einrichten', ohne_anmeldung: true },
	{ name: 'anmelden', weg: '/anmelden', ohne_anmeldung: true },
	{ name: 'heute', weg: '/heute' },
	{ name: 'liste', weg: '/liste' },
	{ name: 'vorrat', weg: '/vorrat' },
	{ name: 'essen', weg: '/essen' },
	{ name: 'rezept', weg: 'rezept' },
	{ name: 'kochen', weg: 'rezept', kochen: true },
	{ name: 'personen', weg: '/einstellungen/personen' }
].filter((f) => !nur || nur.includes(f.name));

const { chromium } = await playwright();
const browser = await chromium.launch();
const kontext_optionen = (dunkel) => ({
	// Mit Rahmen fehlt oben die Statusleiste (59 pt), die der Rahmen dazusetzt.
	viewport: mit_rahmen ? { width: FOTO.breite, height: FOTO.hoehe } : { width: 393, height: 852 },
	deviceScaleFactor: 2,
	isMobile: true,
	hasTouch: true,
	colorScheme: dunkel ? 'dark' : 'light',
	locale: 'de-DE',
	timezoneId: 'Europe/Berlin'
});

/** Zur Seite und warten, bis sie steht. /live hält eine Leitung offen, deshalb kein networkidle. */
async function oeffnen(seite, weg) {
	await seite.goto(`${basis}${weg}`, { waitUntil: 'load' });
	await seite.evaluate(() => document.fonts.ready);
	await warte(800);
}

let angemeldet_zustand = null;
async function anmelden() {
	if (angemeldet_zustand) return angemeldet_zustand;
	const k = await browser.newContext(kontext_optionen(false));
	const s = await k.newPage();
	await oeffnen(s, '/heute');
	if (new URL(s.url()).pathname.startsWith('/anmelden')) {
		if (!BENUTZER || !PASSWORT) {
			console.error('Styr verlangt eine Anmeldung. STYR_BENUTZER und STYR_PASSWORT setzen (lokales Konto).');
			await browser.close();
			process.exit(1);
		}
		await s.getByLabel('Benutzername').fill(BENUTZER);
		await s.getByLabel('Passwort').fill(PASSWORT);
		await s.getByRole('button', { name: 'Anmelden' }).click();
		await s.waitForURL((u) => !u.pathname.startsWith('/anmelden'), { timeout: 15000 });
	}
	angemeldet_zustand = await k.storageState();
	await k.close();
	return angemeldet_zustand;
}

let rezept_weg = rezept_id ? `/rezepte/${rezept_id}` : null;
async function rezept_finden(seite) {
	if (rezept_weg) return rezept_weg;
	await oeffnen(seite, '/rezepte');
	const href = await seite.locator('a[href^="/rezepte/"]').first().getAttribute('href').catch(() => null);
	if (!href) throw new Error('Kein Rezept gefunden. Testdaten einspielen oder --rezept <id> angeben.');
	rezept_weg = href.split('?')[0];
	return rezept_weg;
}

const geschrieben = [];
const uebersprungen = [];
for (const foto of FOTOS) {
	for (const dunkel of [false, true]) {
		const datei = join(ziel, `${foto.name}-${dunkel ? 'dunkel' : 'hell'}.png`);
		const k = await browser.newContext({
			...kontext_optionen(dunkel),
			...(foto.ohne_anmeldung ? {} : { storageState: await anmelden() })
		});
		const s = await k.newPage();
		s.on('pageerror', (f) => console.warn(`[${foto.name}] Fehler in der Seite: ${f.message}`));
		try {
			const weg = foto.weg === 'rezept' ? await rezept_finden(s) : foto.weg;
			await oeffnen(s, weg);
			const da = new URL(s.url()).pathname;
			if (!da.startsWith(weg)) {
				uebersprungen.push(`${foto.name}: ${weg} leitet nach ${da} weiter`);
				break;
			}
			if (foto.kochen) {
				await s.getByRole('button', { name: 'Kochen', exact: true }).click();
				await s.locator('dialog.kochmodus').waitFor({ state: 'visible' });
				await warte(600);
			}
			const foto_png = await s.screenshot();
			writeFileSync(datei, mit_rahmen ? await rahmen(browser, foto_png, { dunkel }) : foto_png);
			geschrieben.push(datei);
		} catch (f) {
			uebersprungen.push(`${foto.name}: ${f.message.split('\n')[0]}`);
			break;
		} finally {
			await k.close();
		}
	}
}
await browser.close();

for (const d of geschrieben) console.log(`foto  ${d}`);
for (const u of uebersprungen) console.warn(`übersprungen  ${u}`);
console.log('Danach: node website/bauen.mjs');
