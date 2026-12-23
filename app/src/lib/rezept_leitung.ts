/**
 * Leitung und Ablage des Rezepteditors im Browser (2026-12-23): die
 * Anfragen an den Server, und was im Gerät bleibt, solange es nicht
 * bestätigt ist. Was eine Bearbeitung ist und wann sie bestätigt ist,
 * steht in lib/rezept_editor.svelte.ts.
 *
 * **Abgelegt** wird unter Person, Rezept und Bearbeitung: das Dokument in
 * localStorage, weil das auch beim Schließen der Seite noch geht, die Fotos
 * in IndexedDB. Zwei Tabs mit demselben Rezept haben zwei Bearbeitungen und
 * fassen die des anderen nicht an, zwei Personen an einem Gerät ebenso.
 *
 * **Nachgeholt** (`nachholen()`) wird, was eine Bearbeitung zurückließ, die
 * es nicht mehr gibt. Ob es sie noch gibt, sagt eine Sperre des Browsers
 * (Web Locks), die ein offener Editor hält: Sie fällt auch, wenn der Tab
 * abstürzt.
 *
 * **Beim Abmelden** geht alles von dieser Person (`vergessen()`), wie der
 * Zwischenspeicher der Einkaufsliste. Vorher fragt die Seite, wenn noch
 * etwas offen ist. Ein Editor, der in einem anderen Tab noch offen steht,
 * legt danach nichts mehr ab.
 */
import { am_netz, offline } from './netz';
import { pfad } from './pfad';
import { RezeptEditor, type Ablage, type Antwort, type Gemerkt, type Leitung, type Scheitern, type Stand } from './rezept_editor.svelte';

const GEDULD_MS = 15_000;
const FOTO_GEDULD_MS = 60_000;

const ist_stand = (x: unknown): x is Stand => {
	const s = x as Stand | null;
	return !!s && Number.isInteger(s.version) && typeof s.entwurf === 'boolean' && Array.isArray(s.dokument?.schritte);
};

/** `wer` geht mit: Ist inzwischen jemand anderes angemeldet, nimmt der Server nichts an. */
export function leitung_fuer(id: string, wer: string): Leitung {
	const adresse = pfad(`/rezepte/${id}`);
	/**
	 * Eine Anfrage und ihre Antwort als JSON. Zählt nur, wenn sie von Styr
	 * selbst kommt: Eine Umleitung zur Anmeldung, die Seite eines Proxys oder
	 * sonst etwas mit Status 200 bestätigt nichts.
	 */
	const fragen = async (weg: string, init: RequestInit = {}, geduld = GEDULD_MS): Promise<{ status: number; inhalt: unknown } | Scheitern> => {
		if (offline()) return { art: 'netz' };
		try {
			const a = await fetch(`${adresse}${weg}`, {
				signal: AbortSignal.timeout(geduld),
				...init,
				headers: { accept: 'application/json', 'x-styr-person': wer, ...init.headers }
			});
			const ist_json = a.headers.get('content-type')?.startsWith('application/json') ?? false;
			if (a.status === 401 || (a.redirected && !ist_json)) return { art: 'abgemeldet' };
			if (a.status === 404) return { art: 'fehlt' };
			if (a.status === 413) return { art: 'abgelehnt', fehler: 'Das ist zu groß.' };
			// Ein Server, der gerade neu startet, oder etwas dazwischen, das nicht Styr ist.
			if (a.status >= 500 || !ist_json) return { art: 'netz' };
			const inhalt = await a.json();
			if (a.ok || a.status === 409) return { status: a.status, inhalt };
			const satz = inhalt?.fehler ?? inhalt?.message;
			return { art: 'abgelehnt', fehler: typeof satz === 'string' ? satz : 'Das ließ sich nicht sichern.' };
		} catch (f) {
			// Abgebrochen, zu langsam oder eine halbe Antwort: Es ist offen, ob es ankam. Noch einmal schadet nie.
			if (am_netz(f) || f instanceof SyntaxError || f instanceof DOMException) return { art: 'netz' };
			throw f;
		}
	};
	const senden = (methode: string, koerper: object): RequestInit => ({
		method: methode,
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(koerper)
	});
	const erfolg = (a: { status: number; inhalt: unknown } | Scheitern): { art: 'gesichert' } | Scheitern =>
		'art' in a ? a : (a.inhalt as { erfolg?: unknown } | null)?.erfolg === true ? { art: 'gesichert' } : { art: 'netz' };
	return {
		async sichern(version, dokument, fertig): Promise<Antwort> {
			const a = await fragen('/dokument', senden('PUT', { version, dokument, ...(fertig ? { fertig } : {}) }));
			if ('art' in a) return a;
			return ist_stand(a.inhalt) ? { art: a.status === 409 ? 'veraltet' : 'gesichert', stand: a.inhalt } : { art: 'netz' };
		},
		async lesen() {
			const a = await fragen('/dokument');
			if ('art' in a) return a;
			return ist_stand(a.inhalt) ? { art: 'stand', stand: a.inhalt } : { art: 'netz' };
		},
		behalten: async (fassung, dokument) => erfolg(await fragen('/fassungen', senden('POST', { id: fassung, dokument }))),
		hochladen: async (bild, daten) =>
			erfolg(
				await fragen(
					bild === null ? '/bild' : `/schrittbild?id=${bild}`,
					daten ? { method: 'POST', headers: { 'content-type': daten.type || 'image/jpeg' }, body: daten } : { method: 'DELETE' },
					FOTO_GEDULD_MS
				)
			)
	};
}

/* --- Im Gerät --------------------------------------------------------- */

const VORSATZ = 'styr-editor';
const eintrag = (...teile: string[]) => [VORSATZ, ...teile].join('/');

let datenbank: Promise<IDBDatabase> | null = null;
const oeffnen = () =>
	(datenbank ??= new Promise<IDBDatabase>((fertig, fehler) => {
		const a = indexedDB.open(VORSATZ, 1);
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
/** Alle Schlüssel, die mit diesem Weg beginnen. */
const darunter = (weg: string) => IDBKeyRange.bound(`${weg}/`, `${weg}/\uffff`);
type Abgelegt = { bytes: ArrayBuffer | null; typ: string };

export type Bearbeitung = { wer: string; rezept: string; id: string };

/** Wann sich diese Person hier zuletzt abgemeldet hat. */
const abgemeldet_marke = (wer: string) => `${VORSATZ}-abgemeldet/${wer}`;
function abgemeldet_seit(wer: string, seit: number): boolean {
	try {
		return Number(localStorage.getItem(abgemeldet_marke(wer)) ?? 0) >= seit;
	} catch {
		return false;
	}
}

export function ablage_fuer({ wer, rezept, id }: Bearbeitung): Ablage {
	const weg = eintrag(wer, rezept, id);
	const seit = Date.now();
	// Der Reihe nach, sonst könnte das Löschen eines alten Fotos das neue treffen.
	let kette: Promise<unknown> = Promise.resolve();
	const danach = <T>(tun: () => Promise<T>): Promise<T> => {
		const lauf = kette.then(tun);
		kette = lauf.catch(() => {});
		return lauf;
	};
	return {
		schreiben(g) {
			if (abgemeldet_seit(wer, seit)) return false;
			try {
				localStorage.setItem(weg, JSON.stringify(g));
				return true;
			} catch {
				return false;
			}
		},
		loeschen() {
			try {
				localStorage.removeItem(weg);
			} catch {
				// Ohne Speicher liegt dort auch nichts.
			}
		},
		// Als Bytes: Safari im privaten Fenster legt keine Blobs ab.
		foto_schreiben: (bild, daten) =>
			danach(async () => {
				if (abgemeldet_seit(wer, seit)) return;
				const wert: Abgelegt = { bytes: daten && (await daten.arrayBuffer()), typ: daten?.type ?? '' };
				await fotos_tun('readwrite', (s) => s.put(wert, `${weg}/${bild ?? ''}`));
			}),
		foto_loeschen: (bild) => danach(async () => void (await fotos_tun('readwrite', (s) => s.delete(`${weg}/${bild ?? ''}`)))),
		fotos: () =>
			danach(async () => {
				const alle = await fotos_tun('readonly', (s) => s.getAllKeys(darunter(weg)));
				return Promise.all(
					alle.map(async (k) => {
						const { bytes, typ } = await fotos_tun('readonly', (s) => s.get(k) as IDBRequest<Abgelegt>);
						return { id: String(k).slice(weg.length + 1) || null, daten: bytes && new Blob([bytes], { type: typ }) };
					})
				);
			})
	};
}

function gemerkt_lesen({ wer, rezept, id }: Bearbeitung): Gemerkt | null {
	try {
		const g = JSON.parse(localStorage.getItem(eintrag(wer, rezept, id)) ?? 'null') as Gemerkt | null;
		return g && ist_stand(g) && g.basis && g.fassung ? g : null;
	} catch {
		return null;
	}
}

/** Alle Bearbeitungen dieser Person, von denen noch etwas im Gerät liegt. */
async function offene(wer: string): Promise<Bearbeitung[]> {
	let wege: string[] = [];
	try {
		wege = Object.keys(localStorage).filter((k) => k.startsWith(`${eintrag(wer)}/`));
	} catch {
		// kein Speicher
	}
	const fotos = await fotos_tun('readonly', (s) => s.getAllKeys(darunter(eintrag(wer)))).catch(() => []);
	const je = new Map<string, Bearbeitung>();
	for (const weg of [...wege, ...fotos.map(String)]) {
		const [, , rezept, id] = weg.split('/');
		if (rezept && id) je.set(id, { wer, rezept, id });
	}
	return [...je.values()];
}

/* --- Wem gehört eine Bearbeitung? -------------------------------------- */

/** In diesem Tab offen, für Browser ohne Web Locks. */
const hier_offen = new Set<string>();
const sperren = () => (typeof navigator === 'undefined' ? undefined : navigator.locks);

/** Hält die Bearbeitung für diesen Tab fest, bis zum Aufruf der Antwort. */
export function festhalten({ id }: Bearbeitung): () => void {
	hier_offen.add(id);
	let los = () => {};
	const zu_ende = new Promise<void>((fertig) => (los = fertig));
	void sperren()?.request(eintrag(id), () => zu_ende);
	return () => {
		hier_offen.delete(id);
		los();
	};
}

/** Auf diese Bearbeitungen in anderen Tabs wartet dieser schon. */
const wartet = new Set<string>();

/**
 * Tut etwas mit einer Bearbeitung, die niemand mehr offen hat. Hat ein
 * anderer Tab sie noch, kommt `spaeter`, sobald er zugeht: Beim Neuladen
 * hält die alte Seite ihre Sperre noch einen Moment.
 */
async function verwaist({ id }: Bearbeitung, tun: () => Promise<void>, spaeter: () => void) {
	if (hier_offen.has(id)) return;
	hier_offen.add(id);
	try {
		const s = sperren();
		if (!s) return await tun();
		const frei = await s.request(eintrag(id), { ifAvailable: true }, async (sperre) => {
			if (sperre) await tun();
			return !!sperre;
		});
		if (frei || wartet.has(id)) return;
		wartet.add(id);
		void s.request(eintrag(id), () => void wartet.delete(id)).then(spaeter);
	} finally {
		hier_offen.delete(id);
	}
}

/* --- Nachholen --------------------------------------------------------- */

const NOCHMAL_MS = 30_000;
let laeuft: Promise<void> = Promise.resolve();
let uhr: ReturnType<typeof setTimeout> | undefined;

/**
 * Bringt hoch, was frühere Bearbeitungen dieser Person im Gerät gelassen
 * haben: beim Start, beim Öffnen und Schließen des Editors und wenn das
 * Netz wiederkommt. Antwortet der Server nicht, kommt der nächste Versuch
 * von selbst.
 */
export function nachholen(wer: string, sagen: (text: string) => void): Promise<void> {
	clearTimeout(uhr);
	if (offline()) return Promise.resolve();
	laeuft = laeuft
		.then(async () => {
			let nochmal = false;
			for (const b of await offene(wer))
				await verwaist(
					b,
					async () => void (nochmal = (await eine_nachholen(b, sagen)) || nochmal),
					() => void nachholen(wer, sagen)
				);
			clearTimeout(uhr);
			if (nochmal) uhr = setTimeout(() => void nachholen(wer, sagen), NOCHMAL_MS);
		})
		.catch((f) => console.error('Styr: Nachholen ging nicht.', f));
	return laeuft;
}

/** true: Es lag an der Verbindung, später noch einmal. */
async function eine_nachholen(b: Bearbeitung, sagen: (text: string) => void): Promise<boolean> {
	const leitung = leitung_fuer(b.rezept, b.wer);
	const ablage = ablage_fuer(b);
	const gemerkt = gemerkt_lesen(b);
	const name = (titel: string) => (titel ? `„${titel}“` : 'Ein Rezept ohne Namen');
	let stand: Stand | null = gemerkt;
	if (!stand) {
		// Nur noch Fotos: Das Dokument war schon oben.
		const a = await leitung.lesen();
		if (a.art === 'stand') stand = a.stand;
		else if (a.art === 'fehlt') {
			await aufraeumen(ablage);
			return false;
		} else return a.art === 'netz';
	}
	const editor = new RezeptEditor(stand, { leitung, ablage, gemerkt, sagen: (t) => sagen(`${name(stand.dokument.titel)}: ${t}`) });
	await editor.fotos_laden();
	const { neu } = gemerkt ? await editor.aufholen() : { neu: false };
	if (editor.zustand !== 'fehlt') await editor.wieder_da();
	if (editor.zustand === 'fehlt') {
		editor.schliessen();
		await aufraeumen(ablage);
		sagen(`${name(stand.dokument.titel)} wurde inzwischen gelöscht. Deine letzten Änderungen daran sind damit weg.`);
		return false;
	}
	const { zustand, fehler, sauber, foto_abgelehnt } = editor;
	editor.schliessen();
	if (zustand === 'abgelehnt') sagen(`${name(stand.dokument.titel)}: ${fehler}`);
	else if (foto_abgelehnt) {
		// Der Text ist oben, und dieses Foto nimmt der Server auch morgen nicht.
		await aufraeumen(ablage);
		sagen(`${name(stand.dokument.titel)}: Ein Foto ließ sich nicht hochladen.`);
	} else if (sauber && neu) sagen(`${name(stand.dokument.titel)} ist jetzt gesichert.`);
	return zustand === 'ohne_netz';
}

async function aufraeumen(ablage: Ablage) {
	ablage.loeschen();
	for (const f of await ablage.fotos().catch(() => [])) await ablage.foto_loeschen(f.id).catch(() => {});
}

/* --- Abmelden ----------------------------------------------------------- */

/** Liegt von dieser Person noch etwas im Gerät, das nicht oben ist? */
export const ungesichert = async (wer: string): Promise<boolean> => (await offene(wer)).length > 0;

/** Löscht alles von dieser Person aus dem Gerät. */
export async function vergessen(wer: string): Promise<void> {
	try {
		localStorage.setItem(abgemeldet_marke(wer), String(Date.now()));
	} catch {
		// kein Speicher
	}
	for (const b of await offene(wer)) await aufraeumen(ablage_fuer(b));
}
