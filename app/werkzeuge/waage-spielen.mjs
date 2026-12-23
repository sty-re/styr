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
 *   node werkzeuge/waage-spielen.mjs aufnahme               was beim Aufnehmen auf der Anzeige steht
 *   node werkzeuge/waage-spielen.mjs aufnahme beginnen [rezept-id]
 *   node werkzeuge/waage-spielen.mjs aufnahme verb '{"verb":"Anbraten"}'   jede Meldung aufnahme_…, `aufnahme` kommt dazu
 *   node werkzeuge/waage-spielen.mjs legen 503              etwas auflegen; `knopf` nimmt danach den ersten Namen
 *   node werkzeuge/waage-spielen.mjs aufnehmen [s]          eine ganze Aufnahme von selbst, Pause je Handgriff in s
 *   node werkzeuge/waage-spielen.mjs ca                    CA des Tors holen, Fingerabdruck zeigen
 *   node werkzeuge/waage-spielen.mjs firmware [teil]        Auskunft, dann das Abbild in Teilen mit Range
 *   node werkzeuge/waage-spielen.mjs abbild 1.0.2 [datei]   Probeabbild der Platine zum Hochladen
 *
 * Gewichte zählen nur, solange ein Kanal offen ist: Für Telefon und Waage
 * zusammen läuft `live` in einem zweiten Fenster. `aufnehmen` hält ihn selbst.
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

/* --- Aufnehmen (docs/schnittstelle.md im Repo styr-waage) --------------- */

/** Was liegt, seit dem letzten Tara. Die Waage weiß das selbst, hier steht es in einer Datei. */
const LIEGT = '.lokal/waage-liegt';
const liegt = () => {
	try {
		return JSON.parse(readFileSync(LIEGT, 'utf8'));
	} catch {
		return { g: 0, tara: null };
	}
};
const merken = (x) => writeFileSync(LIEGT, JSON.stringify(x));
const gewicht = (g, stabil = true, tara_nr = liegt().tara?.nr) => melden({ art: 'gewicht', g, stabil, ueberlast: false, tara_nr });

/**
 * Folgt der Tara aus dem Stand: Mit einer neuen Nummer geht die Null um `g`
 * weiter, beim Zurücknehmen um so viel zurück, wenn sie dafür tariert hat.
 */
async function tarieren(a) {
	const l = liegt();
	const { nr, g } = a.tara;
	const hier = l.tara?.id === a.id;
	const taras = hier ? (l.tara.taras ?? []) : [];
	if (hier && nr === l.tara.nr + 1) {
		if (g > 0 && Math.abs(l.g - g) <= 5) {
			l.g -= g;
			taras.push(g);
		} else if (g < 0 && taras.includes(-g)) {
			l.g -= g;
			taras.splice(taras.lastIndexOf(-g), 1);
		}
	}
	l.tara = { id: a.id, nr, taras: taras.slice(-8) };
	merken(l);
	await gewicht(l.g);
	return l.g;
}

const uhr = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const menge = (z) => [z.menge === null ? '' : String(z.menge).replace('.', ','), z.einheit === 'Stück' ? '' : (z.einheit ?? ''), z.name].filter(Boolean).join(' ');

/** Die Seite, wie sie auf der Anzeige stünde: Kopf, Zahl, Fuß. */
function seite(a, g) {
	const letzte = a.zutaten.find((z) => z.id === a.zuletzt);
	const zeile = (links, rechts) => `${links.padEnd(34)}${rechts.padStart(24)}`;
	const fuss = (texte, knopf) => zeile([...(a.zurueck ? ['Rückgängig'] : []), ...texte].join('   ').slice(0, 40), `[ ${knopf} ]`);
	if (a.ansicht === 'durchsehen')
		return a.art === 'neu'
			? [zeile('Durchsehen', `${a.nr} ${a.nr === 1 ? 'Schritt' : 'Schritte'}`), '', `        ${a.titel}`, '', fuss(['Genau lassen'], 'Alles runden')]
			: [zeile(a.titel, `${a.anders} anders`), '', '        Weiter am Telefon', '', fuss([], 'Fertig')];
	const neben = a.nebenbei.slice(-2).map((x) => `        ${x.verb} ${uhr(x.gelaufen_ms)}`);
	const [zweiter, dritter] = a.vorschlaege.slice(1);
	if (g >= 2) return [zeile('Was ist das?', `Schritt ${a.nr + (a.schritt?.laeuft && a.schritt.allein && a.art === 'neu' ? 1 : 0)}`), '', ...(zweiter ? [`        ${[zweiter, dritter].filter(Boolean).join('   ')}`] : []), `        ${g} g`, '', fuss(['Andere'], a.vorschlaege[0] ?? 'Später')];
	if (a.ansicht === 'verb') return [zeile('Und jetzt?', letzte ? menge(letzte) : `Schritt ${a.nr}`), '', ...neben, `  ${a.verben.slice(0, 6).join('   ')}`, '', fuss(['Zutat dazu'], a.verben[0])];
	if (a.ansicht === 'uhr') {
		const { verb, text, dauer_ms, gelaufen_ms, allein } = a.schritt;
		const offen = a.art === 'nachkochen' ? a.zutaten.find((z) => !z.gemessen) : undefined;
		const titel = a.art === 'neu' ? verb : offen ? menge(offen) : `Schritt ${a.nr}`;
		const rechts = dauer_ms ? `von ${uhr(dauer_ms)}` : allein ? 'läuft allein' : 'läuft mit';
		return [zeile(titel, rechts), '', ...(a.art === 'neu' ? neben : [`        ${text}`]), `        ${uhr(gelaufen_ms)}`, '', allein ? fuss(['Zutat dazu', 'Weiter'], 'Fertig') : fuss(['Zutat dazu'], 'Schritt fertig')];
	}
	return [zeile(a.titel || 'Neues Rezept', `Schritt ${a.nr}`), '', ...neben, `        ${g} g`, '', fuss(['Verb', 'Zutat dazu'], 'Beenden')];
}
async function zeigen() {
	const { aufnahme: a } = await stand_holen();
	if (!a) return console.log('Gerade wird nichts aufgenommen.');
	const g = await tarieren(a);
	console.log(`\n${'-'.repeat(58)}\n${seite(a, g).join('\n')}\n${'-'.repeat(58)}`);
	return a;
}
async function aufnahme_melden(art, felder = {}) {
	const { aufnahme: a } = art === 'beginnen' ? {} : await stand_holen();
	if (a) await tarieren(a);
	await melden({ art: `aufnahme_${art}`, id: id(), ...(a ? { aufnahme: a.id } : {}), ...felder });
	return zeigen();
}
/** Auflegen: von null hinauf, dann ruhig. */
async function legen(g) {
	const { aufnahme: a } = await stand_holen();
	const l = liegt();
	if (a && l.tara?.id !== a.id) l.tara = { id: a.id, nr: a.tara.nr };
	const von = l.g;
	merken(l);
	for (let i = 1; i <= 4; i++) {
		await gewicht(Math.round(von + ((g - von) * i) / 5), false);
		await warten(120);
	}
	merken({ ...l, g });
	await gewicht(g);
	return a ? zeigen() : undefined;
}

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
	const a = s.aufnahme;
	if (a && !s.vorrat) {
		// Die Aufnahme geht dem Kochen vor. Der Knopf nimmt, was gefüllt ist.
		const da = liegt().g;
		if (a.ansicht === 'durchsehen') await aufnahme_melden(a.art === 'neu' ? 'fertig' : 'zurueck');
		else if (da >= 2) await aufnahme_melden('wiegen', { g: da, name: a.vorschlaege[0], tara_nr: a.tara.nr });
		else if (a.ansicht === 'verb') await aufnahme_melden('verb', { verb: a.verben[0] });
		else if (a.ansicht === 'uhr') await aufnahme_melden('schritt_fertig');
		// Noch nichts aufgenommen: Zum Durchsehen gäbe es nichts.
		else if (a.nr === 1 && !a.zurueck) await aufnahme_melden('verwerfen', { nur_leer: true });
		else await aufnahme_melden('beenden');
	} else if (s.vorrat) console.log(await melden({ art: 'angebot', id: id(), g, auftrag: s.vorrat.auftrag }));
	else if (s.kochen) console.log(await melden({ art: 'weiter', id: id(), seite: s.kochen.seite }));
	else console.log(await melden({ art: 'angebot', id: id(), g }));
} else if (befehl === 'legen') {
	await legen(Number(rest[0] ?? 0));
} else if (befehl === 'aufnahme') {
	if (!rest[0]) await zeigen();
	else if (rest[0] === 'beginnen') await aufnahme_melden('beginnen', rest[1] ? { rezept: rest[1] } : {});
	else await aufnahme_melden(rest[0], JSON.parse(rest[1] ?? '{}'));
} else if (befehl === 'aufnehmen') {
	// Ein Ragù nach Gefühl: wiegen, benennen, falsch benennen und zurück, köcheln, daneben weiterarbeiten.
	const pause = () => warten(Number(rest[0] ?? 1) * 1000);
	const ab = async (tun) => {
		const a = await tun();
		await pause();
		return a;
	};
	merken({ g: 0, tara: null });
	const kanal = new AbortController();
	void fetch(`${ADRESSE}/waage/v1/live`, { headers: { authorization: `Bearer ${schluessel()}` }, signal: kanal.signal })
		.then(async (r) => {
			for await (const _ of r.body);
		})
		.catch(() => {});
	await ab(() => aufnahme_melden('beginnen'));
	await ab(() => legen(503));
	await ab(() => aufnahme_melden('wiegen', { g: 503, name: 'Hackfleisch' }));
	await ab(() => aufnahme_melden('verb', { verb: 'Anbraten' }));
	await ab(() => aufnahme_melden('zutat', { name: 'Olivenöl', menge: 2, einheit: 'EL' }));
	await ab(() => aufnahme_melden('schritt_fertig'));
	await ab(() => legen(788));
	const falsch = await ab(() => aufnahme_melden('wiegen', { g: 788 }));
	await ab(() => aufnahme_melden('benennen', { zutat: falsch.zuletzt, name: 'Milch' }));
	await ab(() => aufnahme_melden('zurueck'));
	await ab(() => aufnahme_melden('benennen', { zutat: falsch.zuletzt, name: 'Tomaten' }));
	await ab(() => aufnahme_melden('verb', { verb: 'Köcheln' }));
	await ab(() => legen(152));
	await ab(() => aufnahme_melden('wiegen', { g: 152, name: 'Käse' }));
	await ab(() => aufnahme_melden('verb', { verb: 'Reiben' }));
	await ab(() => aufnahme_melden('schritt_fertig'));
	const a = await ab(zeigen);
	await ab(() => aufnahme_melden('schritt_fertig', { schritt: a.nebenbei[0].id }));
	await ab(() => aufnahme_melden('beenden'));
	console.log('Durchsehen am Telefon, oder „knopf“ für „Alles runden“.');
	kanal.abort();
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
	console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 26).join('\n'));
	process.exit(befehl ? 1 : 0);
}
