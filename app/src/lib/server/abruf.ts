/**
 * Abrufen vom Server aus, geprüft (2026-12-06 aus lib/server/rezept_import.ts
 * herausgezogen, damit Rezeptimport und Open Food Facts denselben Weg
 * nehmen – styr-intern #66).
 *
 * Abgerufen wird aus dem Container von Styr. Damit das kein Weg ins
 * Heimnetz oder ins Tailnet wird, gehen nur öffentliche Adressen: Jeder
 * Name wird vorher aufgelöst, und private, Loopback-, Link-Local- und
 * Tailscale-Bereiche (100.64/10) sind gesperrt – auch nach einer
 * Weiterleitung.
 *
 * Verbunden wird mit genau der Adresse, die geprüft ist (2026-12-27). `fetch`
 * löste den Namen ein zweites Mal auf, und ein Nameserver, der es darauf
 * anlegt, antwortet dann anders. Deshalb `node:http` mit eigenem `lookup`.
 */
import { lookup } from 'node:dns/promises';
import { once } from 'node:events';
import { request as http, type IncomingMessage } from 'node:http';
import { request as https } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { pipeline, type Readable } from 'node:stream';
import { constants, createBrotliDecompress, createGunzip, createInflate, createInflateRaw } from 'node:zlib';

/** Mit einem Satz für die Oberfläche; `status` bei einer Antwort, die nicht 2xx war. */
export class AbrufFehler extends Error {
	constructor(
		nachricht: string,
		readonly status?: number
	) {
		super(nachricht);
	}
}

type Adresse = { address: string; family: number };
type Nachschlagen = (host: string, o: { all: true }) => Promise<Adresse[]>;

export type AbrufOptionen = {
	/** Wie lange höchstens, über alle Weiterleitungen und das Auflösen der Namen. */
	zeit_ms: number;
	/** User-Agent. Allgemein halten: keine Angaben über Haushalt oder Personen. */
	kennung: string;
	/** Nur für Tests: wer Namen auflöst und was als eigenes Netz gilt. */
	nachschlagen?: Nachschlagen;
	gesperrt?: (ip: string) => boolean;
};

/** Private, Loopback-, Link-Local-, Tailscale- (100.64/10) und Multicast-Bereiche. */
const EIGENES_NETZ = new BlockList();
for (const [netz, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['127.0.0.0', 8], ['100.64.0.0', 10], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]] as const) EIGENES_NETZ.addSubnet(netz, bits, 'ipv4');
for (const [netz, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) EIGENES_NETZ.addSubnet(netz, bits, 'ipv6');

/** Steht diese Adresse im eigenen Netz? Eine IPv4 in IPv6-Schreibweise (`::ffff:192.168.1.5`, `::ffff:c0a8:105`) zählt wie sie selbst. */
export const privat = (ip: string): boolean => EIGENES_NETZ.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');

/** Gibt die Adressen zurück, die geprüft sind. Nur mit ihnen darf sich jemand verbinden. */
export async function oeffentlich_pruefen(url: URL, nachschlagen: Nachschlagen = lookup, gesperrt = privat): Promise<Adresse[]> {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new AbrufFehler('Nur Webadressen.');
	const host = url.hostname.replace(/^\[|\]$/g, '');
	if (/\.(ts\.net|local|lan|internal|home\.arpa)$/i.test(host) || !host.includes('.'))
		throw new AbrufFehler('Diese Adresse ist nicht öffentlich.');
	const adressen = isIP(host) ? [{ address: host, family: isIP(host) }] : await nachschlagen(host, { all: true });
	if (adressen.length === 0 || adressen.some((a) => gesperrt(a.address)))
		throw new AbrufFehler('Diese Adresse ist nicht öffentlich.');
	return adressen;
}

/** Das Auflösen eines Namens lässt sich nicht abbrechen. Hängt der Nameserver, wartet hier trotzdem niemand länger als auf die Seite selbst. */
function mit_frist<T>(arbeit: Promise<T>, signal: AbortSignal): Promise<T> {
	return new Promise((gut, schlecht) => {
		const vorbei = () => schlecht(signal.reason);
		if (signal.aborted) return vorbei();
		signal.addEventListener('abort', vorbei, { once: true });
		arbeit.then(gut, schlecht).finally(() => signal.removeEventListener('abort', vorbei));
	});
}

function anfragen(url: URL, adressen: Adresse[], headers: Record<string, string>, signal: AbortSignal): Promise<IncomingMessage> {
	return new Promise((gut, schlecht) => {
		(url.protocol === 'https:' ? https : http)(url, {
			headers,
			signal,
			// Keine Leitung von vorhin: Jede wird neu aufgebaut, zu einer eben geprüften Adresse.
			agent: false,
			lookup: (_, o, fertig) => (o.all ? fertig(null, adressen) : fertig(null, adressen[0].address, adressen[0].family))
		})
			.once('response', gut)
			.once('error', schlecht)
			.end();
	});
}

/** Manche Seiten sind schlampig gepackt: Es fehlt der Schluss, der Rest ist gut. Browser lesen das, `fetch` auch. */
const OHNE_SCHLUSS = { finishFlush: constants.Z_SYNC_FLUSH };

/** „deflate“ kommt mal mit, mal ohne Kopf. Das erste Byte sagt, wie. */
async function deflate_mit_kopf(antwort: IncomingMessage): Promise<boolean> {
	await once(antwort, 'readable');
	const erstes: Buffer | null = antwort.read(1);
	if (!erstes) return true;
	antwort.unshift(erstes);
	return (erstes[0] & 0x0f) === 8;
}

async function entpackt(antwort: IncomingMessage): Promise<Readable> {
	const art = (antwort.headers['content-encoding'] ?? '').trim().toLowerCase();
	const entpacker =
		art === 'gzip' || art === 'x-gzip'
			? createGunzip(OHNE_SCHLUSS)
			: art === 'br'
				? createBrotliDecompress({ finishFlush: constants.BROTLI_OPERATION_FLUSH })
				: art === 'deflate'
					? (await deflate_mit_kopf(antwort)) ? createInflate(OHNE_SCHLUSS) : createInflateRaw(OHNE_SCHLUSS)
					: null;
	// Reißt die Leitung, endet auch der Entpacker mit einem Fehler. Den bekommt, wer daraus liest.
	return entpacker ? pipeline(antwort, entpacker, () => {}) : antwort;
}

/** Holt eine Adresse mit Prüfung bei jeder Weiterleitung, liest höchstens `grenze` Bytes. */
export async function holen(
	start: URL,
	grenze: number,
	akzeptiert: string,
	{ zeit_ms, kennung, nachschlagen, gesperrt }: AbrufOptionen
) {
	let url = start;
	const signal = AbortSignal.timeout(zeit_ms);
	const kopf = { 'user-agent': kennung, accept: akzeptiert, 'accept-language': 'de,en;q=0.5', 'accept-encoding': 'gzip, deflate, br' };
	for (let sprung = 0; sprung < 5; sprung++) {
		const adressen = await mit_frist(oeffentlich_pruefen(url, nachschlagen, gesperrt), signal);
		const antwort = await anfragen(url, adressen, kopf, signal);
		const status = antwort.statusCode ?? 0;
		if (status >= 300 && status < 400) {
			antwort.destroy();
			const ziel = antwort.headers.location;
			if (!ziel) break;
			url = new URL(ziel, url);
			continue;
		}
		if (status < 200 || status >= 300) {
			antwort.destroy();
			throw new AbrufFehler(`Die Seite antwortet mit ${status}.`, status);
		}
		if (Number(antwort.headers['content-length'] ?? 0) > grenze) {
			antwort.destroy();
			throw new AbrufFehler('Die Seite ist zu groß.');
		}

		const teile: Buffer[] = [];
		let gelesen = 0;
		for await (const teil of await entpackt(antwort)) {
			gelesen += teil.length;
			// Der Fehler beendet auch den Strom.
			if (gelesen > grenze) throw new AbrufFehler('Die Seite ist zu groß.');
			teile.push(teil);
		}
		return { daten: new Uint8Array(Buffer.concat(teile)), typ: antwort.headers['content-type'] ?? '', url };
	}
	throw new AbrufFehler('Zu viele Weiterleitungen.');
}
