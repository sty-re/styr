/**
 * Ohne Netz bleibt Styr stehen (2026-12-04, aus der Torterei). Im Laden
 * ist der Empfang oft schlecht. Ohne diese Prüfung lädt SvelteKit nach
 * einem gescheiterten Nachladen die ganze Seite neu – und das iPhone
 * zeigt die Fehlerseite von Safari statt der Einkaufsliste.
 *
 * Seit 2026-12-27 gilt dasselbe, wenn Styr selbst kurz weg ist und der
 * Proxy davor mit 502 antwortet, etwa beim Einspielen: Aktionen gehen durch
 * `aktion_rufen()`, das die beiden auseinanderhält, und nachgeladen wird
 * über lib/still.ts, an dem keine Seite verloren geht.
 */
import type { SubmitFunction } from '$app/forms';
import { deserialize } from '$app/forms';
import { page } from '$app/state';
import { hinweis_zeigen } from './hinweis.svelte';
import { befristen as frist_setzen } from './frist';
import { laden } from './nachlesen';
import { neu_oeffnen } from './neu_oeffnen';
import { ohne_basis, pfad as mit_basis } from './pfad';
import { stelle_halten } from './stelle';
import { neue_id } from './uuid';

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

const NICHT_GEKLAPPT = 'Das hat nicht geklappt.';

/** Für Formulare, die etwas Neues anlegen. */
export const NEU = 'ist noch nicht eingetragen';

/**
 * Nach einer Änderung oder einer Meldung frisch laden. Scheitert es, bleibt
 * die Seite stehen, und Styr holt es nach, sobald es geht. Gibt zurück, ob
 * es jetzt frisch dasteht.
 */
export const neu_laden = (): Promise<boolean> => laden();

/**
 * Scheiterte das an der Verbindung, nicht am Server? `TypeError` wirft
 * `fetch` selbst, `TimeoutError`, wenn die Frist ablief, `netz` setzt
 * `hooks.client.ts` für `use:enhance`.
 */
export const am_netz = (fehler: unknown) =>
	offline() ||
	fehler instanceof TypeError ||
	(fehler as { name?: string } | null)?.name === 'TimeoutError' ||
	(typeof fehler === 'object' && fehler !== null && (fehler as App.Error).netz === true);

/** Der Rückruf nach dem Absenden, wie ihn `use:enhance` erwartet. */
type Nachher = Extract<Awaited<ReturnType<SubmitFunction>>, (...a: never[]) => unknown>;
type Eingang = Parameters<Nachher>[0];

/** Sagt ein Ergebnis mehr, als dass es geklappt hat? Nur dann hat die Seite etwas davon. */
const sagt_etwas = (d: unknown): boolean =>
	typeof d === 'object' && d !== null && Object.entries(d).some(([was, w]) => was !== 'erfolg' && was !== 'geloescht' && w !== null && w !== undefined && w !== false);

type Ergebnisteil = Pick<Eingang, 'result' | 'update'> & { formElement?: HTMLFormElement };
type Wie = { reset?: boolean; navigate?: boolean };

/**
 * Setzt das Ergebnis eines Formulars, ohne nachzuladen. Hat es nichts zu
 * sagen, geht es ohne `update()`: Das nimmt dem Knopf den Fokus. VoiceOver
 * fing nach jedem „+“ wieder oben an, und wer schon im nächsten Feld tippte,
 * schrieb ins Leere (2026-12-27). Gibt zurück, ob es etwas zu sagen gab.
 */
export async function ergebnis_setzen({ result, update, formElement }: Ergebnisteil, { reset = true, navigate }: Wie = {}): Promise<boolean> {
	if (result.type === 'success' && !sagt_etwas(result.data) && !sagt_etwas(page.form)) {
		if (reset) formElement?.reset?.();
		return false;
	}
	await update({ reset, refreshAll: false, ...(navigate === undefined ? {} : { navigate }) });
	return true;
}

/**
 * Statt `update()` nach einem Formular: Es setzt das Ergebnis und lädt dann
 * nach. SvelteKit täte beides selbst, ersetzte aber die ganze Seite, wenn das
 * Nachladen scheitert, obwohl die Änderung längst angekommen ist.
 */
export async function uebernehmen(eingang: Ergebnisteil, wie: Wie = {}): Promise<void> {
	await ergebnis_setzen(eingang, wie);
	if (eingang.result.type === 'success') await neu_laden();
}

/** Lehnt der Server ab, steht der Status nur in `error`. */
export const status_von = (r: Extract<Eingang['result'], { type: 'error' }>): number | undefined => r.status ?? (r.error as { status?: number } | null)?.status;

/**
 * Kam von einem Formular keine brauchbare Antwort? Dann steht unten, was
 * unverändert blieb, und `true` heißt: fertig. Die Seite bleibt, wie sie ist,
 * samt allem, was getippt war. Bei 401 führt der Weg zur Anmeldung.
 */
export function gescheitert(result: Eingang['result'], was?: string, zustand?: string): boolean {
	if (result.type !== 'error') return false;
	const status = status_von(result);
	if (am_netz(result.error)) keine_verbindung(was, zustand);
	else if (status === 401) zur_anmeldung();
	else hinweis_zeigen({ text: NICHT_GEKLAPPT });
	return true;
}

/** Hat die Seite keinen Platz für den Satz des Servers, steht er unten. `true` heißt auch hier: fertig. */
export function unten_zeigen(result: Eingang['result']): boolean {
	if (result.type !== 'failure') return false;
	const { fehler } = (result.data ?? {}) as { fehler?: unknown };
	hinweis_zeigen({ text: typeof fehler === 'string' ? fehler : NICHT_GEKLAPPT });
	return true;
}

/** Wohin der Server zuletzt jemanden schickte, den er nicht (mehr) kennt: zur Anmeldung, eine Scanstation zum Koppeln. */
let anmeldeweg: string | null = null;

/**
 * Die Sitzung ist vorbei. Gleich dorthin, statt die Seite neu zu laden: Bei
 * zähem Netz zeigt der Service Worker sonst die gemerkte Liste, und alles
 * beginnt von vorn. Danach geht es hierher zurück.
 */
export function zur_anmeldung(): void {
	const weg = anmeldeweg ?? mit_basis('/anmelden');
	anmeldeweg = null;
	// Zurück geht es dorthin, wo jemand jetzt ist. Der Server kennt nur die Aktion, die er abgelehnt hat.
	const weiter = weg.endsWith('/anmelden') ? `?weiter=${encodeURIComponent(ohne_basis(location.pathname) + location.search)}` : '';
	if (!neu_oeffnen(weg + weiter)) hinweis_zeigen({ text: NICHT_GEKLAPPT });
}

/** Länger wartet niemand auf eine Antwort. */
const FRIST_MS = 15_000;

/** An einem Fehler steht, ob er von Styr kommt (hooks.server.ts). */
const von_styr = (a: Response) => a.headers.has('x-styr');

/** Hochladen darf länger dauern. Eine Fehlerseite des Proxys ist keine Antwort von Styr. */
export function befristen({ controller, formData }: Pick<Parameters<SubmitFunction>[0], 'controller' | 'formData'>, ms = FRIST_MS): void {
	if ([...formData.values()].some((w) => typeof w !== 'string')) return;
	frist_setzen({ controller }, ms, (a, text) => {
		if (!a.ok && !von_styr(a) && !/^\s*\{/.test(text)) throw new TypeError('Keine Antwort von Styr');
	});
}

/** Was gerade unterwegs ist, je Formular. */
const unterwegs = new WeakMap<HTMLFormElement, Set<string>>();

/**
 * Neues, auf das keine Antwort kam, mit seinem Schlüssel. Vielleicht ist es
 * trotzdem angekommen: Wer dasselbe gleich noch einmal schickt, schickt
 * denselben Schlüssel mit. Er ist die Id der neuen Zeile, damit steht sie nur
 * einmal da. Später ist es wieder etwas Neues.
 */
const unklar = new Map<string, { schluessel: string; um: number }>();
const GLEICH_MS = 2 * 60_000;
function schluessel_fuer(kennung: string): string {
	const da = unklar.get(kennung);
	return da && Math.abs(Date.now() - da.um) < GLEICH_MS ? da.schluessel : neue_id();
}
/** Wieder keine Antwort. Vielleicht kam es erst jetzt an, also zählen die zwei Minuten von hier. */
function unklar_geblieben(schluessel: unknown): { art: 'netz' } {
	for (const v of unklar.values()) if (v.schluessel === schluessel) v.um = Date.now();
	return { art: 'netz' };
}
/** Es ist angekommen. */
function geklaert(schluessel: unknown): void {
	for (const [k, v] of unklar) if (v.schluessel === schluessel) unklar.delete(k);
}

/** Ist die Antwort da, aber die Seite nicht mehr, zu der sie gehört, führte `update()` dorthin zurück. */
export function ohne_zuruecksprung(eingang: Eingang, von: URL): Eingang {
	const { pathname, search } = location;
	if (pathname === von.pathname && search === von.search) return eingang;
	// Andere Woche, gleiche Seite: Das Ergebnis gehört noch hierher.
	if (pathname === von.pathname) return { ...eingang, update: (o) => eingang.update({ ...o, navigate: false }) };
	return { ...eingang, update: async () => {} };
}

type Dazu = {
	/** Vor dem Absenden, etwa um wegzulassen, was niemand geändert hat. */
	vorher?: (daten: FormData) => void;
	/** Statt des Hinweises unten, wenn die Verbindung fehlt, etwa für einen Satz im Blatt. */
	ohne_netz?: () => void;
};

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
 *
 * Legt es etwas Neues an (`zustand` = `NEU`), gilt dasselbe noch einmal
 * abgeschickt nicht, solange die Antwort fehlt: Zweimal getippt stünde es
 * sonst zweimal da (2026-12-27).
 *
 * Wer inzwischen auf eine andere Seite gegangen ist, bleibt dort.
 */
export function netz_sicher(
	was: string | (() => string),
	nachher?: Nachher,
	zustand?: string,
	{ vorher, ohne_netz }: Dazu = {}
): SubmitFunction {
	return (hinaus) => {
		vorher?.(hinaus.formData);
		const laufend = unterwegs.get(hinaus.formElement) ?? new Set<string>();
		const inhalt = JSON.stringify([...hinaus.formData]);
		const kennung = `${hinaus.action.pathname}${hinaus.action.search} ${inhalt}`;
		const von = new URL(location.href);
		let schluessel = '';
		if (zustand === NEU) {
			if (laufend.has(inhalt)) return hinaus.cancel();
			unterwegs.set(hinaus.formElement, laufend.add(inhalt));
			schluessel = schluessel_fuer(kennung);
			hinaus.formData.set('schluessel', schluessel);
			// Rückt gleich ein anderer Vorschlag an diese Stelle, soll der zweite Tipp ihn nicht treffen.
			stelle_halten(hinaus.submitter);
		}
		const gemeint = typeof was === 'function' ? was() : was;
		befristen(hinaus);
		return async (roh) => {
			const eingang = ohne_zuruecksprung(roh, von);
			if (zustand === NEU) {
				if (eingang.result.type === 'error' && am_netz(eingang.result.error)) unklar.set(kennung, { schluessel, um: Date.now() });
				else geklaert(schluessel);
			}
			try {
				if (ohne_netz && location.pathname === von.pathname && eingang.result.type === 'error' && am_netz(eingang.result.error)) return ohne_netz();
				if (gescheitert(eingang.result, gemeint, zustand)) return;
				// Dort, wo der Satz stünde, ist niemand mehr. Oder es liegt an der Adresse (server/ingress.ts › formular_ablehnen), und dafür hat nicht jede Seite einen Platz.
				if ((location.pathname !== von.pathname || (eingang.result as { status?: number }).status === 403) && unten_zeigen(eingang.result)) return;
				if (nachher) await nachher(eingang);
				else await uebernehmen(eingang);
			} finally {
				laufend.delete(inhalt);
			}
		};
	};
}

type Blattantwort = {
	/** Das Blatt schließen oder den Fehler hineinschreiben. Nur, solange es noch offen ist. */
	im_blatt: (eingang: Eingang) => void;
	/** Sagen, was geschehen ist. Auch wer vorher abbricht, erfährt es. Was im Blatt stand, steht in `formData`: Die Felder sind dann vielleicht schon weg oder gehören zum nächsten. */
	melden?: (eingang: Eingang) => void;
};

/**
 * Für Formulare in einem Blatt. Bricht jemand ab, solange die Antwort fehlt, gehört sie nicht mehr
 * ins Blatt: Vielleicht steht dort schon das nächste. Geschehen ist es trotzdem, also wird es
 * gemeldet und nachgeladen. Die Seite bleibt dieselbe, auch wenn die Aktion einer anderen gehört.
 */
export function blatt_sichern(was: string | (() => string), { im_blatt, melden }: Blattantwort, zustand?: string, dazu?: Dazu): SubmitFunction {
	return async (hinaus) => {
		const { formElement: form, submitter } = hinaus;
		if (form.inert) return hinaus.cancel();
		const dialog = form.closest('dialog');
		const feld = form.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
		let vorbei = false;
		const offen = () => !vorbei && form.isConnected && !!dialog?.open;
		const danach = await netz_sicher(was, async (eingang) => {
			const { result, action } = eingang;
			// Auf dem Weg hinaus ist das Blatt `inert` (lib/dialog.ts). Einen Fehler läse dort niemand mehr.
			if (offen() && !(result.type === 'failure' && form.closest('[inert]'))) im_blatt(eingang);
			else unten_zeigen(result);
			if (result.type === 'failure') return;
			if (result.type === 'success') {
				melden?.(eingang);
				// `update()` führte zu der Seite, der die Aktion gehört.
				if (action.pathname !== location.pathname) return void (await neu_laden());
			}
			await uebernehmen(eingang, { reset: false });
		}, zustand, dazu)(hinaus);
		if (!danach) return;
		// Nach dem Absenden kann kein weiterer Buchstabe mehr mit. Abbrechen bleibt erreichbar.
		form.inert = true;
		submitter?.setAttribute('aria-disabled', 'true');
		function freigeben() {
			dialog?.removeEventListener('close', geschlossen);
			dialog?.removeEventListener('neubelegt', geschlossen);
			form.inert = false;
			submitter?.removeAttribute('aria-disabled');
		}
		function geschlossen() {
			vorbei = true;
			freigeben();
		}
		dialog?.addEventListener('close', geschlossen);
		// Fing das nächste Blatt dieses noch auf dem Weg hinaus ab, war es nie zu.
		dialog?.addEventListener('neubelegt', geschlossen);
		return (eingang) => {
			if (!vorbei) freigeben();
			// `inert` hat dem Feld den Fokus genommen. Nach einem Fehler tippt man dort weiter.
			if (eingang.result.type !== 'success' && offen() && document.activeElement === document.body) feld?.focus({ preventScroll: true });
			return danach(eingang);
		};
	};
}

/** Sagt der Seite, solange ein Formular unterwegs ist, damit sie es zeigen kann. */
export const mit_anzeige =
	(zeigen: (unterwegs: boolean) => void, absenden: SubmitFunction): SubmitFunction =>
	async (hinaus) => {
		let abgebrochen = false;
		const danach = await absenden({ ...hinaus, cancel: () => ((abgebrochen = true), hinaus.cancel()) });
		if (abgebrochen) return;
		zeigen(true);
		return async (eingang) => {
			zeigen(false);
			await danach?.(eingang);
		};
	};

/**
 * Was aus einer Aktion wurde. `netz`: Von Styr kam keine Antwort. Meist ist
 * dann nichts geschehen, sicher ist es nicht: Ging nur die Antwort verloren,
 * hat der Server es trotzdem getan. `abgemeldet`: Die Sitzung ist vorbei.
 */
export type Ergebnis<T> = { art: 'ok'; daten: T } | { art: 'nein'; fehler: string | null; status: number } | { art: 'netz' } | { art: 'abgemeldet' };

/** Dahin schickt der Server, wen er nicht (mehr) kennt, eine Scanstation zum Koppeln. */
const ZUR_ANMELDUNG = /\/(anmelden|abgemeldet|einrichten|station\/koppeln)([?#]|$)/;

/**
 * Schickt eine Formular-Aktion ohne Formular ab. `ziel` ist schon die fertige
 * Adresse. Antwortet ein Proxy davor oder das WLAN im Hotel, gilt das als
 * `netz`: Daraus spricht nicht Styr.
 */
export async function aktion_rufen<T = Record<string, unknown>>(
	ziel: string,
	felder: Record<string, string> | FormData,
	{ ms = FRIST_MS, bleibt = false, wer }: { ms?: number; /** Auch zustellen, wenn die Seite inzwischen zugeht. */ bleibt?: boolean; /** Nur für diese Person, sonst `abgemeldet`. */ wer?: string } = {}
): Promise<Ergebnis<T>> {
	let daten: FormData;
	if (felder instanceof FormData) daten = felder;
	else {
		daten = new FormData();
		for (const [k, v] of Object.entries(felder)) daten.set(k, v);
	}
	let antwort: Response;
	let text: string;
	try {
		antwort = await fetch(ziel, {
			method: 'POST',
			body: daten,
			headers: { accept: 'application/json', 'x-sveltekit-action': 'true', ...(wer ? { 'x-styr-person': wer } : {}) },
			keepalive: bleibt,
			signal: AbortSignal.timeout(ms)
		});
		text = await antwort.text();
	} catch {
		return unklar_geblieben(daten.get('schluessel'));
	}
	if (antwort.status === 401) return { art: 'abgemeldet' };
	try {
		const r = deserialize(text) as { type?: string; data?: Record<string, unknown>; location?: string };
		if (r.type === 'success') {
			geklaert(daten.get('schluessel'));
			return { art: 'ok', daten: (r.data ?? {}) as T };
		}
		// Wer nicht mehr angemeldet ist, wird umgeleitet. Führt eine Aktion danach selbst woandershin, ist sie geschehen.
		if (r.type === 'redirect') {
			if (!ZUR_ANMELDUNG.test(r.location ?? '')) return { art: 'ok', daten: {} as T };
			anmeldeweg = r.location!.replace(/[?#].*/, '');
			return { art: 'abgemeldet' };
		}
		if (r.type === 'failure' || r.type === 'error') return { art: 'nein', fehler: typeof r.data?.fehler === 'string' ? r.data.fehler : null, status: antwort.status };
	} catch {
		// Kein JSON von Styr
	}
	// Was Styr nicht selbst gesagt hat, sagt der Proxy davor oder das WLAN im Hotel, auch mit 404.
	return von_styr(antwort) && !antwort.ok ? { art: 'nein', fehler: null, status: antwort.status } : unklar_geblieben(daten.get('schluessel'));
}

/**
 * Wie `absenden`, aber mit dem, was dabei herauskam: die Daten der Aktion oder der Satz, mit dem sie scheiterte. Lädt nichts nach. Hängt die
 * Leitung, gibt sie nach 25 Sekunden auf. So lange dauert es höchstens, wenn dabei zwei Apps einander fragen (lib/server/klopfen.ts).
 * `netz`: Es kam keine Antwort. Geschehen ist es vielleicht trotzdem.
 */
export async function aktion<T = Record<string, unknown>>(ziel: string, felder: Record<string, string>): Promise<{ ok: true; daten: T } | { ok: false; fehler: string; netz: boolean }> {
	const r = await aktion_rufen<T>(mit_basis(ziel), felder, { ms: 25_000 });
	if (r.art === 'ok') return { ok: true, daten: r.daten };
	if (r.art === 'abgemeldet') zur_anmeldung();
	return { ok: false, fehler: r.art === 'nein' ? (r.fehler ?? NICHT_GEKLAPPT) : 'Styr antwortet nicht.', netz: r.art === 'netz' };
}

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
	pfad = '',
	/** Legt es etwas an? Dann steht es auch nach dem zweiten Versuch nur einmal da. */
	{ neu = false }: { neu?: boolean } = {}
): Promise<boolean> {
	const zustand = neu ? NEU : undefined;
	if (offline()) {
		keine_verbindung(was, zustand);
		return false;
	}
	const ziel = `${pfad ? mit_basis(pfad) : ''}?/${aktion}`;
	const kennung = `${ziel} ${JSON.stringify(felder)}`;
	const schluessel = schluessel_fuer(kennung);
	const r = await aktion_rufen(ziel, neu ? { ...felder, schluessel } : felder);
	if (r.art === 'abgemeldet') {
		zur_anmeldung();
		return false;
	}
	if (neu && r.art === 'netz') unklar.set(kennung, { schluessel, um: Date.now() });
	if (r.art === 'netz') keine_verbindung(was, zustand);
	else if (r.art === 'nein') hinweis_zeigen({ text: r.fehler ?? NICHT_GEKLAPPT });
	// Auch dann: Vielleicht kam nur die Antwort nicht an, oder die Zeile gibt es nicht mehr.
	const geladen = neu_laden();
	if (r.art === 'ok') await geladen;
	return r.art === 'ok';
}
