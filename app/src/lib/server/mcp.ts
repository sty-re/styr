/**
 * MCP-Server (Model Context Protocol) über die Befehle in befehle/.
 *
 * Streamable HTTP, zustandslos: Jede Anfrage ist ein POST mit einer
 * JSON-RPC-Nachricht und bekommt genau eine JSON-Antwort. Kein SDK, denn
 * gebraucht werden nur vier Methoden, und die offiziellen Pakete brächten
 * zod und OpenTelemetry mit.
 *
 * Zwei Fassungen zugleich, wie es die Spezifikation für „dual-era“ vorsieht:
 * - 2026-07-28: Version und Fähigkeiten in `_meta` jeder Anfrage, dazu
 *   gespiegelte Kopfzeilen, die zum Körper passen müssen.
 * - 2025-11-25 und 2025-06-18: Handschlag mit `initialize`. Eine Sitzung
 *   vergibt Styr nicht, das ist dort erlaubt.
 *
 * https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
 */
import { ausfuehren, befehle_fuer, gruppe_von, GRUPPEN, verzeichnis, type Befehl, type Ergebnis, type Zugriff } from './befehle';
import { Bild } from './befehle/befehl';
import { Fachfehler } from './fehler';
import { STYR_VERSION } from './haushalt';

const MODERN = '2026-07-28';
const HANDSCHLAG = ['2025-11-25', '2025-06-18'];
export const MCP_FASSUNGEN = [MODERN, ...HANDSCHLAG];

const M = 'io.modelcontextprotocol/';
const SERVER = { name: 'styr', title: 'Styr', version: STYR_VERSION };
const ANLEITUNG =
	'Styr führt Einkaufsliste, Vorrat, Essensplan und Rezepte eines Haushalts. Namen reichen statt IDs, solange sie eindeutig sind. ' +
	'Mengen gehören in den Text („500 g Mehl“), Tage heißen JJJJ-MM-TT. Styr rechnet keine Einheiten um und bucht beim Kochen nichts von selbst ab. ' +
	'Ein Rezept legt ein einziger Aufruf von rezepte_anlegen an, mit je einem Satz pro Schritt; danach ändern kleine Werkzeuge einzelne Schritte und Zutaten nach Nummer und Name. ' +
	'Antworten von löschenden Werkzeugen enthalten unter „geloescht“, was das passende Werkzeug zum Wiederherstellen braucht.';

type Nachricht = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
type Objekt = Record<string, unknown>;
export type McpAntwort = { status: number; koerper: unknown };

const ist_objekt = (x: unknown): x is Objekt => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Werkzeugnamen mit `_` statt `.`: Etliche Clients und Modelle lassen keinen Punkt zu. */
export const werkzeugname = (b: Pick<Befehl, 'name'>) => b.name.replaceAll('.', '_');

/** `?bereiche=liste,rezepte` engt die Werkzeuge ein. Unbekanntes ist ein Fehler, kein leeres Verzeichnis. */
export function bereiche_lesen(url: URL): Set<string> | null {
	const roh = url.searchParams.get('bereiche');
	if (roh === null) return null;
	const gewuenscht = roh.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
	const fremd = gewuenscht.filter((g) => !GRUPPEN.includes(g));
	if (gewuenscht.length === 0 || fremd.length > 0) {
		throw new Fachfehler(`„bereiche“ kennt nur: ${GRUPPEN.join(', ')}.`);
	}
	return new Set(gewuenscht);
}

const werkzeug = (b: Befehl) => ({
	name: werkzeugname(b),
	description: b.beschreibung,
	inputSchema: b.eingabe,
	annotations: {
		readOnlyHint: b.art === 'lesend',
		destructiveHint: b.art === 'zerstoerend',
		idempotentHint: b.idempotent,
		openWorldHint: b.aussenwelt
	}
});

/** Bilder werden Bildinhalt, der Rest steht als JSON davor. */
function inhalt(ergebnis: Ergebnis) {
	const bilder: Bild[] = [];
	const rest = Object.fromEntries(
		Object.entries(ergebnis).filter(([, w]) => {
			if (w instanceof Bild) bilder.push(w);
			return !(w instanceof Bild);
		})
	);
	return [
		...(bilder.length === 0 || Object.keys(rest).length > 0 ? [{ type: 'text', text: JSON.stringify(rest) }] : []),
		...bilder.map((b) => ({ type: 'image', data: Buffer.from(b.daten).toString('base64'), mimeType: b.typ }))
	];
}

/** Kopfzeile mit dem Base64-Umschlag der Spezifikation (`=?base64?…?=`). */
function kopf_lesen(roh: string | null): string | null {
	const m = roh?.match(/^=\?base64\?([A-Za-z0-9+/=]*)\?=$/);
	return m ? Buffer.from(m[1], 'base64').toString('utf8') : roh;
}

/** Was gerade läuft, je Schlüssel und Id der Anfrage. */
const laufend = new Map<string, Set<AbortController>>();
const lauf_name = (z: Zugriff, id: unknown) => JSON.stringify([z.schluesselId, id]);
/** Bricht ab, wenn der Client auflegt oder `notifications/cancelled` schickt. */
function laufen_lassen(z: Zugriff, id: string | number) {
	const [name, abbruch] = [lauf_name(z, id), new AbortController()];
	laufend.set(name, (laufend.get(name) ?? new Set()).add(abbruch));
	const fertig = () => {
		const alle = laufend.get(name);
		alle?.delete(abbruch);
		if (alle?.size === 0) laufend.delete(name);
	};
	return { signal: z.signal ? AbortSignal.any([z.signal, abbruch.signal]) : abbruch.signal, fertig };
}
function abbrechen(z: Zugriff, id: unknown) {
	// Zwei Clients mit demselben Schlüssel zählen beide ab 1: Dann weiß niemand, welcher gemeint ist.
	const alle = laufend.get(lauf_name(z, id));
	if (alle?.size === 1) for (const a of alle) a.abort();
}

/** Beantwortet eine Nachricht. `koerper: undefined` heißt: ohne Körper. */
export async function mcp_beantworten(roh: string, kopf: Headers, z: Zugriff, bereiche: Set<string> | null): Promise<McpAntwort> {
	let n: Nachricht;
	try {
		n = JSON.parse(roh);
	} catch {
		return fehler(400, undefined, -32700, 'Kein gültiges JSON.');
	}
	if (!ist_objekt(n) || n.jsonrpc !== '2.0' || typeof n.method !== 'string') {
		return fehler(400, undefined, -32600, 'Erwartet wird eine einzelne JSON-RPC-Anfrage.');
	}
	if (n.method === 'notifications/cancelled' && ist_objekt(n.params)) abbrechen(z, n.params.requestId);
	// Mitteilungen (notifications/initialized, …): annehmen, sonst nichts.
	if (n.id === undefined) return { status: 202, koerper: undefined };
	if (typeof n.id !== 'string' && !Number.isInteger(n.id)) return fehler(400, undefined, -32600, 'Ungültige „id“.');
	const id = n.id as string | number;
	const params = ist_objekt(n.params) ? n.params : {};
	const meta = ist_objekt(params._meta) ? params._meta : {};
	const fassung_kopf = kopf.get('mcp-protocol-version');
	const fassung_meta = meta[`${M}protocolVersion`];

	if (n.method === 'initialize' && fassung_meta === undefined) {
		const gewuenscht = String(params.protocolVersion ?? '');
		return ok(id, {
			protocolVersion: HANDSCHLAG.includes(gewuenscht) ? gewuenscht : HANDSCHLAG[0],
			capabilities: { tools: {} },
			serverInfo: SERVER,
			instructions: ANLEITUNG
		});
	}

	const modern = fassung_meta !== undefined || !HANDSCHLAG.includes(fassung_kopf ?? '');
	if (modern) {
		const gewuenscht = fassung_meta ?? fassung_kopf;
		if (gewuenscht === null) return fehler(400, id, -32020, 'Die Kopfzeile MCP-Protocol-Version fehlt.');
		if (fassung_meta !== undefined && fassung_meta !== fassung_kopf) {
			return fehler(400, id, -32020, 'MCP-Protocol-Version passt nicht zu _meta.');
		}
		if (gewuenscht !== MODERN) {
			return fehler(400, id, -32022, 'Diese Protokollfassung kennt Styr nicht.', { supported: MCP_FASSUNGEN, requested: gewuenscht });
		}
		if (fassung_meta === undefined || !ist_objekt(meta[`${M}clientCapabilities`])) {
			return fehler(400, id, -32602, `_meta braucht ${M}protocolVersion und ${M}clientCapabilities.`);
		}
		if (kopf.get('mcp-method') !== n.method) return fehler(400, id, -32020, 'Mcp-Method passt nicht zur Anfrage.');
		if (n.method === 'tools/call' && kopf_lesen(kopf.get('mcp-name')) !== params.name) {
			return fehler(400, id, -32020, 'Mcp-Name passt nicht zur Anfrage.');
		}
	}
	// Die neue Fassung verlangt an jedem Ergebnis seine Art und nennt den Server.
	const fertig = (ergebnis: Objekt, zwischenspeichern = false) =>
		ok(
			id,
			modern
				? {
						resultType: 'complete',
						...ergebnis,
						// `private`: Das Verzeichnis hängt am Schlüssel.
						...(zwischenspeichern ? { ttlMs: 300_000, cacheScope: 'private' } : {}),
						_meta: { [`${M}serverInfo`]: SERVER }
					}
				: ergebnis
		);

	const gewaehlt = (b: Befehl) => !bereiche || bereiche.has(gruppe_von(b));
	const erlaubt = befehle_fuer(z).filter(gewaehlt);
	if (modern && n.method === 'server/discover') {
		return fertig({ supportedVersions: MCP_FASSUNGEN, capabilities: { tools: {} }, instructions: ANLEITUNG }, true);
	}
	if (!modern && n.method === 'ping') return fertig({});
	if (n.method === 'tools/list') return fertig({ tools: (await verzeichnis(z)).filter(gewaehlt).map(werkzeug) }, true);
	if (n.method === 'tools/call') {
		// Ein fehlendes Feld heißt „ohne Angaben“, ein falsches ist ein Fehler und führt nichts aus.
		if (params.arguments !== undefined && !ist_objekt(params.arguments)) {
			return fehler(200, id, -32602, '„arguments“ muss ein Objekt sein.');
		}
		const b = erlaubt.find((x) => werkzeugname(x) === params.name);
		if (!b) return fehler(200, id, -32602, `Das Werkzeug „${String(params.name)}“ gibt es nicht.`);
		const { signal, fertig: vorbei } = laufen_lassen(z, id);
		try {
			return fertig({ content: inhalt(await ausfuehren(b.name, params.arguments ?? {}, { ...z, signal })) });
		} catch (f) {
			if (!(f instanceof Fachfehler)) throw f;
			// Fachliche Fehler gehören ins Ergebnis: Damit kann das Modell es noch einmal richtig versuchen.
			return fertig({ content: [{ type: 'text', text: f.message }], isError: true });
		} finally {
			vorbei();
		}
	}
	return fehler(modern ? 404 : 200, id, -32601, `Die Methode „${n.method}“ gibt es nicht.`);
}

const ok = (id: string | number, result: Objekt): McpAntwort => ({ status: 200, koerper: { jsonrpc: '2.0', id, result } });
const fehler = (status: number, id: string | number | undefined, code: number, message: string, data?: unknown): McpAntwort => ({
	status,
	koerper: { jsonrpc: '2.0', ...(id === undefined ? {} : { id }), error: { code, message, ...(data === undefined ? {} : { data }) } }
});
