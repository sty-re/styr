/**
 * Ohne Netz bleibt Styr stehen (2026-12-04, aus der Torterei). Im Laden
 * ist der Empfang oft schlecht. Ohne diese Prüfung lädt SvelteKit nach
 * einem gescheiterten Nachladen die ganze Seite neu – und das iPhone
 * zeigt die Fehlerseite von Safari statt der Einkaufsliste.
 */
import type { SubmitFunction } from '$app/forms';
import { deserialize } from '$app/forms';
import { refreshAll } from '$app/navigation';
import { hinweis_zeigen } from './hinweis.svelte';
import { pfad as mit_basis } from './pfad';

export const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * Mit `was` ("„Butter“") sagt der Hinweis, was unverändert blieb. Für
 * Neues passt `zustand` = "ist noch nicht eingetragen".
 */
export function keine_verbindung(was?: string, zustand = 'ist unverändert') {
	hinweis_zeigen({
		text: was
			? `Keine Verbindung – ${was} ${zustand}.`
			: 'Keine Verbindung – später noch einmal versuchen.'
	});
}

/** refreshAll(), aber ohne Netz nur ein Hinweis. Gibt zurück, ob geladen wurde. */
export async function neu_laden(): Promise<boolean> {
	if (offline()) {
		keine_verbindung();
		return false;
	}
	try {
		await refreshAll();
		return true;
	} catch {
		keine_verbindung();
		return false;
	}
}

/**
 * Scheiterte das an der Verbindung, nicht am Server? `TypeError` wirft
 * `fetch` selbst, `netz` setzt `hooks.client.ts` für `use:enhance`.
 */
export const am_netz = (fehler: unknown) =>
	offline() ||
	fehler instanceof TypeError ||
	(typeof fehler === 'object' && fehler !== null && (fehler as App.Error).netz === true);

/** Der Rückruf nach dem Absenden, wie ihn `use:enhance` erwartet. */
type Nachher = Extract<Awaited<ReturnType<SubmitFunction>>, (...a: never[]) => unknown>;

/**
 * Für `use:enhance`: Scheitert das Absenden am Netz, bleibt die Seite,
 * wie sie ist, und unten steht, was unverändert blieb. Ohne das ersetzt
 * SvelteKit die Seite durch die Fehlerseite.
 *
 * Seit 2026-12-06 (styr-intern #5) mit eigenem Rückruf `nachher` für Formulare,
 * die danach mehr tun (Feld leeren, Blatt schließen). Der läuft nur,
 * wenn die Anfrage durchkam – ohne Netz bleibt der getippte Text im Feld.
 * `was` darf eine Funktion sein: `use:enhance` liest seinen Wert nur
 * einmal beim Aufbau, der getippte Text steht aber erst beim Absenden
 * fest.
 */
export function netz_sicher(
	was: string | (() => string),
	nachher?: Nachher,
	zustand?: string
): SubmitFunction {
	return () =>
		async (eingang) => {
			const { result } = eingang;
			if (result.type === 'error' && am_netz(result.error)) {
				keine_verbindung(typeof was === 'function' ? was() : was, zustand);
				return;
			}
			if (nachher) await nachher(eingang);
			else await eingang.update();
		};
}

/**
 * Wie `absenden`, aber mit dem, was dabei herauskam: die Daten der Aktion oder der Satz, mit dem sie scheiterte. Lädt nichts nach. Hängt die
 * Leitung, gibt sie nach 25 Sekunden auf. So lange dauert es höchstens, wenn dabei zwei Apps einander fragen (lib/server/klopfen.ts).
 */
export async function aktion<T = Record<string, unknown>>(ziel: string, felder: Record<string, string>): Promise<{ ok: true; daten: T } | { ok: false; fehler: string }> {
	const daten = new FormData();
	for (const [k, v] of Object.entries(felder)) daten.set(k, v);
	try {
		const antwort = await fetch(mit_basis(ziel), { method: 'POST', body: daten, headers: { 'x-sveltekit-action': 'true' }, signal: AbortSignal.timeout(25_000) });
		const r = deserialize(await antwort.text());
		if (r.type === 'success') return { ok: true, daten: (r.data ?? {}) as T };
		return { ok: false, fehler: r.type === 'failure' && typeof r.data?.fehler === 'string' ? r.data.fehler : 'Das hat nicht geklappt.' };
	} catch {
		return { ok: false, fehler: 'Styr antwortet nicht.' };
	}
}

/** Für Formulare, die etwas Neues anlegen. */
export const NEU = 'ist noch nicht eingetragen';

/**
 * Schickt eine Formular-Aktion der Seite ohne Formular ab (aus dem
 * Kontextmenü, für Rückgängig) und lädt danach neu. Gibt zurück, ob es
 * geklappt hat.
 */
export async function absenden(
	aktion: string,
	felder: Record<string, string>,
	was?: string,
	/** Andere Seite als die jetzige, etwa `/rezepte/<id>`. */
	pfad = ''
): Promise<boolean> {
	if (offline()) {
		keine_verbindung(was);
		return false;
	}
	const daten = new FormData();
	for (const [k, v] of Object.entries(felder)) daten.set(k, v);
	try {
		const antwort = await fetch(`${pfad ? mit_basis(pfad) : ''}?/${aktion}`, {
			method: 'POST',
			body: daten,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const ergebnis = deserialize(await antwort.text());
		if (ergebnis.type !== 'success') {
			hinweis_zeigen({ text: 'Das hat nicht geklappt.' });
			return false;
		}
	} catch (fehler) {
		if (am_netz(fehler)) keine_verbindung(was);
		else hinweis_zeigen({ text: 'Das hat nicht geklappt.' });
		return false;
	}
	await neu_laden();
	return true;
}
