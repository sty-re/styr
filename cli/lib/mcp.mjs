/**
 * `styr mcp`: MCP über stdio für Clients, die ein Programm starten statt
 * eine Adresse aufzurufen. Reicht jede Nachricht an `/api/mcp` weiter, mit
 * dem gespeicherten Schlüssel. So steht der in keiner Konfiguration eines
 * Assistenten.
 *
 * Eins kommt dazu: Bilder, Aufnahmen und Firmware dürfen eine Adresse file:///… sein,
 * wenn `--dateien <ordner>` den Ordner freigibt (dateien.mjs). base64 von
 * einem Foto kann kein Modell schreiben, und Styr sieht den Rechner nicht.
 */
import { createInterface } from 'node:readline';
import { melden } from './ausgabe.mjs';
import { dateien_einsetzen, ordner_freigeben } from './dateien.mjs';
import { Abbruch, AUFRUF } from './fehler.mjs';
import { aufrufen, BEFEHL_GEDULD_MS, schicken } from './netz.mjs';
import { zugang_lesen } from './zugang.mjs';

const FASSUNG = 'io.modelcontextprotocol/protocolVersion';

/** Kopfzeilen dürfen nur ASCII; alles andere kommt in den Umschlag der Spezifikation. */
const kopfwert = (t) => (/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(t) && !/^=\?base64\?.*\?=$/.test(t) ? t : `=?base64?${Buffer.from(t).toString('base64')}?=`);

export async function mcp(argv) {
	let bereiche = null;
	let ordner = null;
	for (let i = 0; i < argv.length; i++) {
		const [k, v] = argv[i].split(/=(.*)/s);
		const wert = v ?? argv[++i];
		if (!wert || !['--bereiche', '--dateien'].includes(k)) {
			throw new Abbruch('Aufruf: styr mcp [--bereiche liste,rezepte] [--dateien <ordner>]', AUFRUF);
		}
		if (k === '--bereiche') bereiche = wert;
		else ordner = await ordner_freigeben(wert);
	}
	const zugang = zugang_lesen();
	const pfad = `/api/mcp${bereiche === null ? '' : `?bereiche=${encodeURIComponent(bereiche)}`}`;
	/** Was dieser Schlüssel in den gewählten Bereichen darf, erst gefragt, wenn eine Datei im Spiel ist. */
	const werkzeuge = async () => {
		const { befehle } = await aufrufen(zugang, '/api/v1/befehle');
		const nur = bereiche?.split(',').map((b) => b.trim().toLowerCase());
		return nur ? befehle.filter((b) => nur.includes(b.gruppe)) : befehle;
	};
	/** Beim Handschlag (bis 2025-11-25) steht die Fassung nur in der ersten Antwort. */
	let ausgehandelt = null;
	const laufend = new Map();
	const antworten = (n) => process.stdout.write(`${JSON.stringify(n)}\n`);
	const fehler = (id, code, message) => antworten({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), error: { code, message } });

	async function weiterreichen(n) {
		const abbruch = new AbortController();
		if (n.id !== undefined) laufend.set(n.id, abbruch);
		try {
			if (n.method === 'tools/call') await dateien_einsetzen(n.params, ordner, werkzeuge);
			const fassung = n.params?._meta?.[FASSUNG] ?? ausgehandelt;
			const { status, daten } = await schicken(zugang.adresse, pfad, {
				schluessel: zugang.schluessel,
				koerper: n,
				geduld: n.method === 'tools/call' ? BEFEHL_GEDULD_MS : undefined,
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
			if (!(f instanceof Abbruch)) melden(`styr mcp: ${f?.stack ?? f}`);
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
		// `null`, Zahlen und Listen sind gültiges JSON, aber keine Nachricht. Danach geht es normal weiter.
		if (typeof n !== 'object' || n === null || Array.isArray(n) || typeof n.method !== 'string') {
			const id = typeof n?.id === 'string' || Number.isInteger(n?.id) ? n.id : undefined;
			fehler(id, -32600, 'Erwartet wird eine JSON-RPC-Anfrage.');
			continue;
		}
		if (n.method === 'notifications/cancelled') {
			laufend.get(n.params?.requestId)?.abort();
			continue;
		}
		const lauf = weiterreichen(n).finally(() => offen.delete(lauf));
		offen.add(lauf);
		// Erst nach dem Handschlag steht fest, welche Fassung der Rest benutzt.
		if (n.method === 'initialize') await lauf;
	}
	await Promise.all(offen);
}
