/**
 * MCP-Server (lib/server/mcp.ts): Regeln des Protokolls, die ein braver
 * Client nie verletzt. Den Durchlauf mit einem echten Client beschreibt
 * docs/mcp-cli.md › Prüfen.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db';
import { benutzer, einkaufsposten } from '#lib/server/db/schema';
import { schluessel_anlegen, type ApiBereich } from '#lib/server/api_schluessel';
import { bremse_leeren } from '#lib/server/befehle';
import { handle } from '../src/hooks.server';
import { POST } from '../src/routes/api/mcp/+server';
import { leeren } from './hilfe';

const M = 'io.modelcontextprotocol/';
const NEU = '2026-07-28';
let token: string;

beforeEach(async () => {
	bremse_leeren();
	await leeren();
	token = await schluessel('alles');
});

async function schluessel(bereich: ApiBereich) {
	const [b] = await db.insert(benutzer).values({ benutzername: bereich, anzeigename: bereich }).returning();
	return (await schluessel_anlegen(b.id, bereich, bereich)).klartext;
}

async function schicken(nachricht: unknown, kopf: Record<string, string> = {}, { query = '', t = token as string | null } = {}) {
	const request = new Request(`http://styr.test/api/mcp${query}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}), ...kopf },
		body: typeof nachricht === 'string' ? nachricht : JSON.stringify(nachricht)
	});
	const event = {
		request,
		url: new URL(request.url),
		locals: {} as App.Locals,
		cookies: { get: () => undefined, set: () => {}, delete: () => {} },
		getClientAddress: () => '127.0.0.1'
	};
	const r = await handle({ event: event as never, resolve: async (e) => POST(e as never) });
	const text = await r.text();
	return { status: r.status, daten: text ? JSON.parse(text) : null };
}

/** Eine Anfrage nach 2026-07-28 mit allen Pflichtangaben. */
function modern(method: string, params: Record<string, unknown> = {}, kopf: Record<string, string> = {}, optionen = {}) {
	const _meta = { [`${M}protocolVersion`]: NEU, [`${M}clientCapabilities`]: {} };
	return schicken(
		{ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta } },
		{ 'mcp-protocol-version': NEU, 'mcp-method': method, ...(typeof params.name === 'string' ? { 'mcp-name': params.name } : {}), ...kopf },
		optionen
	);
}

describe('Fassung 2026-07-28', () => {
	it('stellt sich vor, nennt Werkzeuge und führt sie aus', async () => {
		const d = (await modern('server/discover')).daten.result;
		expect(d).toMatchObject({ resultType: 'complete', supportedVersions: [NEU, '2025-11-25', '2025-06-18'], cacheScope: 'private' });

		const { tools } = (await modern('tools/list')).daten.result;
		expect(tools.find((w: { name: string }) => w.name === 'liste_entfernen').annotations).toEqual({
			readOnlyHint: false,
			destructiveHint: true,
			idempotentHint: false,
			openWorldHint: false
		});
		const r = (await modern('tools/call', { name: 'liste_eintragen', arguments: { eingabe: 'Milch' } })).daten.result;
		expect(JSON.parse(r.content[0].text).posten.name).toBe('Milch');
	});

	it('lehnt ab, was Kopf und Körper verschieden sagen oder was fehlt', async () => {
		const aufruf = { name: 'liste_zeigen', arguments: {} };
		expect((await modern('tools/call', aufruf, { 'mcp-name': 'liste_aufraeumen' })).daten.error.code).toBe(-32020);
		expect((await modern('tools/call', aufruf, { 'mcp-method': 'tools/list' })).daten.error.code).toBe(-32020);
		expect((await modern('tools/list', {}, { 'mcp-protocol-version': '2025-11-25' })).daten.error.code).toBe(-32020);
		// Verschlüsselt nach Vorschrift geht der Name durch.
		const b64 = `=?base64?${Buffer.from('liste_zeigen').toString('base64')}?=`;
		expect((await modern('tools/call', aufruf, { 'mcp-name': b64 })).status).toBe(200);

		const ohne = await schicken({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
		expect([ohne.status, ohne.daten.error.code]).toEqual([400, -32020]);
		const fremd = await schicken({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'mcp-protocol-version': '2030-01-01' });
		expect(fremd.daten.error).toMatchObject({ code: -32022, data: { requested: '2030-01-01' } });
		const unbekannt = await modern('resources/list');
		expect([unbekannt.status, unbekannt.daten.error.code]).toEqual([404, -32601]);
	});
});

describe('Fassungen mit Handschlag', () => {
	it('beginnt mit initialize und arbeitet ohne Sitzung weiter', async () => {
		const alt = { 'mcp-protocol-version': '2025-06-18' };
		const i = await schicken({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } });
		expect(i.daten.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'styr' } });
		expect(await schicken({ jsonrpc: '2.0', method: 'notifications/initialized' }, alt)).toEqual({ status: 202, daten: null });
		const l = await schicken({ jsonrpc: '2.0', id: 'a', method: 'tools/list' }, alt);
		expect(l.daten.id).toBe('a');
		expect(l.daten.result).not.toHaveProperty('resultType');
	});
});

describe('Zugang', () => {
	it('verlangt einen Schlüssel und die eigene Herkunft', async () => {
		expect((await modern('tools/list', {}, {}, { t: null })).status).toBe(401);
		// Ein fremder Origin erfährt auch ohne oder mit falschem Schlüssel nur, dass er fremd ist.
		for (const t of [token, null, 'styr_falsch']) {
			expect((await modern('tools/list', {}, { origin: 'http://boese.example' }, { t })).status).toBe(403);
		}
		expect((await modern('tools/list', {}, { origin: 'http://styr.test' })).status).toBe(200);
	});

	it('zeigt und erlaubt nur, was Bereich und ?bereiche= hergeben', async () => {
		const namen = async (optionen: object) =>
			(await modern('tools/list', {}, {}, optionen)).daten.result.tools.map((w: { name: string }) => w.name);
		expect(await namen({ t: await schluessel('liste') })).toEqual(['liste_zeigen', 'liste_eintragen', 'schluessel_abmelden']);
		const nur = { query: '?bereiche=liste,rezepte' };
		expect((await namen(nur)).every((n: string) => /^(liste|rezepte)_/.test(n))).toBe(true);
		const fremd = await modern('tools/call', { name: 'vorrat_zeigen', arguments: {} }, {}, nur);
		expect(fremd.daten.error.code).toBe(-32602);
		expect((await modern('tools/list', {}, {}, { query: '?bereiche=tresor' })).status).toBe(400);
	});

	it('führt nichts aus, wenn „arguments“ kein Objekt ist', async () => {
		await modern('tools/call', { name: 'liste_eintragen', arguments: { eingabe: 'Milch' } });
		await modern('tools/call', { name: 'liste_abhaken', arguments: { posten: 'Milch' } });
		for (const falsch of [null, [], 'x', 0]) {
			expect((await modern('tools/call', { name: 'liste_aufraeumen', arguments: falsch })).daten.error.code).toBe(-32602);
		}
		expect(await db.$count(einkaufsposten)).toBe(1);
		// Weglassen darf man es.
		expect((await modern('tools/call', { name: 'liste_aufraeumen' })).daten.result.isError).toBeUndefined();
		expect(await db.$count(einkaufsposten)).toBe(0);
	});

	it('liefert Fachfehler als Ergebnis, damit das Modell es besser machen kann', async () => {
		const r = (await modern('tools/call', { name: 'liste_abhaken', arguments: { posten: 'Einhorn' } })).daten.result;
		expect(r).toMatchObject({ isError: true, content: [{ type: 'text', text: expect.stringMatching(/gibt es nicht/) }] });
	});
});
