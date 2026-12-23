/**
 * Adresse und Schlüssel, in einer Datei nur für die eigene Person:
 * `~/.config/styr/zugang.json` (Rechte 0600), unter Windows
 * `%APPDATA%\styr\zugang.json` mit Zugriff nur für das eigene Konto. Für Skripte gehen
 * STYR_ADRESSE und STYR_SCHLUESSEL vor. Nie als Argument: Das läse jeder
 * andere Prozess mit.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { Abbruch, ANMELDUNG } from './fehler.mjs';

const ordner = () =>
	process.env.STYR_KONFIG ??
	(process.platform === 'win32'
		? join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'styr')
		: join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'styr'));
export const zugang_datei = () => join(ordner(), 'zugang.json');

/** Der gespeicherte Zugang, oder `null`. */
export function zugang_gespeichert() {
	let roh;
	try {
		roh = readFileSync(zugang_datei(), 'utf8');
	} catch (f) {
		if (f.code === 'ENOENT') return null;
		throw new Abbruch(`${zugang_datei()} lässt sich nicht lesen (${f.code}).`, ANMELDUNG);
	}
	try {
		const z = JSON.parse(roh);
		if (typeof z.adresse === 'string' && typeof z.schluessel === 'string') return z;
	} catch {
		// Unten gemeldet.
	}
	throw new Abbruch(`${zugang_datei()} ist beschädigt. Bitte noch einmal: styr anmelden <adresse>`, ANMELDUNG);
}

export function zugang_lesen() {
	const { STYR_ADRESSE: adresse, STYR_SCHLUESSEL: schluessel } = process.env;
	if (adresse && schluessel) {
		if (!/^https?:\/\//.test(adresse)) throw new Abbruch('STYR_ADRESSE braucht https:// (oder http://) davor.', ANMELDUNG);
		return { adresse: adresse.replace(/\/+$/, ''), schluessel };
	}
	const z = zugang_gespeichert();
	if (!z) throw new Abbruch('Noch nicht angemeldet. Zuerst: styr anmelden <adresse>', ANMELDUNG);
	return z;
}

export function zugang_sichern(z) {
	mkdirSync(ordner(), { recursive: true, mode: 0o700 });
	// Erst leer daneben mit engen Rechten, dann füllen und umbenennen: Der Schlüssel liegt nie offen da, auch nicht kurz.
	const neu = `${zugang_datei()}.${process.pid}`;
	writeFileSync(neu, '', { mode: 0o600, flag: 'wx' });
	try {
		nur_fuer_mich(neu);
		writeFileSync(neu, `${JSON.stringify(z, null, 2)}\n`);
		renameSync(neu, zugang_datei());
	} catch (f) {
		rmSync(neu, { force: true });
		throw f;
	}
}

function nur_fuer_mich(datei) {
	if (process.platform !== 'win32') return chmodSync(datei, 0o600);
	// Windows kennt 0600 nicht. Der Ordner vererbt womöglich Rechte an andere Konten, also Vererbung aus.
	const { domaene, name } = { domaene: process.env.USERDOMAIN, name: userInfo().username };
	const r = spawnSync('icacls', [datei, '/inheritance:r', '/grant:r', `${domaene ? `${domaene}\\` : ''}${name}:F`], { stdio: 'ignore' });
	if (r.status !== 0) throw new Abbruch(`Die Rechte von ${datei} ließen sich nicht einschränken, der Schlüssel ist nicht gespeichert.`, ANMELDUNG);
}

export const zugang_vergessen = () => rmSync(zugang_datei(), { force: true });

/* Welche Empfänger hier jemand bestätigt hat, je Server (empfaenger.mjs). Nichts Geheimes. */
const empfaenger_datei = () => join(ordner(), 'empfaenger.json');
function alle_empfaenger() {
	try {
		const alle = JSON.parse(readFileSync(empfaenger_datei(), 'utf8'));
		return alle && typeof alle === 'object' && !Array.isArray(alle) ? alle : {};
	} catch {
		// Fehlt oder ist kaputt: Dann wird eben noch einmal gefragt.
		return {};
	}
}
export function gemerkte_empfaenger(adresse) {
	const alle = alle_empfaenger();
	return Object.hasOwn(alle, adresse) && Array.isArray(alle[adresse]) ? alle[adresse] : [];
}
export function empfaenger_merken(adresse, kennung) {
	mkdirSync(ordner(), { recursive: true, mode: 0o700 });
	const neu = { ...alle_empfaenger(), [adresse]: [...new Set([...gemerkte_empfaenger(adresse), kennung])] };
	writeFileSync(empfaenger_datei(), `${JSON.stringify(neu, null, 2)}\n`);
}
