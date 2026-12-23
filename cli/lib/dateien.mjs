/**
 * Lokale Dateien für `styr mcp`. Ein Assistent liest fremde Texte und lässt
 * sich davon etwas einreden, deshalb kommt er von selbst an keine Datei. Erst
 * `--dateien <ordner>` gibt einen Ordner frei, und nur für Felder, die eine
 * Datei erwarten, in Werkzeugen, die dieser Schlüssel hat.
 */
import { open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BILD_HOECHSTENS, bild_als_base64, FIRMWARE_HOECHSTENS, firmware_als_base64 } from './bild.mjs';
import { Abbruch, AUFRUF } from './fehler.mjs';

/** Was ein Feld annimmt, am Schema erkannt. */
const ARTEN = {
	'image/*': { hoechstens: BILD_HOECHSTENS, einpacken: bild_als_base64 },
	'application/octet-stream': { hoechstens: FIRMWARE_HOECHSTENS, einpacken: firmware_als_base64 }
};

const liegt_in = (ordner, pfad) => {
	const r = relative(ordner, pfad);
	return r !== '' && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r);
};

/** Der freigegebene Ordner, mit aufgelösten Verweisen. */
export async function ordner_freigeben(roh) {
	const pfad = resolve(roh);
	const s = await stat(pfad).catch(() => null);
	if (!s?.isDirectory()) throw new Abbruch(`--dateien: „${roh}“ ist kein Ordner.`, AUFRUF);
	return { genannt: pfad, echt: await realpath(pfad) };
}

/** Der Pfad aus file:///…, geprüft, bevor irgendetwas die Platte anfasst. */
function pfad_lesen(adresse, ordner) {
	let u;
	try {
		u = new URL(adresse);
		// file://server/freigabe spräche unter Windows einen fremden Rechner an und meldete sich dort an.
		if (u.host !== '') throw new Error();
		const pfad = resolve(fileURLToPath(u));
		if (liegt_in(ordner.genannt, pfad) || liegt_in(ordner.echt, pfad)) return pfad;
	} catch {
		// Unten gemeldet.
	}
	throw new Abbruch(`${adresse} liegt nicht im freigegebenen Ordner.`);
}

/**
 * Ersetzt file:///… in den Angaben eines Werkzeugs durch den Inhalt als
 * base64. `werkzeuge()` liefert die Befehle, die dieser Schlüssel hat.
 */
export async function dateien_einsetzen(params, ordner, werkzeuge) {
	const angaben = params?.arguments;
	if (typeof angaben !== 'object' || angaben === null) return;
	const mit_datei = Object.keys(angaben).filter((k) => typeof angaben[k] === 'string' && /^\s*file:/i.test(angaben[k]));
	if (mit_datei.length === 0) return;
	const werkzeug = (await werkzeuge()).find((b) => b.name.replaceAll('.', '_') === params.name);
	if (!werkzeug) throw new Abbruch(`Das Werkzeug „${params.name}“ gibt es nicht.`);
	for (const feld of mit_datei) {
		const schema = Object.hasOwn(werkzeug.eingabe.properties ?? {}, feld) ? werkzeug.eingabe.properties[feld] : {};
		// Ein Textfeld, in dem zufällig file: steht, ist einfach Text.
		if (schema.contentEncoding !== 'base64') continue;
		const art = ARTEN[schema.contentMediaType];
		if (!art) throw new Abbruch(`„${feld}“ nimmt keine Datei vom eigenen Rechner.`);
		if (!ordner) throw new Abbruch('Dateien vom eigenen Rechner sind gesperrt. Freigeben: styr mcp --dateien <ordner>');
		angaben[feld] = art.einpacken(await lesen(pfad_lesen(angaben[feld].trim(), ordner), ordner, art.hoechstens), 'Die Datei');
	}
}

async function lesen(pfad, ordner, hoechstens) {
	const fehlt = () => {
		throw new Abbruch(`${pfad} lässt sich nicht lesen.`);
	};
	const echt = await realpath(pfad).catch(fehlt);
	// Ein Verweis im Ordner darf nicht hinausführen.
	if (!liegt_in(ordner.echt, echt)) throw new Abbruch(`${pfad} führt aus dem freigegebenen Ordner hinaus.`);
	// Vor dem Öffnen: Eine Pipe oder ein Gerät bliebe dabei hängen.
	const vorher = await stat(echt).catch(fehlt);
	if (!vorher.isFile()) throw new Abbruch(`${pfad} ist keine Datei.`);
	const datei = await open(echt, 'r').catch(fehlt);
	try {
		const s = await datei.stat();
		if (s.dev !== vorher.dev || s.ino !== vorher.ino) throw new Abbruch(`${pfad} hat sich eben geändert.`);
		if (s.size > hoechstens) throw new Abbruch(`${pfad} ist zu groß (höchstens ${hoechstens / 1024 / 1024} MB).`);
		// Nie mehr, als eben gemessen, auch wenn die Datei gerade wächst.
		const bytes = Buffer.alloc(s.size);
		const { bytesRead } = await datei.read(bytes, 0, s.size, 0);
		return bytes.subarray(0, bytesRead);
	} finally {
		await datei.close();
	}
}
