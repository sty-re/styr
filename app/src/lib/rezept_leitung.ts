/**
 * Leitung und Ablage des Rezepteditors im Browser (2026-12-23): die
 * Anfragen an den Server, und was im Gerät bleibt, solange es nicht oben
 * ist. Der Zustand selbst steht in lib/rezept_editor.svelte.ts.
 *
 * Das Dokument liegt in localStorage, weil das auch beim Schließen der
 * Seite noch geht. Fotos liegen in IndexedDB; passt eins nicht mehr
 * hinein, geht es eben verloren, wenn die Seite vorher zugeht.
 */
import { am_netz, offline } from './netz';
import { pfad } from './pfad';
import { RezeptEditor, type Ablage, type Antwort, type Gemerkt, type Leitung, type Stand } from './rezept_editor.svelte';

const GEDULD_MS = 15_000;
const FOTO_GEDULD_MS = 60_000;
const json = (methode: string, koerper: object): RequestInit => ({
	method: methode,
	headers: { 'content-type': 'application/json' },
	body: JSON.stringify(koerper)
});

export function leitung_fuer(id: string): Leitung {
	const adresse = pfad(`/rezepte/${id}`);
	/** null: keine Verbindung. Ein Server, der gerade neu startet, zählt dazu. */
	const holen = async (weg: string, init: RequestInit = {}, geduld = GEDULD_MS): Promise<Response | null> => {
		if (offline()) return null;
		try {
			const a = await fetch(`${adresse}${weg}`, { signal: AbortSignal.timeout(geduld), ...init });
			return a.status >= 502 && a.status <= 504 ? null : a;
		} catch (f) {
			if (am_netz(f) || (f as Error).name === 'TimeoutError' || (f as Error).name === 'AbortError') return null;
			throw f;
		}
	};
	return {
		async sichern(version, dokument, fertig): Promise<Antwort> {
			const a = await holen('/dokument', json('PUT', { version, dokument, ...(fertig ? { fertig } : {}) }));
			if (!a) return { art: 'netz' };
			if (a.ok || a.status === 409) return { art: a.ok ? 'gesichert' : 'veraltet', stand: (await a.json()) as Stand };
			if (a.status === 404) return { art: 'fehlt' };
			const k = (await a.json().catch(() => null)) as { fehler?: string } | null;
			return { art: 'abgelehnt', fehler: k?.fehler ?? 'Das ließ sich nicht sichern.' };
		},
		async lesen() {
			const a = await holen('/dokument');
			return a?.ok ? ((await a.json()) as Stand) : null;
		},
		async behalten(dokument) {
			return !!(await holen('/fassungen', json('POST', { dokument })))?.ok;
		},
		async hochladen(bild, daten) {
			const a = await holen(
				bild === null ? '/bild' : `/schrittbild?id=${bild}`,
				{ method: 'POST', headers: { 'content-type': daten.type || 'image/jpeg' }, body: daten },
				FOTO_GEDULD_MS
			);
			return !a ? 'netz' : a.ok ? 'gesichert' : 'fehler';
		}
	};
}

/* --- Im Gerät --------------------------------------------------------- */

const VORSATZ = 'styr-rezept-';
type Abgelegt = Gemerkt & { wer: string };

/** Nur, was dieselbe Person geschrieben hat: Am selben Gerät können sich mehrere anmelden. */
export function gemerkt_lesen(id: string, wer: string): Gemerkt | null {
	try {
		const g = JSON.parse(localStorage.getItem(VORSATZ + id) ?? 'null') as Abgelegt | null;
		return g && g.wer === wer && g.dokument && g.basis ? g : null;
	} catch {
		return null;
	}
}

let datenbank: Promise<IDBDatabase> | null = null;
const oeffnen = () =>
	(datenbank ??= new Promise<IDBDatabase>((fertig, fehler) => {
		const a = indexedDB.open('styr-editor', 1);
		a.onupgradeneeded = () => a.result.createObjectStore('fotos');
		a.onsuccess = () => fertig(a.result);
		a.onerror = () => fehler(a.error);
	}).catch((f) => {
		datenbank = null;
		throw f;
	}));
async function fotos_tun<T>(art: IDBTransactionMode, tun: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const s = (await oeffnen()).transaction('fotos', art).objectStore('fotos');
	return new Promise((fertig, fehler) => {
		const a = tun(s);
		a.onsuccess = () => fertig(a.result);
		a.onerror = () => fehler(a.error);
	});
}

export function ablage_fuer(id: string, wer: string): Ablage {
	const schluessel = (bild: string | null) => `${id}/${bild ?? ''}`;
	return {
		schreiben(g) {
			try {
				localStorage.setItem(VORSATZ + id, JSON.stringify({ ...g, wer } satisfies Abgelegt));
			} catch {
				// Voll oder gesperrt: Dann bleibt es bei dem, was die Seite selbst hält.
			}
		},
		loeschen() {
			try {
				localStorage.removeItem(VORSATZ + id);
			} catch {
				// siehe oben
			}
		},
		// Als Bytes: Safari im privaten Fenster legt keine Blobs ab.
		foto_schreiben: async (bild, daten) => {
			const bytes = await daten.arrayBuffer();
			await fotos_tun('readwrite', (s) => s.put({ bytes, typ: daten.type }, schluessel(bild)));
		},
		foto_loeschen: async (bild) => {
			await fotos_tun('readwrite', (s) => s.delete(schluessel(bild)));
		},
		fotos: async () => {
			const bereich = IDBKeyRange.bound(`${id}/`, `${id}/\uffff`);
			const alle = await fotos_tun('readonly', (s) => s.getAllKeys(bereich));
			return Promise.all(
				alle.map(async (k) => {
					const { bytes, typ } = await fotos_tun('readonly', (s) => s.get(k) as IDBRequest<{ bytes: ArrayBuffer; typ: string }>);
					return { id: String(k).slice(id.length + 1) || null, daten: new Blob([bytes], { type: typ }) };
				})
			);
		}
	};
}

/* --- Nachholen ohne offenen Editor ------------------------------------ */

/** Rezepte, die gerade im Editor offen sind: Um die kümmert er sich selbst. */
export const offene = new Set<string>();
let holt_nach = false;

/** Alles, was ein früherer Besuch im Gerät gelassen hat. Beim Start und wenn das Netz wiederkommt. */
export async function nachholen(wer: string, sagen: (text: string) => void): Promise<void> {
	if (holt_nach || offline()) return;
	holt_nach = true;
	try {
		const ids = Object.keys(localStorage).filter((k) => k.startsWith(VORSATZ)).map((k) => k.slice(VORSATZ.length));
		for (const id of ids) {
			const gemerkt = offene.has(id) ? null : gemerkt_lesen(id, wer);
			if (!gemerkt) continue;
			const editor = new RezeptEditor(gemerkt, { leitung: leitung_fuer(id), ablage: ablage_fuer(id, wer), gemerkt, sagen });
			await editor.fotos_nachholen();
			const { oben, neu } = await editor.aufholen();
			if (editor.zustand === 'fehlt') ablage_fuer(id, wer).loeschen();
			else editor.schliessen();
			if (oben && neu) sagen(gemerkt.dokument.titel ? `„${gemerkt.dokument.titel}“ ist jetzt gesichert.` : 'Das Rezept ist jetzt gesichert.');
		}
	} catch {
		// Kein Speicher, dann gibt es auch nichts nachzuholen.
	} finally {
		holt_nach = false;
	}
}
