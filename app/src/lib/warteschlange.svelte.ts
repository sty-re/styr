/**
 * Haken ohne Netz (2026-12-05, Offline-Mittelweg).
 *
 * Im Laden reißt die Verbindung oft ab, gerade zwischen den Regalen.
 * Ein Haken, der dann zurückspringt, ist das Gegenteil von dem, was die
 * Liste dort leisten soll. Deshalb merkt sich Styr den gewünschten
 * Zustand im Gerät (localStorage) und schickt ihn, sobald das Netz
 * wieder da ist – in der Reihenfolge des Tippens.
 *
 * Nur Haken, nichts sonst: Ein Haken sendet den **Zielzustand**
 * (`ziel=ja|nein`), nicht „umschalten“. Ihn später zu wiederholen ist
 * deshalb harmlos, auch wenn jemand anders dieselbe Sache inzwischen abgehakt
 * hat. Neue Einträge, Mengen und Löschen bleiben ohne Netz „unverändert“
 * (lib/netz.ts) – dort könnte ein spätes Nachsenden Doppeltes erzeugen.
 */
import { deserialize } from '$app/forms';
import { hinweis_zeigen } from './hinweis.svelte';
import { am_netz, neu_laden, offline } from './netz';
import { pfad } from './pfad';

type Eintrag = { pfad: string; aktion: string; id: string; felder: Record<string, string> };

const SCHLUESSEL = 'styr-warteschlange';

function lesen(): Eintrag[] {
	if (typeof localStorage === 'undefined') return [];
	try {
		return JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '[]') as Eintrag[];
	} catch {
		return [];
	}
}

export const warteschlange = $state({ eintraege: lesen() });

function schreiben() {
	localStorage.setItem(SCHLUESSEL, JSON.stringify(warteschlange.eintraege));
}

/** Der wartende Zielzustand einer Zeile, oder undefined. */
export function wartet_auf(pfad: string, id: string): string | undefined {
	return warteschlange.eintraege.findLast((e) => e.pfad === pfad && e.id === id)?.felder.ziel;
}

function merken(e: Eintrag) {
	// Dieselbe Zeile zweimal: nur der letzte Wunsch zählt.
	warteschlange.eintraege = [
		...warteschlange.eintraege.filter((x) => !(x.pfad === e.pfad && x.id === e.id && x.aktion === e.aktion)),
		e
	];
	schreiben();
}

type Ergebnis = 'ok' | 'netz' | 'fehler';

async function schicken(e: Eintrag): Promise<Ergebnis> {
	const daten = new FormData();
	for (const [k, v] of Object.entries({ id: e.id, ...e.felder })) daten.set(k, v);
	try {
		const antwort = await fetch(`${pfad(e.pfad)}?/${e.aktion}`, {
			method: 'POST',
			body: daten,
			headers: { 'x-sveltekit-action': 'true' }
		});
		return deserialize(await antwort.text()).type === 'success' ? 'ok' : 'fehler';
	} catch (fehler) {
		return am_netz(fehler) ? 'netz' : 'fehler';
	}
}

/**
 * Wie absenden(), aber ohne Netz wird es gemerkt statt verworfen.
 * Gibt true zurück, wenn es gesendet **oder** gemerkt ist.
 */
export async function senden_oder_merken(e: Eintrag): Promise<boolean> {
	const ergebnis = offline() ? 'netz' : await schicken(e);
	if (ergebnis === 'netz') {
		merken(e);
		hinweis_zeigen({ text: 'Ohne Verbindung – wird nachgeholt.' });
		return true;
	}
	if (ergebnis === 'fehler') {
		hinweis_zeigen({ text: 'Das hat nicht geklappt.' });
		return false;
	}
	await neu_laden();
	return true;
}

let laeuft = false;

/** Alles Gemerkte schicken, solange das Netz hält. */
export async function nachsenden() {
	if (laeuft || warteschlange.eintraege.length === 0 || offline()) return;
	laeuft = true;
	let geschickt = 0;
	try {
		while (warteschlange.eintraege.length > 0) {
			const e = warteschlange.eintraege[0];
			const ergebnis = await schicken(e);
			if (ergebnis === 'netz') break;
			// Auch ein Fehler (Eintrag gelöscht) nimmt ihn aus der Schlange,
			// sonst hinge sie für immer.
			warteschlange.eintraege = warteschlange.eintraege.slice(1);
			schreiben();
			if (ergebnis === 'ok') geschickt++;
		}
	} finally {
		laeuft = false;
	}
	if (geschickt > 0) {
		await neu_laden();
		hinweis_zeigen({ text: geschickt === 1 ? 'Ein Haken nachgeholt.' : `${geschickt} Haken nachgeholt.` });
	}
}
