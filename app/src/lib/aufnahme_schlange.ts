/**
 * Was am Telefon beim Aufnehmen geschah und noch nicht am Server ist,
 * Fotos eingeschlossen. Liegt in IndexedDB, je Bearbeitung ein eigenes
 * Fach (lib/geraet.ts): Ein geschlossener Tab, ein leerer Akku oder jemand
 * anderes am selben Gerät kostet nichts und bringt nichts durcheinander.
 *
 * Geschickt wird in der Reihenfolge, in der es geschah, jede Handlung mit
 * ihrer Id und wie lange sie her ist. Bestätigt ist sie erst, wenn der
 * Server den Stand der Aufnahme zurückgibt oder sagt, dass sie zu Ende ist.
 * Kommt sie zweimal an, zählt sie einmal (lib/server/aufnahme.ts).
 *
 * Nachgeholt und beim Abmelden gelöscht wird es zusammen mit dem Editor
 * (`nachholen()`, `ungesichert()`, `vergessen()` in lib/rezept_leitung.ts).
 */
import type { Handlung } from './aufnahme';
import { abgemeldet_seit, anfragen_fuer, fach, type Bearbeitung, type Scheitern } from './geraet';
import type { Aufnahmeantwort } from './server/aufnahme_weg';

export type Wartend = {
	id: string;
	/** Zeitpunkt nach der Uhr dieses Geräts. */
	wann: number;
	/** Rückgängig nennt die Handlung, die es meint. */
	handlung: Handlung | { art: 'zurueck'; ziel: string };
	foto?: { daten: ArrayBuffer; typ: string };
	/** Schon einmal losgeschickt: Vielleicht kam es an, nur die Antwort nicht. */
	versucht?: boolean;
};

/* --- Zum Server ------------------------------------------------------- */

export type Ergebnis = { art: 'gut'; antwort: Aufnahmeantwort } | Scheitern;
export interface Aufnahmeleitung_ {
	lesen(): Promise<Ergebnis>;
	senden(w: Wartend): Promise<Ergebnis>;
	/** Etwas, das nur mit Netz geht: fertig, übernehmen, verwerfen. */
	abschliessen(was: Record<string, unknown>): Promise<Ergebnis>;
}

const GEDULD_MS = 10_000;
/** Ein Foto über schwaches WLAN braucht länger. */
const GEDULD_FOTO_MS = 60_000;

const ist_antwort = (x: unknown): x is Aufnahmeantwort => {
	const a = x as { ende?: unknown; sicht?: { dokument?: { schritte?: unknown } } } | null;
	return !!a && (Array.isArray(a.sicht?.dokument?.schritte) || a.ende === null || typeof a.ende === 'string');
};

export function leitung_fuer({ wer, rezept, id: von }: Bearbeitung): Aufnahmeleitung_ {
	const fragen = anfragen_fuer(wer, `/rezepte/${rezept}/aufnehmen`);
	const lesen = async (weg: string, init?: RequestInit, geduld = GEDULD_MS): Promise<Ergebnis> => {
		const a = await fragen(weg, init, geduld);
		if ('art' in a) return a;
		if (ist_antwort(a.inhalt)) return { art: 'gut', antwort: a.inhalt };
		const fehler = (a.inhalt as { fehler?: unknown } | null)?.fehler;
		return a.status === 409 && typeof fehler === 'string' ? { art: 'abgelehnt', fehler } : { art: 'netz' };
	};
	const post = (n: object) => lesen('/stand', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ von, ...n }) });
	return {
		lesen: () => lesen('/stand'),
		senden(w) {
			const her_ms = Math.max(0, Date.now() - w.wann);
			if (!w.foto || w.handlung.art !== 'foto') return post({ id: w.id, her_ms, ...w.handlung });
			const q = new URLSearchParams({ id: w.id, von, her_ms: String(her_ms), ...(w.handlung.schritt ? { schritt: w.handlung.schritt } : {}) });
			return lesen(`/foto?${q}`, { method: 'POST', headers: { 'content-type': w.foto.typ }, body: w.foto.daten }, GEDULD_FOTO_MS);
		},
		abschliessen: (was) => post({ id: crypto.randomUUID(), ...was })
	};
}

/* --- Im Gerät --------------------------------------------------------- */

const VORSATZ = 'styr-aufnahme';
const { tun: im_fach, darunter } = fach(VORSATZ, 'schlange');
const weg_von = ({ wer, rezept, id }: Bearbeitung) => [VORSATZ, wer, rezept, id].join('/');

export interface Schlange {
	/** false: kein Platz oder gesperrt. Dann hängt es an der offenen Seite. */
	merken(w: Wartend): Promise<boolean>;
	vergessen(w: Wartend): Promise<void>;
}

/** Die Schlange **einer** Bearbeitung. */
export function schlange_fuer(b: Bearbeitung): Schlange {
	const seit = Date.now();
	const wege = new Map<string, string>();
	let nr = 0;
	return {
		async merken(w) {
			if (abgemeldet_seit(b.wer, seit)) return false;
			const weg = `${weg_von(b)}/${String(nr++).padStart(6, '0')}`;
			try {
				const { versucht: _, ...wert } = w;
				await im_fach('readwrite', (s) => s.put(wert, weg));
				wege.set(w.id, weg);
				return true;
			} catch {
				return false;
			}
		},
		async vergessen(w) {
			const weg = wege.get(w.id);
			if (weg) await im_fach('readwrite', (s) => s.delete(weg)).catch(() => {});
			wege.delete(w.id);
		}
	};
}

const schluessel = (weg: string) => im_fach('readonly', (s) => s.getAllKeys(darunter(weg))).then((k) => k.map(String).sort());

/** Alle Bearbeitungen dieser Person, von denen noch etwas im Gerät liegt, die älteste zuerst. */
export async function offene_aufnahmen(wer: string): Promise<Bearbeitung[]> {
	const alle = await schluessel(`${VORSATZ}/${wer}`).catch(() => []);
	const je = new Map<string, { b: Bearbeitung; weg: string }>();
	for (const weg of alle) {
		const [, , rezept, id] = weg.split('/');
		if (!je.has(id)) je.set(id, { b: { wer, rezept, id }, weg });
	}
	const mit_zeit = await Promise.all(
		[...je.values()].map(async ({ b, weg }) => ({ b, wann: (await im_fach('readonly', (s) => s.get(weg) as IDBRequest<Wartend | undefined>).catch(() => undefined))?.wann ?? 0 }))
	);
	return mit_zeit.sort((x, y) => x.wann - y.wann).map((x) => x.b);
}

/** Was eine Bearbeitung zurückließ, die es nicht mehr gibt. true: Es lag an der Verbindung, später noch einmal. */
export async function eine_aufnahme_nachholen(b: Bearbeitung, sagen: (text: string) => void): Promise<boolean> {
	const leitung = leitung_fuer(b);
	let nachgetragen = false;
	let abgelehnt = false;
	for (const weg of await schluessel(weg_von(b))) {
		const w = await im_fach('readonly', (s) => s.get(weg) as IDBRequest<Wartend | undefined>);
		// Auf eine abgelehnte Handlung folgt, was sie zurücknehmen sollte: Das hat dann nichts zu tun.
		if (w && !(abgelehnt && w.handlung.art === 'zurueck')) {
			const e = await leitung.senden(w);
			if (e.art === 'netz') return true;
			// Bleibt liegen, bis sich dieselbe Person wieder anmeldet.
			if (e.art === 'abgemeldet') return false;
			if (e.art === 'fehlt') {
				await aufnahme_vergessen(b);
				sagen('Eine Aufnahme wurde inzwischen gelöscht. Was zuletzt auf diesem Gerät dazukam, ist damit weg.');
				return false;
			}
			if (e.art === 'gut' && 'ende' in e.antwort && e.antwort.spaet) nachgetragen = true;
			abgelehnt = e.art === 'abgelehnt';
			if (e.art === 'abgelehnt') sagen(e.fehler);
		}
		await im_fach('readwrite', (s) => s.delete(weg));
	}
	if (nachgetragen) sagen(ZU_SPAET);
	return false;
}

export const ZU_SPAET = 'Die Aufnahme war schon zu Ende. Was danach noch kam, liegt unter Fassungen, wenn es das Rezept gibt.';

export async function aufnahme_vergessen(b: Bearbeitung): Promise<void> {
	for (const weg of await schluessel(weg_von(b)).catch(() => [])) await im_fach('readwrite', (s) => s.delete(weg)).catch(() => {});
}
