/** `styr anmelden`, `abmelden` und `status`. */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { setTimeout as warten } from 'node:timers/promises';
import { als_json, melden, zeile } from './ausgabe.mjs';
import { Abbruch, AUFRUF, code_von, FEHLT, NETZ } from './fehler.mjs';
import { aufrufen, schicken } from './netz.mjs';
import { zugang_datei, zugang_gespeichert, zugang_lesen, zugang_sichern, zugang_vergessen } from './zugang.mjs';

const BEREICHE = ['liste', 'haushalt', 'alles'];

/** Nur der eigene Rechner: Dort hört niemand mit. */
const hier = (host) => host === 'localhost' || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host);

/**
 * `styr.example.net` heißt https, immer. http gibt es nur ausgeschrieben:
 * Fiele die CLI von selbst darauf zurück, genügte es, https zu stören, und
 * der Schlüssel ginge offen durchs Netz.
 */
export function adresse_lesen(roh) {
	let u;
	try {
		u = new URL(/^https?:\/\//i.test(roh) ? roh : `https://${roh}`);
	} catch {
		throw new Abbruch(`„${roh}“ ist keine Adresse. Beispiel: styr anmelden https://styr.example.net`, AUFRUF);
	}
	return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}
export const unverschluesselt = (adresse) => adresse.startsWith('http://') && !hier(new URL(adresse).hostname);

/** Ohne Shell, damit eine Adresse nie als Befehl gelesen wird. */
function im_browser_oeffnen(adresse) {
	if (!/^https?:\/\//.test(adresse)) return;
	const [programm, ...args] =
		process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler'] : process.platform === 'darwin' ? ['open'] : ['xdg-open'];
	const kind = spawn(programm, [...args, adresse], { stdio: 'ignore', detached: true });
	kind.on('error', () => {});
	kind.unref();
}

/** Fragt Styr nach einem Code und wartet, bis jemand im Browser bestätigt. */
async function im_browser_bestaetigen(adresse, { name, bereich, browser }) {
	const erste = await schicken(adresse, '/anmelden/cli', { koerper: { name, bereich }, geduld: 10_000 });
	if (erste.status !== 200) throw new Abbruch(erste.daten?.fehler ?? `Dieses Styr kennt „styr anmelden“ noch nicht (HTTP ${erste.status}).`, code_von(erste.status));
	const anfrage = erste.daten;
	const seite = String(anfrage.seite);
	melden(`Code: ${anfrage.code}\nIn Styr bestätigen: ${seite}`);
	if (browser) im_browser_oeffnen(seite);

	const bis = Date.now() + anfrage.laeuft_ab_in * 1000;
	while (Date.now() < bis) {
		await warten(anfrage.abstand * 1000);
		let r;
		try {
			r = await schicken(adresse, '/anmelden/cli/abholen', { koerper: { geheimnis: anfrage.geheimnis } });
		} catch (f) {
			// Kurz kein Netz: weiter warten, der Code gilt noch.
			if (f.code === NETZ) continue;
			throw f;
		}
		if (r.status === 200) return { adresse, schluessel: r.daten.schluessel, id: r.daten.id, eigen: true };
		if (r.status !== 202) throw new Abbruch(r.daten?.fehler ?? `HTTP ${r.status}`, code_von(r.status));
	}
	throw new Abbruch('Niemand hat bestätigt. Bitte noch einmal.', FEHLT);
}

export async function anmelden(argv) {
	const o = { name: `Terminal auf ${hostname()}`, bereich: 'alles', browser: true };
	let ziel;
	for (let i = 0; i < argv.length; i++) {
		const [k, v] = argv[i].split(/=(.*)/s);
		const wert = () => v ?? argv[++i] ?? '';
		if (k === '--schluessel-stdin') o.stdin = true;
		else if (k === '--ohne-browser') o.browser = false;
		else if (k === '--name') o.name = wert();
		else if (k === '--bereich') o.bereich = wert();
		else if (k.startsWith('-') || ziel) throw new Abbruch(`„${k}“ passt hier nicht. Aufruf: styr anmelden <adresse> [--bereich ${BEREICHE.join('|')}] [--name <name>] [--ohne-browser] [--schluessel-stdin]`, AUFRUF);
		else ziel = argv[i];
	}
	if (!BEREICHE.includes(o.bereich)) throw new Abbruch(`--bereich kennt nur ${BEREICHE.join(', ')}.`, AUFRUF);
	const vorher = zugang_oder_null();
	ziel ??= vorher?.adresse;
	if (!ziel) throw new Abbruch('Es fehlt die Adresse. Beispiel: styr anmelden https://styr.example.net', AUFRUF);
	const adresse = adresse_lesen(ziel);
	if (unverschluesselt(adresse)) melden(`Achtung: ${adresse} ist nicht verschlüsselt. Der Schlüssel geht offen durchs Netz.`);

	let zugang, wer;
	if (o.stdin) {
		const schluessel = readFileSync(0, 'utf8').trim();
		if (!/^styr_[A-Za-z0-9_-]{32}$/.test(schluessel)) throw new Abbruch('Auf der Standardeingabe steht kein Schlüssel von Styr (styr_…).', AUFRUF);
		zugang = { adresse, schluessel, eigen: false };
		wer = await aufrufen(zugang, '/api/v1/befehle');
	} else {
		zugang = await im_browser_bestaetigen(adresse, o);
		wer = await aufrufen(zugang, '/api/v1/befehle');
	}
	zugang_sichern(zugang);
	// Der vorige Schlüssel dieses Terminals wird nicht mehr gebraucht. Klappt das nicht, bleibt er unter Kurzbefehle stehen.
	if (vorher?.eigen && vorher.schluessel !== zugang.schluessel) await aufrufen(vorher, '/api/v1/befehle/schluessel.abmelden', {}).catch(() => {});
	melden(`Angemeldet bei ${zugang.adresse}${wer.person ? ` als ${wer.person}` : ''}, Bereich „${wer.bereich}“. Weiter mit: styr hilfe`);
}

/** Eine beschädigte Datei soll das neue Anmelden nicht verhindern. */
function zugang_oder_null() {
	try {
		return zugang_gespeichert();
	} catch {
		return null;
	}
}

export async function abmelden() {
	const z = zugang_gespeichert();
	if (!z) return melden('Es war niemand angemeldet.');
	let satz = 'Abgemeldet.';
	if (z.eigen) {
		try {
			await aufrufen(z, '/api/v1/befehle/schluessel.abmelden', {});
		} catch (f) {
			if (!(f instanceof Abbruch)) throw f;
			satz = `Hier abgemeldet, aber der Schlüssel ließ sich nicht widerrufen: ${f.message}\nIn Styr unter Einstellungen › Kurzbefehle nachsehen.`;
		}
	} else satz = 'Abgemeldet. Der Schlüssel selbst gilt weiter, er kam von außen.';
	zugang_vergessen();
	melden(satz);
}

export async function status(argv) {
	const z = zugang_lesen();
	const v = await aufrufen(z, '/api/v1/befehle');
	const d = { adresse: z.adresse, version: v.version, person: v.person, bereich: v.bereich, befehle: v.befehle.length };
	if (argv.includes('--json')) return zeile(als_json(d));
	const woher = process.env.STYR_SCHLUESSEL && process.env.STYR_ADRESSE ? 'STYR_SCHLUESSEL' : zugang_datei();
	zeile(`${d.adresse} (Styr ${d.version})\n${d.person ? d.person : 'Integration ohne Person'}, Bereich „${d.bereich}“, ${d.befehle} Befehle\nSchlüssel aus ${woher}`);
}
