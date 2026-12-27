/**
 * Abrufen von fremden Servern (lib/server/abruf.ts). Der Server hier steht
 * auf 127.0.0.1. Gesperrt ist diese Adresse sonst immer, deshalb sagt jeder
 * Test selbst, was als eigenes Netz gilt.
 */
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { brotliCompressSync, deflateRawSync, deflateSync, gzipSync } from 'node:zlib';
import { afterEach, expect, it, vi } from 'vitest';
import { AbrufFehler, holen, oeffentlich_pruefen } from '#lib/server/abruf';

// Ein Nameserver, der nie antwortet. Wer einen anderen braucht, bringt ihn mit.
vi.mock('node:dns/promises', () => ({ lookup: () => new Promise(() => {}) }));

let server: Server | undefined;
afterEach(() => {
	server?.closeAllConnections();
	server?.close();
});
async function seite(antworten: RequestListener): Promise<number> {
	server = createServer(antworten);
	await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
	return (server.address() as AddressInfo).port;
}
const HIER = [{ address: '127.0.0.1', family: 4 }];
const frei = { zeit_ms: 2000, kennung: 'Probe/1.0', gesperrt: () => false };
const text = (d: Uint8Array) => new TextDecoder().decode(d);

it('verbindet sich mit der Adresse, die geprüft ist, und fragt nicht noch einmal', async () => {
	const port = await seite((q, r) => r.setHeader('content-type', 'text/html; charset=utf-8').end(`${q.headers.host} ${q.headers['user-agent']}`));
	const nachschlagen = vi.fn(async () => HIER);
	const { daten, typ, url } = await holen(new URL(`http://rezepte.example:${port}/a`), 1000, 'text/html', { ...frei, nachschlagen });
	expect(text(daten)).toBe(`rezepte.example:${port} Probe/1.0`);
	expect([typ, url.pathname]).toEqual(['text/html; charset=utf-8', '/a']);
	expect(nachschlagen).toHaveBeenCalledTimes(1);
});
it('prüft auch die Adresse hinter einer Umleitung, bevor es sich verbindet', async () => {
	const gefragt: string[] = [];
	const port = await seite((q, r) => {
		gefragt.push(`${q.headers.host} ${q.url}`);
		r.writeHead(302, { location: `http://innen.example:${port}/geheim` }).end();
	});
	const nachschlagen = async (host: string) => (host === 'innen.example' ? [{ address: '127.0.0.1', family: 4 }, { address: '10.0.0.5', family: 4 }] : HIER);
	const gesperrt = (ip: string) => ip.startsWith('10.');
	await expect(holen(new URL(`http://rezepte.example:${port}/a`), 1000, 'text/html', { ...frei, nachschlagen, gesperrt })).rejects.toThrow('nicht öffentlich');
	expect(gefragt).toEqual([`rezepte.example:${port} /a`]);
});
it('wartet nicht länger auf den Nameserver als auf die Seite', async () => {
	const beginn = performance.now();
	await expect(holen(new URL('http://rezepte.example/a'), 1000, 'text/html', { zeit_ms: 150, kennung: 'Probe/1.0' })).rejects.toThrow();
	expect(performance.now() - beginn).toBeLessThan(1000);
}, 3000);
it('gibt auf, wenn die Seite mitten in der Antwort hängt', async () => {
	const port = await seite((_, r) => void r.writeHead(200).write('halb'));
	await expect(holen(new URL(`http://rezepte.example:${port}/`), 1000, 'text/html', { ...frei, zeit_ms: 200, nachschlagen: async () => HIER })).rejects.toThrow();
});
it.each([
	['gzip ohne Schluss', 'gzip', (b: Buffer) => gzipSync(b).subarray(0, -8)],
	['gzip mit Anhang', 'gzip', (b: Buffer) => Buffer.concat([gzipSync(b), Buffer.from('\n')])],
	['deflate mit Kopf', 'deflate', (b: Buffer) => deflateSync(b)],
	['deflate ohne Kopf', 'deflate', (b: Buffer) => deflateRawSync(b)],
	['brotli', 'br', (b: Buffer) => brotliCompressSync(b)]
])('liest auch, was schlampig gepackt ist: %s', async (_, art, packen) => {
	const inhalt = 'Käsekuchen '.repeat(500);
	const port = await seite((_, r) => r.setHeader('content-encoding', art).end(packen(Buffer.from(inhalt))));
	const { daten } = await holen(new URL(`http://rezepte.example:${port}/`), 100_000, 'text/html', { ...frei, nachschlagen: async () => HIER });
	expect(text(daten)).toBe(inhalt);
});
it('packt aus und zählt dabei, was herauskommt', async () => {
	const port = await seite((q, r) => r.setHeader('content-encoding', 'gzip').end(gzipSync(q.url === '/gross' ? 'x'.repeat(100_000) : 'Käse')));
	const hol = (weg: string) => holen(new URL(`http://rezepte.example:${port}${weg}`), 1000, 'text/html', { ...frei, nachschlagen: async () => HIER });
	expect(text((await hol('/klein')).daten)).toBe('Käse');
	await expect(hol('/gross')).rejects.toThrow('zu groß');
});
it('sagt, womit die Seite ablehnt', async () => {
	const port = await seite((_, r) => void r.writeHead(404).end('weg'));
	const f = await holen(new URL(`http://rezepte.example:${port}/`), 1000, 'text/html', { ...frei, nachschlagen: async () => HIER }).catch((f) => f);
	expect([f instanceof AbrufFehler, f.status]).toEqual([true, 404]);
});
it.each(['http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'http://[::ffff:192.168.1.5]/', 'http://100.100.1.1/', 'http://169.254.169.254/', 'http://haus.local/', 'http://router/'])(
	'lässt niemanden ins eigene Netz: %s',
	async (adresse) => void (await expect(oeffentlich_pruefen(new URL(adresse))).rejects.toThrow('nicht öffentlich'))
);
