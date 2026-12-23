#!/usr/bin/env node
// Bildschirmfotos für sty.re und docs.sty.re aus einer laufenden Styr-Instanz,
// in iPhone-Größe (393 × 852, doppelte Dichte), hell und dunkel, jedes in
// einem iPhone-Rahmen mit Statusleiste (iphone-rahmen.mjs). „zeitplan“ ist
// ein Rechner, 1200 × 750, ohne Rahmen.
//
//   node website/werkzeuge/bildschirmfotos.mjs <basis-url> [optionen]
//
//   --nur heute,liste      nur diese Fotos
//   --rezept <id>          dieses Rezept für „rezept“, „kochen“, „editor“ und
//                          „zeitplan“ (sonst die Lasagne)
//   --ziel <ordner>        statt website/bilder/
//   --ohne-rahmen          nur das Foto, 393 × 852, ohne Rahmen und Statusleiste
//
// Anmeldung: Läuft die Instanz mit `npm run dev` und SCHEIN_BENUTZER, ist
// man ohne Weiteres angemeldet. Sonst Benutzername und Passwort eines
// lokalen Kontos über die Umgebung: STYR_BENUTZER und STYR_PASSWORT.
//
// „einrichten“ gibt es nur, solange die Datenbank leer ist, „anmelden“ nur
// ohne Schein-Anmeldung, „abfotografieren“ und „gelesen“ nur mit dem
// nachgebauten Anbieter (app/werkzeuge/ki-spielen.mjs). Was nicht geht, wird übersprungen und gemeldet.
// Die Instanz sollte neutrale Testdaten haben (`npm run db:testdaten`).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { playwright, warte, WEBSITE } from './playwright.mjs';
import { FOTO, rahmen } from './iphone-rahmen.mjs';
import { kochbuchseite } from './kochbuchseite.mjs';
import { schrift_laden } from './schrift.mjs';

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

const knopf = (s, name) => s.getByRole('button', { name, exact: true });
const schritt = (s, nr) => s.getByRole('navigation', { name: 'Schritte' }).getByRole('button', { name: new RegExp(`^Schritt ${nr}:`) });

/**
 * Name → wie man hinkommt. `ohne_anmeldung`: in einem frischen Kontext.
 * `rezept`: die Seite dieses Rezepts, `weg` hängt sich daran. `tun`: was
 * danach noch zu tippen ist. Gibt es eine Funktion zurück, räumt die nach
 * dem Foto auf. `breit`: am Rechner.
 */
const FOTOS = [
	{ name: 'einrichten', weg: '/einrichten', ohne_anmeldung: true },
	{ name: 'anmelden', weg: '/anmelden', ohne_anmeldung: true },
	{ name: 'heute', weg: '/heute' },
	{ name: 'liste', weg: '/liste' },
	{ name: 'vorrat', weg: '/vorrat' },
	{ name: 'essen', weg: '/essen' },
	{ name: 'rezept', rezept: 'Lasagne', weg: '' },
	{ name: 'kochen', rezept: 'Lasagne', weg: '', tun: kochen },
	{ name: 'editor', rezept: 'Lasagne', weg: '/bearbeiten', tun: (s) => schritt(s, 3).click() },
	{ name: 'zeitplan', rezept: 'Lasagne', weg: '/bearbeiten', breit: { width: 1200, height: 750 }, tun: zeitplan },
	{ name: 'nach-zutat', rezept: 'Pfannkuchen', weg: '', tun: nach_zutat },
	{ name: 'aufnehmen', weg: '/rezepte', tun: aufnehmen },
	{ name: 'durchsehen', weg: '/rezepte', tun: durchsehen },
	// Erst gelesen: Beim allerersten Mal sagt das Blatt noch dazu, wohin die Fotos gehen.
	{ name: 'gelesen', weg: '/rezepte', tun: gelesen },
	{ name: 'abfotografieren', weg: '/rezepte', tun: abfotografieren },
	{ name: 'personen', weg: '/einstellungen/personen' }
].filter((f) => !nur || nur.includes(f.name));

const { chromium } = await playwright();
// Uhrzeitfelder richten sich nach der Sprache des Browsers, nicht nach `locale`.
const browser = await chromium.launch({ args: ['--lang=de-DE'], env: { ...process.env, LANGUAGE: 'de-DE' } });
const kontext_optionen = (dunkel, breit) => ({
	// Mit Rahmen fehlt oben die Statusleiste (59 pt), die der Rahmen dazusetzt.
	viewport: breit ?? (mit_rahmen ? { width: FOTO.breite, height: FOTO.hoehe } : { width: 393, height: 852 }),
	deviceScaleFactor: 2,
	isMobile: !breit,
	hasTouch: !breit,
	// Für die Ersatzschrift (schrift.mjs).
	bypassCSP: true,
	colorScheme: dunkel ? 'dark' : 'light',
	locale: 'de-DE',
	timezoneId: 'Europe/Berlin'
});

/** Zur Seite und warten, bis sie steht. /live hält eine Leitung offen, deshalb kein networkidle. */
async function oeffnen(seite, weg) {
	const antwort = await seite.goto(`${basis}${weg}`, { waitUntil: 'load' });
	if (antwort && !antwort.ok()) throw new Error(`${weg} antwortet mit ${antwort.status()}`);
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

async function rezept_finden(seite, titel) {
	if (rezept_id && titel === 'Lasagne') return `/rezepte/${rezept_id}`;
	await oeffnen(seite, '/rezepte');
	const link = seite.locator('a[href^="/rezepte/"]').filter({ hasText: titel }).first();
	const href = await link.getAttribute('href', { timeout: 5000 }).catch(() => null);
	if (!href) throw new Error(`Das Rezept ${titel} fehlt. Testdaten einspielen oder --rezept <id> angeben.`);
	return href.split('?')[0];
}

/* --- Handgriffe ------------------------------------------------------ */

async function kochen(s) {
	await knopf(s, 'Kochen').click();
	const modus = s.locator('dialog.kochmodus');
	await modus.waitFor({ state: 'visible' });
	// Sonst steht im nächsten Foto „auf 2 Geräten“.
	return async () => {
		await knopf(modus, 'Fertig').first().click();
		await modus.waitFor({ state: 'hidden' });
	};
}

async function zeitplan(s) {
	await knopf(s, 'Seitenleiste ausblenden').click();
	await knopf(s, 'Mehr').click();
	await s.getByRole('menuitem', { name: 'Zeitplan' }).click();
	await s.getByLabel('Essen um').fill('19:00');
	await s.getByLabel('Essen um').blur();
	await s.getByRole('button', { name: /Hackfleisch dazugeben/ }).click();
}

async function nach_zutat(s) {
	await knopf(s, 'Nach einer Zutat rechnen').click();
	await s.getByLabel('Mehl in g').fill('730');
}

/** Löscht ein Rezept, das nur für ein Foto da war. */
const wieder_weg = (s, id) => async () => {
	// Erst hinaus: Der offene Editor würde das gelöschte Rezept noch einmal holen.
	await oeffnen(s, '/rezepte');
	await s.evaluate((x) => fetch(`/rezepte/${x}/dokument`, { method: 'DELETE' }), id);
};

/** Schickt JSON aus der Seite heraus: Von außen lehnt der CSRF-Schutz ab. */
const senden = (s, weg, daten) =>
	s.evaluate(
		async ([w, d]) => {
			const a = await fetch(w, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
			if (!a.ok) throw new Error(`${w}: ${a.status} ${await a.text()}`);
			return a.json();
		},
		[weg, daten]
	);

/** Eine Aufnahme, die seit einer Stunde läuft: Jede Handlung liegt so lange zurück, wie da steht (Minuten:Sekunden). */
async function aufnahme(s, ...danach) {
	const { rezept } = await senden(s, '/rezepte/aufnehmen', { id: crypto.randomUUID() });
	const zutat = (name, menge, einheit) => ({ art: 'zutat_dazu', name, menge, einheit });
	const gewogen = (name, g) => ({ art: 'wiegen', name, g });
	const verb = (v) => ({ art: 'verb', verb: v });
	const fertig = { art: 'schritt_fertig' };
	const lasagne = await rezept_finden(s, 'Lasagne');
	for (const [her, handlung] of [
		['62:30', zutat('Zwiebeln', 1, null)],
		['62:20', zutat('Knoblauch', 2, 'Zehe')],
		['62:02', verb('Schneiden')],
		['60:00', 'foto'],
		['58:00', fertig],
		['57:30', gewogen('Hackfleisch', 503)],
		['57:00', zutat('Olivenöl', 2, 'EL')],
		['56:45', verb('Anbraten')],
		['48:30', fertig],
		['48:00', gewogen('Tomaten', 788)],
		['47:28', verb('Köcheln')],
		['7:00', gewogen('Käse', 152)],
		['6:22', verb('Reiben')],
		...danach
	]) {
		const [min, sek] = her.split(':').map(Number);
		const her_ms = (min * 60 + sek) * 1000;
		if (handlung !== 'foto') {
			await senden(s, `/rezepte/${rezept}/aufnehmen/stand`, { id: crypto.randomUUID(), her_ms, ...handlung });
			continue;
		}
		// Das Foto vom ersten Schritt der Lasagne.
		await s.evaluate(
			async ([von, nach]) => {
				const { dokument } = await (await fetch(`${von}/dokument`)).json();
				const bild = dokument.schritte[0].bildId;
				if (!bild) return;
				const foto = await (await fetch(`${von}/schrittbild/${bild}`)).blob();
				await fetch(nach, { method: 'POST', headers: { 'content-type': foto.type }, body: foto });
			},
			[lasagne, `/rezepte/${rezept}/aufnehmen/foto?id=${crypto.randomUUID()}&her_ms=${her_ms}`]
		);
	}
	await oeffnen(s, `/rezepte/${rezept}/aufnehmen`);
	return wieder_weg(s, rezept);
}
function aufnehmen(s) {
	return aufnahme(s);
}
function durchsehen(s) {
	return aufnahme(s, ['0:00', { art: 'beenden' }]);
}

/** Der nachgebaute Anbieter antwortet immer mit demselben Rezept, kochbuchseite.mjs zeichnet die Seite dazu. */
async function abfotografieren(s) {
	await knopf(s, 'Neues Rezept').click();
	await s.getByRole('textbox', { name: 'Name des Rezepts' }).waitFor();
	const id = s.url().split('/').at(-2);
	await warte(600);
	await knopf(s, 'Foto').click();
	const lesen = s.getByRole('menuitem', { name: 'Rezept abfotografieren' });
	if (!(await lesen.waitFor({ timeout: 3000 }).then(() => true, () => false))) {
		throw new Error('KI_ANBIETER ist nicht eingerichtet, siehe website/LIESMICH.md');
	}
	await lesen.click();
	const seite = await kochbuchseite(browser);
	await s.locator('input[data-seiten]').setInputFiles({ name: 'seite.jpg', mimeType: 'image/jpeg', buffer: seite });
	await s.getByRole('dialog', { name: 'Rezept abfotografieren' }).getByRole('img').waitFor();
	return wieder_weg(s, id);
}
async function gelesen(s) {
	const danach = await abfotografieren(s);
	await knopf(s, 'Lesen').click();
	await schritt(s, 6).waitFor({ timeout: 15000 });
	// Der Hinweis unten verdeckt sonst die Leiste.
	await warte(7000);
	return danach;
}

const geschrieben = [];
const uebersprungen = [];
for (const foto of FOTOS) {
	for (const dunkel of [false, true]) {
		const datei = join(ziel, `${foto.name}-${dunkel ? 'dunkel' : 'hell'}.png`);
		const k = await browser.newContext({
			...kontext_optionen(dunkel, foto.breit),
			...(foto.ohne_anmeldung ? {} : { storageState: await anmelden() })
		});
		await schrift_laden(k);
		const s = await k.newPage();
		s.on('pageerror', (f) => console.warn(`[${foto.name}] Fehler in der Seite: ${f.message}`));
		let danach;
		try {
			const weg = foto.rezept ? (await rezept_finden(s, foto.rezept)) + foto.weg : foto.weg;
			await oeffnen(s, weg);
			const da = new URL(s.url()).pathname;
			if (!da.startsWith(weg)) {
				uebersprungen.push(`${foto.name}: ${weg} leitet nach ${da} weiter`);
				break;
			}
			if (foto.tun) {
				danach = await foto.tun(s);
				await warte(800);
			}
			const foto_png = await s.screenshot();
			writeFileSync(datei, mit_rahmen && !foto.breit ? await rahmen(browser, foto_png, { dunkel }) : foto_png);
			geschrieben.push(datei);
		} catch (f) {
			uebersprungen.push(`${foto.name}: ${f.message.split('\n')[0]}`);
			break;
		} finally {
			await danach?.().catch((f) => console.warn(`[${foto.name}] nicht aufgeräumt: ${f.message.split('\n')[0]}`));
			await k.close();
		}
	}
}
await browser.close();

for (const d of geschrieben) console.log(`foto  ${d}`);
for (const u of uebersprungen) console.warn(`übersprungen  ${u}`);
console.log('Danach: node website/bauen.mjs');
