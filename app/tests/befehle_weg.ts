/** Befehle über den echten Weg: Hook, Schlüssel, Endpunkt. Dabei wird jede Anzeige für Menschen mitgeprüft. */
import { expect } from 'vitest';
import { db } from '#lib/server/db';
import { benutzer, type Benutzer } from '#lib/server/db/schema';
import { handle } from '../src/hooks.server';
import { GET as verzeichnis } from '../src/routes/api/v1/befehle/+server';
import { POST as ausfuehren } from '../src/routes/api/v1/befehle/[name]/+server';

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

export async function person(name: string): Promise<Benutzer> {
	const [b] = await db.insert(benutzer).values({ oidcSub: `test:${name}`, benutzername: name, anzeigename: name }).returning();
	return b;
}

export async function anfrage(pfad: string, token: string | null, koerper?: unknown) {
	const request = new Request(`http://styr.test${pfad}`, {
		method: koerper === undefined ? 'GET' : 'POST',
		headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
		body: koerper === undefined ? undefined : JSON.stringify(koerper)
	});
	const event = {
		request,
		url: new URL(request.url),
		locals: {} as App.Locals,
		params: { name: decodeURIComponent(new URL(request.url).pathname.split('/').at(-1)!) },
		cookies: { get: () => undefined, set: () => {}, delete: () => {} },
		getClientAddress: () => '127.0.0.1'
	};
	const antwort = await handle({
		event: event as never,
		resolve: async (e) => (koerper === undefined ? verzeichnis(e as never) : ausfuehren(e as never))
	});
	return { status: antwort.status, daten: await antwort.json() };
}
export const befehl = (token: string | null, name: string, eingabe: unknown = {}) => anfrage(`/api/v1/befehle/${name}`, token, eingabe);

type Block = { text?: string; spalten?: string[]; zeilen?: { werte: string[] }[] };
const angezeigt = (bloecke: Block[]) =>
	bloecke.map((b) => b.text ?? [b.spalten!, ...b.zeilen!.map((z) => z.werte)].map((z) => z.join(' | ')).join('\n')).join('\n\n');
const UNLESBAR = /[0-9a-f]{8}-[0-9a-f]{4}-|undefined|\bnull\b|NaN|\[object|\b(?:true|false)\b|(?<!\S)[a-z]+_[a-z_]+(?!\S)|\d{4}-\d\d-\d\d/;
/** Was der letzte Aufruf eines Befehls im Terminal gezeigt hätte. */
export const gezeigt: Record<string, string> = {};

/** Führt aus und erwartet Erfolg. */
export async function geht(token: string, name: string, eingabe: unknown = {}) {
	const r = await anfrage(`/api/v1/befehle/${name}?anzeige=1`, token, eingabe);
	expect(r.status, `${name}: ${JSON.stringify(r.daten)}`).toBe(200);
	const text = angezeigt(r.daten.anzeige);
	// Für Menschen: Sätze und Tabellen, keine IDs, Feldnamen oder Lücken.
	expect(text, name).not.toMatch(UNLESBAR);
	expect(text.trim(), name).not.toBe('');
	gezeigt[name] = text;
	return r.daten.ergebnis;
}
