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
 * es nicht mehr gibt (lib/geraet.ts). Dasselbe gilt für Aufnahmen beim
 * Kochen: Was davon im Gerät liegt, steht in lib/aufnahme_schlange.ts,
 * nachgeholt und beim Abmelden gelöscht wird beides hier.
 *
 * **Beim Abmelden** geht alles von dieser Person (`vergessen()`), wie der
 * Zwischenspeicher der Einkaufsliste. Vorher fragt die Seite, wenn noch
 * etwas offen ist. Ein Editor, der in einem anderen Tab noch offen steht,
 * legt danach nichts mehr ab.
 */
import { offene_aufnahmen, eine_aufnahme_nachholen, aufnahme_vergessen } from './aufnahme_schlange';
import { abgemeldet_seit, abmelden_merken, anfragen_fuer, fach, verwaist, type Bearbeitung } from './geraet';
import { offline } from './netz';
import { RezeptEditor, type Ablage, type Antwort, type Gemerkt, type Leitung, type Scheitern, type Stand } from './rezept_editor.svelte';

const FOTO_GEDULD_MS = 60_000;

const ist_stand = (x: unknown): x is Stand => {
	const s = x as Stand | null;
	return !!s && Number.isInteger(s.version) && typeof s.entwurf === 'boolean' && Array.isArray(s.dokument?.schritte);
};

/** `wer` geht mit: Ist inzwischen jemand anderes angemeldet, nimmt der Server nichts an. */
export function leitung_fuer(id: string, wer: string): Leitung {
	const fragen = anfragen_fuer(wer, `/rezepte/${id}`);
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
/** Fotos liegen in IndexedDB, der Text in localStorage: Der geht auch beim Schließen der Seite noch. */
const { tun: fotos_tun, darunter } = fach(VORSATZ, 'fotos');

type Abgelegt = { bytes: ArrayBuffer | null; typ: string };

export { festhalten, type Bearbeitung } from './geraet';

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
			for (const b of await offene_aufnahmen(wer))
				await verwaist(
					b,
					async () => void (nochmal = (await eine_aufnahme_nachholen(b, sagen)) || nochmal),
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
export const ungesichert = async (wer: string): Promise<boolean> => (await offene(wer)).length + (await offene_aufnahmen(wer)).length > 0;

/** Löscht alles von dieser Person aus dem Gerät. */
export async function vergessen(wer: string): Promise<void> {
	abmelden_merken(wer);
	for (const b of await offene(wer)) await aufraeumen(ablage_fuer(b));
	for (const b of await offene_aufnahmen(wer)) await aufnahme_vergessen(b);
}
