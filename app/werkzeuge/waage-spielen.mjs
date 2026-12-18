/**
 * Spielt eine Küchenwaage gegen Styr (2026-12-18, docs/waage.md): zum
 * Ausprobieren ohne Gerät, für die Bildschirmfotos und um die Firmware
 * gegen eine echte Gegenseite zu prüfen.
 *
 *   node werkzeuge/waage-spielen.mjs koppeln ABCDE-FGH23
 *   node werkzeuge/waage-spielen.mjs live                  Kanal lesen, jeden Stand zeigen
 *   node werkzeuge/waage-spielen.mjs gewicht 412 [unruhig]  ein Gewicht melden
 *   node werkzeuge/waage-spielen.mjs fuellen 0 500 [s]      langsam von 0 auf 500 g, wie beim Einfüllen
 *   node werkzeuge/waage-spielen.mjs melden '{"art":"weiter","seite":1}'
 *   node werkzeuge/waage-spielen.mjs knopf                 wie der Knopf: weiter, oder Angebot zum Auftrag
 *   node werkzeuge/waage-spielen.mjs ca                    CA des Tors holen, Fingerabdruck zeigen
 *   node werkzeuge/waage-spielen.mjs firmware [teil]        Auskunft, dann das Abbild in Teilen mit Range
 *   node werkzeuge/waage-spielen.mjs abbild 1.0.2 [datei]   Probeabbild der Platine zum Hochladen
 *
 * Styr unter STYR_ADRESSE (Standard http://127.0.0.1:5176), die Platine
 * unter STYR_PLATINE (Standard testboard). Der Schlüssel liegt nach dem
 * Koppeln in .lokal/waage-schluessel, nie im Repo.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';

const ADRESSE = (process.env.STYR_ADRESSE ?? 'http://127.0.0.1:5176').replace(/\/$/, '');
const PLATINE = process.env.STYR_PLATINE ?? 'testboard';
const DATEI = '.lokal/waage-schluessel';
const [befehl, ...rest] = process.argv.slice(2);

const schluessel = () => {
	try {
		return readFileSync(DATEI, 'utf8').trim();
	} catch {
		console.error(`Noch nicht gekoppelt: erst „koppeln <code>“.`);
		process.exit(1);
	}
};
const id = () => randomBytes(8).toString('hex');

async function melden(meldung) {
	const a = await fetch(`${ADRESSE}/waage/v1/melden`, {
		method: 'POST',
		headers: { authorization: `Bearer ${schluessel()}`, 'content-type': 'application/json' },
		body: JSON.stringify(meldung)
	});
	const text = await a.text();
	if (!a.ok) throw new Error(`${a.status} ${text}`);
	return JSON.parse(text);
}

/** Der Stand, wie die Waage ihn bekäme: erstes Ereignis vom Kanal, dann zu. */
async function stand_holen() {
	const steuerung = new AbortController();
	const a = await fetch(`${ADRESSE}/waage/v1/live`, {
		headers: { authorization: `Bearer ${schluessel()}`, accept: 'text/event-stream' },
		signal: steuerung.signal
	});
	if (!a.ok) throw new Error(`${a.status} ${await a.text()}`);
	const leser = a.body.getReader();
	let puffer = '';
	for (;;) {
		const { value, done } = await leser.read();
		if (done) throw new Error('Kanal zu.');
		puffer += new TextDecoder().decode(value);
		const m = /event: stand\ndata: (.*)\n\n/.exec(puffer);
		if (m) {
			steuerung.abort();
			return JSON.parse(m[1]);
		}
	}
}

const warten = (ms) => new Promise((r) => setTimeout(r, ms));

if (befehl === 'koppeln') {
	const a = await fetch(`${ADRESSE}/waage/v1/koppeln`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ code: rest[0] ?? '', fassung: '1.0.0', geraet: 'a1b2c3d4e5f6', platine: PLATINE })
	});
	const r = await a.json();
	if (!a.ok) {
		console.error(a.status, r.fehler);
		process.exit(1);
	}
	mkdirSync('.lokal', { recursive: true });
	writeFileSync(DATEI, r.schluessel + '\n', { mode: 0o600 });
	console.log(`Gekoppelt als „${r.waage.name}“. Schlüssel in ${DATEI}.`);
	await melden({ art: 'zustand', akku: 82, laedt: false, fassung: '1.0.0', platine: PLATINE, rssi: -58 });
} else if (befehl === 'live') {
	const a = await fetch(`${ADRESSE}/waage/v1/live`, {
		headers: { authorization: `Bearer ${schluessel()}`, accept: 'text/event-stream' }
	});
	if (!a.ok) {
		console.error(a.status, await a.text());
		process.exit(1);
	}
	const leser = a.body.getReader();
	let puffer = '';
	for (;;) {
		const { value, done } = await leser.read();
		if (done) break;
		puffer += new TextDecoder().decode(value);
		let ende;
		while ((ende = puffer.indexOf('\n\n')) >= 0) {
			const block = puffer.slice(0, ende);
			puffer = puffer.slice(ende + 2);
			if (block.startsWith(':')) console.log(new Date().toLocaleTimeString('de-DE'), block);
			else {
				const daten = /^data: (.*)$/m.exec(block)?.[1];
				console.log(new Date().toLocaleTimeString('de-DE'), JSON.stringify(JSON.parse(daten ?? 'null'), null, 2));
			}
		}
	}
} else if (befehl === 'gewicht') {
	console.log(await melden({ art: 'gewicht', g: Number(rest[0] ?? 0), stabil: rest[1] !== 'unruhig', ueberlast: false }));
} else if (befehl === 'fuellen') {
	const von = Number(rest[0] ?? 0);
	const bis = Number(rest[1] ?? 500);
	const schritte = Math.max(1, Math.round(Number(rest[2] ?? 3) * 4));
	for (let i = 1; i <= schritte; i++) {
		await melden({ art: 'gewicht', g: Math.round(von + ((bis - von) * i) / schritte), stabil: false, ueberlast: false });
		await warten(250);
	}
	console.log(await melden({ art: 'gewicht', g: bis, stabil: true, ueberlast: false }));
} else if (befehl === 'melden') {
	const m = JSON.parse(rest[0] ?? '{}');
	console.log(await melden({ id: id(), ...m }));
} else if (befehl === 'knopf') {
	// Wie die Firmware: Mit Auftrag ist der Knopf „Übernehmen“, beim Kochen „weiter“.
	const s = await stand_holen();
	const g = Number(rest[0] ?? 0);
	if (s.vorrat) console.log(await melden({ art: 'angebot', id: id(), g, auftrag: s.vorrat.auftrag }));
	else if (s.kochen) console.log(await melden({ art: 'weiter', id: id(), seite: s.kochen.seite }));
	else console.log(await melden({ art: 'angebot', id: id(), g }));
} else if (befehl === 'ca') {
	// Wie die Waage beim Einrichten: ohne Schlüssel, dann SHA-256 über die DER-Form.
	const a = await fetch(`${ADRESSE}/waage/v1/ca`);
	const text = await a.text();
	if (!a.ok) {
		console.error(a.status, text);
		process.exit(1);
	}
	const b64 = /-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/.exec(text)?.[1].replace(/\s+/g, '') ?? '';
	const hex = createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex').toUpperCase();
	console.log(a.status, a.headers.get('content-type'));
	for (let i = 0; i < 64; i += 16) console.log(hex.slice(i, i + 16).match(/.{4}/g).join(' '));
} else if (befehl === 'firmware') {
	// Wie die Firmware (kern/ota.c): Auskunft, dann in Teilen mit Range; der ETag muss bleiben.
	const kopf = { authorization: `Bearer ${schluessel()}`, 'accept-encoding': 'gzip, br' };
	const a = await fetch(`${ADRESSE}/waage/v1/firmware/${PLATINE}`, { headers: kopf });
	const info = await a.json();
	console.log(a.status, info);
	if (!a.ok) process.exit(1);
	const adresse = `${ADRESSE}/waage/v1/firmware/${PLATINE}/${info.fassung}.bin`;
	const teil = Number(rest[0] ?? 300_000);
	const teile = [];
	let etag = null;
	for (let ab = 0; ab < info.groesse; ab += teil) {
		const t = await fetch(adresse, { headers: { ...kopf, range: ab === 0 ? `bytes=0-${teil - 1}` : `bytes=${ab}-` } });
		const leser = t.body.getReader();
		// Ab der Mitte liest die Waage bis zum Ende; hier nach einem Teil abbrechen wie bei einem Abriss.
		let n = 0;
		const stuecke = [];
		while (n < teil) {
			const { value, done } = await leser.read();
			if (done) break;
			stuecke.push(value);
			n += value.byteLength;
		}
		await leser.cancel();
		const daten = Buffer.concat(stuecke).subarray(0, Math.min(teil, info.groesse - ab));
		console.log(t.status, t.headers.get('content-range'), t.headers.get('content-encoding') ?? 'ohne Kompression');
		if (t.status !== 206 || (etag !== null && t.headers.get('etag') !== etag)) throw new Error('Antwort passt nicht');
		etag = t.headers.get('etag');
		teile.push(daten);
	}
	const alles = Buffer.concat(teile);
	const summe = createHash('sha256').update(alles).digest('hex');
	const ganz = await fetch(adresse, { headers: kopf });
	const zu_weit = await fetch(adresse, { headers: { ...kopf, range: `bytes=${info.groesse}-` } });
	console.log(`ohne Range: ${ganz.status}, ${(await ganz.arrayBuffer()).byteLength} Byte`);
	console.log(`hinter dem Ende: ${zu_weit.status} ${zu_weit.headers.get('content-range')}`);
	console.log(alles.byteLength === info.groesse && summe === info.sha256 && etag === `"${summe}"` ? 'Abbild gut' : 'Abbild FALSCH');
} else if (befehl === 'abbild') {
	// Kopf, Segmentkopf und esp_app_desc_t wie von ESP-IDF, der Rest Zufall.
	const fassung = rest[0] ?? '1.0.1';
	const datei = rest[1] ?? `.lokal/styr-waage-${PLATINE}-${fassung}.bin`;
	const d = randomBytes(1_200_000);
	d[0] = 0xe9;
	d.writeUInt32LE(0xabcd5432, 32);
	d.fill(0, 48, 112);
	d.write(fassung, 48);
	d.write(`styr-waage-${PLATINE}`, 80);
	mkdirSync('.lokal', { recursive: true });
	writeFileSync(datei, d);
	console.log(datei);
} else {
	console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 21).join('\n'));
	process.exit(befehl ? 1 : 0);
}
