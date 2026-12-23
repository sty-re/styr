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
 */
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/** Mit einem Satz für die Oberfläche; `status` bei einer Antwort, die nicht 2xx war. */
export class AbrufFehler extends Error {
	constructor(
		nachricht: string,
		readonly status?: number
	) {
		super(nachricht);
	}
}

export type AbrufOptionen = {
	/** Wie lange höchstens, über alle Weiterleitungen. */
	zeit_ms: number;
	/** User-Agent. Allgemein halten: keine Angaben über Haushalt oder Personen. */
	kennung: string;
};

/** Private, Loopback-, Link-Local-, Tailscale- (100.64/10) und Multicast-Bereiche. */
const EIGENES_NETZ = new BlockList();
for (const [netz, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['127.0.0.0', 8], ['100.64.0.0', 10], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]] as const) EIGENES_NETZ.addSubnet(netz, bits, 'ipv4');
for (const [netz, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) EIGENES_NETZ.addSubnet(netz, bits, 'ipv6');

/** Steht diese Adresse im eigenen Netz? Eine IPv4 in IPv6-Schreibweise (`::ffff:192.168.1.5`, `::ffff:c0a8:105`) zählt wie sie selbst. */
export const privat = (ip: string): boolean => EIGENES_NETZ.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');

export async function oeffentlich_pruefen(url: URL, nachschlagen: typeof lookup = lookup) {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new AbrufFehler('Nur Webadressen.');
	const host = url.hostname.replace(/^\[|\]$/g, '');
	if (/\.(ts\.net|local|lan|internal|home\.arpa)$/i.test(host) || !host.includes('.'))
		throw new AbrufFehler('Diese Adresse ist nicht öffentlich.');
	const adressen = isIP(host) ? [{ address: host }] : await nachschlagen(host, { all: true });
	if (adressen.length === 0 || adressen.some((a) => privat(a.address)))
		throw new AbrufFehler('Diese Adresse ist nicht öffentlich.');
}

/** Holt eine Adresse mit Prüfung bei jeder Weiterleitung, liest höchstens `grenze` Bytes. */
export async function holen(
	start: URL,
	grenze: number,
	akzeptiert: string,
	{ zeit_ms, kennung }: AbrufOptionen
) {
	let url = start;
	const signal = AbortSignal.timeout(zeit_ms);
	for (let sprung = 0; sprung < 5; sprung++) {
		await oeffentlich_pruefen(url);
		const antwort = await fetch(url, {
			redirect: 'manual',
			headers: { 'user-agent': kennung, accept: akzeptiert, 'accept-language': 'de,en;q=0.5' },
			signal
		});
		if (antwort.status >= 300 && antwort.status < 400) {
			const ziel = antwort.headers.get('location');
			if (!ziel) break;
			url = new URL(ziel, url);
			continue;
		}
		if (!antwort.ok) throw new AbrufFehler(`Die Seite antwortet mit ${antwort.status}.`, antwort.status);
		const laenge = Number(antwort.headers.get('content-length') ?? 0);
		if (laenge > grenze) throw new AbrufFehler('Die Seite ist zu groß.');

		const leser = antwort.body?.getReader();
		const teile: Uint8Array[] = [];
		let gelesen = 0;
		while (leser) {
			const { done, value } = await leser.read();
			if (done) break;
			gelesen += value.byteLength;
			if (gelesen > grenze) {
				await leser.cancel();
				throw new AbrufFehler('Die Seite ist zu groß.');
			}
			teile.push(value);
		}
		const daten = new Uint8Array(gelesen);
		let pos = 0;
		for (const t of teile) {
			daten.set(t, pos);
			pos += t.byteLength;
		}
		return { daten, typ: antwort.headers.get('content-type') ?? '', url };
	}
	throw new AbrufFehler('Zu viele Weiterleitungen.');
}
