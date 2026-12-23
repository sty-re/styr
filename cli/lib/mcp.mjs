/**
 * `styr mcp`: MCP über stdio für Clients, die ein Programm starten statt
 * eine Adresse aufzurufen. Reicht jede Nachricht an `/api/mcp` weiter, mit
 * dem gespeicherten Schlüssel. So steht der in keiner Konfiguration eines
 * Assistenten.
 *
 * Eins kommt dazu: Bilder und Firmware dürfen eine Adresse file:///… sein.
 * base64 von einem Foto kann kein Modell schreiben, und Styr sieht den Rechner nicht.
 */
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { bild_als_base64, firmware_als_base64 } from './bild.mjs';
import { Abbruch, AUFRUF } from './fehler.mjs';
import { schicken } from './netz.mjs';
import { zugang_lesen } from './zugang.mjs';

/** Felder, die eine Datei vom eigenen Rechner nehmen. Beide prüfen den Inhalt: Ein Assistent soll keine beliebigen Dateien verschicken können. */
const DATEIFELDER = { bild: bild_als_base64, abbild: firmware_als_base64 };

const FASSUNG = 'io.modelcontextprotocol/protocolVersion';

/** Kopfzeilen dürfen nur ASCII; alles andere kommt in den Umschlag der Spezifikation. */
const kopfwert = (t) => (/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(t) && !/^=\?base64\?.*\?=$/.test(t) ? t : `=?base64?${Buffer.from(t).toString('base64')}?=`);

export async function mcp(argv) {
	let bereiche = '';
	for (let i = 0; i < argv.length; i++) {
		const [k, v] = argv[i].split(/=(.*)/s);
		if (k !== '--bereiche') throw new Abbruch('Aufruf: styr mcp [--bereiche liste,rezepte]', AUFRUF);
		bereiche = `?bereiche=${encodeURIComponent(v ?? argv[++i] ?? '')}`;
	}
	const zugang = zugang_lesen();
	/** Beim Handschlag (bis 2025-11-25) steht die Fassung nur in der ersten Antwort. */
	let ausgehandelt = null;
	const laufend = new Map();
	const antworten = (n) => process.stdout.write(`${JSON.stringify(n)}\n`);
	const fehler = (id, code, message) => antworten({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), error: { code, message } });

	async function weiterreichen(n) {
		const abbruch = new AbortController();
		if (n.id !== undefined) laufend.set(n.id, abbruch);
		try {
			const a = n.params?.arguments;
			for (const [feld, einpacken] of Object.entries(DATEIFELDER)) {
				if (n.method !== 'tools/call' || typeof a?.[feld] !== 'string' || !a[feld].startsWith('file:')) continue;
				const pfad = fileURLToPath(a[feld]);
				const bytes = await readFile(pfad).catch((f) => {
					throw new Abbruch(`${pfad} lässt sich nicht lesen (${f.code}).`);
				});
				a[feld] = einpacken(bytes, pfad);
			}
			const fassung = n.params?._meta?.[FASSUNG] ?? ausgehandelt;
			const { status, daten } = await schicken(zugang.adresse, `/api/mcp${bereiche}`, {
				schluessel: zugang.schluessel,
				koerper: n,
				signal: abbruch.signal,
				kopf: {
					accept: 'application/json, text/event-stream',
					'mcp-method': kopfwert(String(n.method)),
					...(fassung ? { 'mcp-protocol-version': String(fassung) } : {}),
					...(typeof n.params?.name === 'string' ? { 'mcp-name': kopfwert(n.params.name) } : {})
				}
			});
			// Auf Mitteilungen antwortet niemand, auch nicht mit einem Fehler.
			if (n.id === undefined || abbruch.signal.aborted) return;
			if (n.method === 'initialize' && daten?.result?.protocolVersion) ausgehandelt = daten.result.protocolVersion;
			if (daten?.jsonrpc) antworten({ ...daten, id: n.id });
			else fehler(n.id, -32603, daten?.fehler ?? `Styr antwortet mit HTTP ${status}.`);
		} catch (f) {
			if (f?.name === 'AbortError' || n.id === undefined) return;
			if (!(f instanceof Abbruch)) process.stderr.write(`styr mcp: ${f?.stack ?? f}\n`);
			fehler(n.id, -32603, f.message);
		} finally {
			laufend.delete(n.id);
		}
	}

	const offen = new Set();
	for await (const zeile of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
		if (!zeile.trim()) continue;
		let n;
		try {
			n = JSON.parse(zeile);
		} catch {
			fehler(undefined, -32700, 'Kein gültiges JSON.');
			continue;
		}
		if (n?.method === 'notifications/cancelled') {
			laufend.get(n.params?.requestId)?.abort();
			continue;
		}
		const lauf = weiterreichen(n).finally(() => offen.delete(lauf));
		offen.add(lauf);
		// Erst nach dem Handschlag steht fest, welche Fassung der Rest benutzt.
		if (n?.method === 'initialize') await lauf;
	}
	await Promise.all(offen);
}
