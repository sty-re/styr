/**
 * Was am Telefon beim Aufnehmen geschah und noch nicht am Server ist,
 * Fotos eingeschlossen. Liegt in IndexedDB: Ein geschlossener Tab oder ein
 * leerer Akku kostet nichts. Geschickt wird in der Reihenfolge, in der es
 * geschah, jede Handlung mit ihrer Id und wie lange sie her ist; kommt sie
 * zweimal an, zählt sie einmal (lib/server/aufnahme.ts).
 */
import type { Handlung } from './aufnahme';
import type { Aufnahmeantwort } from './server/aufnahme_weg';
import { pfad } from './pfad';

export type Wartend = {
	nr?: number;
	rezeptId: string;
	id: string;
	/** Zeitpunkt nach der Uhr dieses Geräts. */
	wann: number;
	handlung: Handlung | { art: 'zurueck' };
	foto?: { daten: ArrayBuffer; typ: string };
	/** Schon einmal losgeschickt: Vielleicht kam es an, nur die Antwort nicht. */
	versucht?: boolean;
};

/* --- Im Gerät --------------------------------------------------------- */

const LADEN = 'schlange';
let offen: Promise<IDBDatabase> | null = null;
/** Ohne IndexedDB (privates Fenster) bleibt es im Speicher der Seite. */
let ersatz: Wartend[] = [];
let ersatz_nr = 0;

function datenbank(): Promise<IDBDatabase> {
	offen ??= new Promise<IDBDatabase>((gut, schlecht) => {
		const a = indexedDB.open('styr-aufnahme', 1);
		a.onupgradeneeded = () => a.result.createObjectStore(LADEN, { keyPath: 'nr', autoIncrement: true });
		a.onsuccess = () => gut(a.result);
		a.onerror = () => schlecht(a.error);
	}).catch((f) => {
		offen = null;
		throw f;
	});
	return offen;
}

async function im_laden<T>(art: IDBTransactionMode, tun: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const s = (await datenbank()).transaction(LADEN, art).objectStore(LADEN);
	return new Promise((gut, schlecht) => {
		const a = tun(s);
		a.onsuccess = () => gut(a.result);
		a.onerror = () => schlecht(a.error);
	});
}

/** Alles Wartende, der Reihe nach. */
export async function wartende(rezeptId?: string): Promise<Wartend[]> {
	let alle = ersatz;
	try {
		alle = [...((await im_laden('readonly', (s) => s.getAll())) as Wartend[]), ...ersatz];
	} catch {
		/* nur der Speicher */
	}
	return rezeptId ? alle.filter((w) => w.rezeptId === rezeptId) : alle;
}

export async function merken(w: Wartend): Promise<Wartend> {
	try {
		return { ...w, nr: (await im_laden('readwrite', (s) => s.add(w))) as number };
	} catch {
		const da = { ...w, nr: --ersatz_nr };
		ersatz.push(da);
		return da;
	}
}

export async function vergessen(w: Wartend): Promise<void> {
	ersatz = ersatz.filter((x) => x.nr !== w.nr);
	if (w.nr === undefined || w.nr < 0) return;
	await im_laden('readwrite', (s) => s.delete(w.nr!)).catch(() => {});
}

/* --- Zum Server ------------------------------------------------------- */

/** `netz`: später noch einmal. `nein`: Der Server will es nicht, es noch einmal zu schicken hilft nicht. */
export type Ergebnis = { art: 'gut'; antwort: Aufnahmeantwort } | { art: 'netz' } | { art: 'nein'; satz: string };
const GEDULD_MS = 10_000;
/** Ein Foto über schwaches WLAN braucht länger. */
const GEDULD_FOTO_MS = 60_000;

export async function anfragen(weg: string, init: RequestInit = {}, geduld = GEDULD_MS): Promise<Ergebnis> {
	try {
		const a = await fetch(pfad(weg), { ...init, headers: { accept: 'application/json', ...init.headers }, signal: AbortSignal.timeout(geduld) });
		// Umgeleitet heißt abgemeldet. Bis zur nächsten Anmeldung bleibt es liegen.
		if (a.redirected || a.status === 401 || a.status === 429 || a.status >= 500) return { art: 'netz' };
		const k = (await a.json()) as Aufnahmeantwort & { fehler?: string; message?: string };
		return a.ok ? { art: 'gut', antwort: k } : { art: 'nein', satz: k.fehler ?? k.message ?? 'Das hat nicht geklappt.' };
	} catch {
		return { art: 'netz' };
	}
}

const JSON_KOPF = { 'content-type': 'application/json' };
export const stand_weg = (rezeptId: string) => `/rezepte/${rezeptId}/aufnehmen/stand`;

export function senden(w: Wartend): Promise<Ergebnis> {
	const her_ms = Math.max(0, Date.now() - w.wann);
	if (w.foto && w.handlung.art === 'foto') {
		const q = new URLSearchParams({ id: w.id, her_ms: String(her_ms), ...(w.handlung.schritt ? { schritt: w.handlung.schritt } : {}) });
		return anfragen(`/rezepte/${w.rezeptId}/aufnehmen/foto?${q}`, { method: 'POST', headers: { 'content-type': w.foto.typ }, body: w.foto.daten }, GEDULD_FOTO_MS);
	}
	return anfragen(stand_weg(w.rezeptId), { method: 'POST', headers: JSON_KOPF, body: JSON.stringify({ id: w.id, her_ms, ...w.handlung }) });
}

/** Etwas, das nur mit Netz geht: fertig, übernehmen, verwerfen. */
export const abschliessen = (rezeptId: string, was: Record<string, unknown>): Promise<Ergebnis> =>
	anfragen(stand_weg(rezeptId), { method: 'POST', headers: JSON_KOPF, body: JSON.stringify({ id: crypto.randomUUID(), ...was }) });

/* --- Nachholen ohne offene Seite --------------------------------------- */

/** Aufnahmen, die gerade offen sind: Um die kümmert sich ihre Seite. */
export const offene_aufnahmen = new Set<string>();
let laeuft = false;

/** Beim Start und wenn das Netz wiederkommt: alles, was ein früherer Besuch im Gerät gelassen hat. */
export async function aufnahmen_nachholen(): Promise<void> {
	if (laeuft || typeof indexedDB === 'undefined') return;
	laeuft = true;
	try {
		for (const w of await wartende()) {
			if (offene_aufnahmen.has(w.rezeptId)) continue;
			if ((await senden(w)).art === 'netz') return;
			await vergessen(w);
		}
	} finally {
		laeuft = false;
	}
}
