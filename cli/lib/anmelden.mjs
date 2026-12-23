/** `styr anmelden`, `abmelden` und `status`. */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { setTimeout as warten } from 'node:timers/promises';
import { sauber } from './ausgabe.mjs';
import { Abbruch, AUFRUF, code_von, FEHLT, NETZ } from './fehler.mjs';
import { aufrufen, schicken } from './netz.mjs';
import { zugang_datei, zugang_gespeichert, zugang_lesen, zugang_sichern, zugang_vergessen } from './zugang.mjs';

const sagen = (t) => process.stderr.write(`${t}\n`);
const BEREICHE = ['liste', 'haushalt', 'alles'];

const im_haus = (host) =>
	/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[)/.test(host) ||
	/\.(local|lan|home|internal|home\.arpa)$/.test(host) ||
	!host.includes('.');

/** `styr.example.net` → https, im eigenen Netz sonst http. */
export function adressen(roh) {
	const mit_schema = /^https?:\/\//i.test(roh);
	const kandidaten = mit_schema ? [roh] : [`https://${roh}`, `http://${roh}`];
	const fertig = [];
	for (const k of kandidaten) {
		let u;
		try {
			u = new URL(k);
		} catch {
			throw new Abbruch(`„${roh}“ ist keine Adresse. Beispiel: styr anmelden https://styr.example.net`, AUFRUF);
		}
		if (mit_schema || u.protocol === 'https:' || im_haus(u.hostname)) fertig.push(`${u.origin}${u.pathname.replace(/\/+$/, '')}`);
	}
	return fertig;
}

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
async function im_browser_bestaetigen(kandidaten, { name, bereich, browser }) {
	let adresse, anfrage;
	for (const k of kandidaten) {
		try {
			const r = await schicken(k, '/anmelden/cli', { koerper: { name, bereich }, geduld: 10_000 });
			if (r.status !== 200) throw new Abbruch(r.daten?.fehler ?? `Dieses Styr kennt „styr anmelden“ noch nicht (HTTP ${r.status}).`, code_von(r.status));
			[adresse, anfrage] = [k, r.daten];
			break;
		} catch (f) {
			if (f.code !== NETZ || k === kandidaten.at(-1)) throw f;
		}
	}
	const seite = String(anfrage.seite);
	sagen(`Code: ${sauber(anfrage.code)}\nIn Styr bestätigen: ${sauber(seite)}`);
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
		else if (k.startsWith('-') || ziel) throw new Abbruch(`„${sauber(k)}“ passt hier nicht. Aufruf: styr anmelden <adresse> [--bereich ${BEREICHE.join('|')}] [--name <name>] [--ohne-browser] [--schluessel-stdin]`, AUFRUF);
		else ziel = argv[i];
	}
	if (!BEREICHE.includes(o.bereich)) throw new Abbruch(`--bereich kennt nur ${BEREICHE.join(', ')}.`, AUFRUF);
	const vorher = zugang_oder_null();
	ziel ??= vorher?.adresse;
	if (!ziel) throw new Abbruch('Es fehlt die Adresse. Beispiel: styr anmelden https://styr.example.net', AUFRUF);
	const kandidaten = adressen(ziel);
	const offen = kandidaten.find((k) => k.startsWith('http://') && !im_haus(new URL(k).hostname));
	if (offen) sagen(`Achtung: ${offen} ist nicht verschlüsselt. Der Schlüssel geht offen durchs Netz.`);

	let zugang, wer;
	if (o.stdin) {
		const schluessel = readFileSync(0, 'utf8').trim();
		if (!/^styr_[A-Za-z0-9_-]{32}$/.test(schluessel)) throw new Abbruch('Auf der Standardeingabe steht kein Schlüssel von Styr (styr_…).', AUFRUF);
		for (const adresse of kandidaten) {
			try {
				wer = await aufrufen({ adresse, schluessel }, '/api/v1/befehle');
				zugang = { adresse, schluessel, eigen: false };
				break;
			} catch (f) {
				if (f.code !== NETZ || adresse === kandidaten.at(-1)) throw f;
			}
		}
	} else {
		zugang = await im_browser_bestaetigen(kandidaten, o);
		wer = await aufrufen(zugang, '/api/v1/befehle');
	}
	zugang_sichern(zugang);
	// Der vorige Schlüssel dieses Terminals wird nicht mehr gebraucht. Klappt das nicht, bleibt er unter Kurzbefehle stehen.
	if (vorher?.eigen && vorher.schluessel !== zugang.schluessel) await aufrufen(vorher, '/api/v1/befehle/schluessel.abmelden', {}).catch(() => {});
	sagen(`Angemeldet bei ${zugang.adresse}${wer.person ? ` als ${sauber(wer.person)}` : ''}, Bereich „${wer.bereich}“. Weiter mit: styr hilfe`);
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
	if (!z) return sagen('Es war niemand angemeldet.');
	let satz = 'Abgemeldet.';
	if (z.eigen) {
		try {
			await aufrufen(z, '/api/v1/befehle/schluessel.abmelden', {});
		} catch (f) {
			if (!(f instanceof Abbruch)) throw f;
			satz = `Hier abgemeldet, aber der Schlüssel ließ sich nicht widerrufen: ${sauber(f.message)}\nIn Styr unter Einstellungen › Kurzbefehle nachsehen.`;
		}
	} else satz = 'Abgemeldet. Der Schlüssel selbst gilt weiter, er kam von außen.';
	zugang_vergessen();
	sagen(satz);
}

export async function status(argv) {
	const z = zugang_lesen();
	const v = await aufrufen(z, '/api/v1/befehle');
	const d = { adresse: z.adresse, version: v.version, person: v.person, bereich: v.bereich, befehle: v.befehle.length };
	if (argv.includes('--json')) return void process.stdout.write(`${JSON.stringify(d, null, 2)}\n`);
	const woher = process.env.STYR_SCHLUESSEL && process.env.STYR_ADRESSE ? 'STYR_SCHLUESSEL' : zugang_datei();
	process.stdout.write(`${d.adresse} (Styr ${sauber(d.version)})\n${d.person ? sauber(d.person) : 'Integration ohne Person'}, Bereich „${d.bereich}“, ${d.befehle} Befehle\nSchlüssel aus ${woher}\n`);
}
