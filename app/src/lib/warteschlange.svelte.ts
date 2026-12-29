/**
 * Postausgang für Haken (2026-12-05, Offline-Mittelweg; seit 2026-12-27
 * schreibt er zuerst und sendet dann).
 *
 * Im Laden reißt die Verbindung oft ab, gerade zwischen den Regalen.
 * Ein Haken, der dann zurückspringt, ist das Gegenteil von dem, was die
 * Liste dort leisten soll. Deshalb merkt sich Styr den gewünschten
 * Zustand im Gerät (localStorage), **bevor** es ihn schickt, und nimmt ihn
 * erst heraus, wenn Styr ihn bestätigt hat. So geht er auch dann nicht
 * verloren, wenn jemand die App gleich nach dem Tippen schließt oder Styr
 * gerade neu startet. Gesendet wird in der Reihenfolge des Tippens.
 *
 * Nur Haken, nichts sonst: Ein Haken sendet den **Zielzustand**
 * (`ziel=ja|nein`), nicht „umschalten“. Ihn später zu wiederholen ist
 * deshalb harmlos, auch wenn jemand anders dieselbe Sache inzwischen abgehakt
 * hat. Neue Einträge, Mengen und Löschen bleiben ohne Netz „unverändert“
 * (lib/netz.ts) – dort könnte ein spätes Nachsenden Doppeltes erzeugen.
 *
 * Kam er schon an und nur die Antwort ging verloren, geht er noch einmal
 * hinaus. Damit er dann nichts überschreibt, was jemand inzwischen geändert
 * hat, trägt jeder Haken einen `schluessel`, an dem ihn der Server
 * wiedererkennt (routes/liste/+page.server.ts).
 */
import { browser } from '$app/env';
import { page } from '$app/state';
import { hinweis_zeigen } from './hinweis.svelte';
import { aktion_rufen, neu_laden, offline, zur_anmeldung } from './netz';
import { pfad } from './pfad';
import { neue_id } from './uuid';

type Haken = { pfad: string; aktion: string; id: string; felder: Record<string, string> };
type Eintrag = Haken & {
	schluessel: string;
	/** Wem er gehört. Meldet sich am selben Gerät jemand anderes an, bleibt er liegen. */
	wer?: string;
	/** Wann getippt. */
	um: number;
	/** Schon einmal gescheitert: Erst dann steht oben, dass er wartet. */
	wartet?: boolean;
	/** So oft hat Styr ihn abgelehnt, ohne zu sagen, warum. */
	abgelehnt?: number;
};

const SCHLUESSEL = 'styr-warteschlange';
/** Danach stimmt er vermutlich nicht mehr, etwa auf einem Gerät, das seit Wochen in der Schublade lag. */
const HOECHSTENS_MS = 14 * 86_400_000;
/** Hängt die Leitung, gilt sie nach dieser Zeit als weg. */
const FRIST_MS = 8000;
/** Ein Fehler, den Styr nicht erklärt: so oft noch einmal, dann ist er nicht zu retten. */
const VERSUCHE = 5;

/** null: Das Gerät gibt nichts her. */
function lesen(): Eintrag[] | null {
	if (!browser) return null;
	try {
		const roh: unknown = JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '[]');
		if (!Array.isArray(roh)) return [];
		const jetzt = Date.now();
		return (roh as Partial<Eintrag>[])
			.filter((e): e is Eintrag => !!e && typeof e.pfad === 'string' && typeof e.aktion === 'string' && typeof e.id === 'string' && !!e.felder)
			// Von einer Fassung davor fehlen Schlüssel und Zeit.
			.map((e) => ({ ...e, schluessel: e.schluessel ?? neue_id(), um: e.um ?? jetzt }))
			.filter((e) => jetzt - e.um < HOECHSTENS_MS);
	} catch {
		return null;
	}
}

export const warteschlange = $state<{ eintraege: Eintrag[] }>({ eintraege: [] });

const ich = () => page.data.benutzer?.id as string | undefined;
/** Einer aus einer Fassung davor nennt niemanden, der gilt für die Person, die gerade da ist. Auf der Anmeldeseite ist niemand da. */
const meins = (e: Eintrag) => ich() !== undefined && (!e.wer || e.wer === ich());
/** Was von mir auf die Verbindung wartet. */
export const wartende = () => warteschlange.eintraege.filter((e) => e.wartet && meins(e)).length;

/** Der wartende Zielzustand einer Zeile, oder undefined. Was jemand anderes hier abgehakt hat, gilt für mich erst, wenn es angekommen ist. */
export function wartet_auf(pfad: string, id: string): string | undefined {
	return warteschlange.eintraege.findLast((e) => e.pfad === pfad && e.id === id && meins(e))?.felder.ziel;
}

/** Lässt sich im Gerät nichts ablegen, gilt der Haken nur, solange die App offen ist. */
let ohne_ablage = false;

/**
 * Ändert die Liste im Gerät. Immer an dem, was gerade daliegt: Ist Styr in
 * zwei Tabs offen, nähme sonst der eine dem anderen seinen Haken weg.
 */
function setzen(aendern: (da: Eintrag[]) => Eintrag[]) {
	const neu = aendern((ohne_ablage ? null : lesen()) ?? warteschlange.eintraege);
	warteschlange.eintraege = neu;
	try {
		localStorage.setItem(SCHLUESSEL, JSON.stringify(neu));
		ohne_ablage = false;
	} catch {
		ohne_ablage = true;
	}
}
// Was beim Öffnen noch daliegt, wartet schon länger. Gleich zurückgeschrieben, damit ein Eintrag aus einer Fassung davor seinen Schlüssel behält.
if (lesen()?.length) setzen((da) => da.map((e) => ({ ...e, wartet: true })));

const heraus = (e: Eintrag) => setzen((da) => da.filter((x) => x.schluessel !== e.schluessel));
const aendern = (e: Eintrag, neu: Partial<Eintrag>) => setzen((da) => da.map((x) => (x.schluessel === e.schluessel ? { ...x, ...neu } : x)));

/**
 * Merkt den Haken und schickt ihn. `false` nur, wenn Styr ihn abgelehnt hat,
 * etwa weil es die Zeile nicht mehr gibt.
 */
export async function senden_oder_merken(h: Haken): Promise<boolean> {
	const e: Eintrag = { ...h, schluessel: neue_id(), wer: ich(), um: Date.now() };
	// Dieselbe Zeile zweimal: nur der letzte Wunsch zählt. Noch vor dem ersten `await`: Vielleicht geht die App gerade zu.
	setzen((da) => [...da.filter((x) => !(x.pfad === e.pfad && x.id === e.id && x.aktion === e.aktion)), e]);
	let { gegangen, weg } = await alles_schicken();
	const meiner = () => warteschlange.eintraege.find((x) => x.schluessel === e.schluessel);
	// Kam er zu einem Lauf, der gerade endete, gleich noch einer.
	if (meiner() && !meiner()?.wartet) ({ gegangen, weg } = await alles_schicken());
	if (weg.has(e.schluessel)) {
		hinweis_zeigen({ text: weg.get(e.schluessel) ?? 'Das hat nicht geklappt.' });
		void neu_laden();
		return false;
	}
	if (meiner()) hinweis_zeigen({ text: 'Ohne Verbindung – wird nachgeholt.' });
	if (gegangen > 0) await neu_laden();
	return true;
}

/** `weg`: was Styr abgelehnt hat, mit seinem Satz dazu. */
type Lauf = { gegangen: number; weg: Map<string, string | null> };
let laeuft: Promise<Lauf> | null = null;

/** Schickt alles Gemerkte der Reihe nach, solange Styr antwortet. Wer dazwischen etwas dazulegt, wird mitgenommen. */
function alles_schicken(): Promise<Lauf> {
	return (laeuft ??= (async () => {
		const lauf: Lauf = { gegangen: 0, weg: new Map() };
		const versucht = new Set<string>();
		for (;;) {
			const e = warteschlange.eintraege.find((x) => !versucht.has(x.schluessel) && meins(x));
			if (!e) break;
			versucht.add(e.schluessel);
			const r = offline()
				? ({ art: 'netz' } as const)
				: await aktion_rufen(`${pfad(e.pfad)}?/${e.aktion}`, { id: e.id, ...e.felder, schluessel: e.schluessel }, { ms: FRIST_MS, bleibt: true, wer: e.wer });
			if (r.art === 'netz' || r.art === 'abgemeldet') {
				setzen((da) => da.map((x) => ({ ...x, wartet: true })));
				// Er liegt im Gerät. Nach dem Anmelden geht er hinaus.
				if (r.art === 'abgemeldet') zur_anmeldung();
				break;
			}
			if (r.art === 'ok') {
				heraus(e);
				lauf.gegangen++;
			} else if (r.status < 500 || (e.abgelehnt ?? 0) + 1 >= VERSUCHE) {
				// Die Zeile gibt es nicht mehr, oder er ist nicht zu retten. Sonst hinge die Schlange für immer.
				heraus(e);
				lauf.weg.set(e.schluessel, r.fehler);
			} else aendern(e, { wartet: true, abgelehnt: (e.abgelehnt ?? 0) + 1 });
		}
		return lauf;
	})().finally(() => (laeuft = null)));
}

/** Alles Gemerkte schicken, wenn etwas wartet. */
export async function nachsenden() {
	if (laeuft || offline() || wartende() === 0) return;
	const { gegangen, weg } = await alles_schicken();
	const satz = [...weg.values()].find(Boolean);
	if (satz) hinweis_zeigen({ text: satz });
	if (gegangen === 0) return;
	await neu_laden();
	hinweis_zeigen({ text: gegangen === 1 ? 'Ein Haken nachgeholt.' : `${gegangen} Haken nachgeholt.` });
}
