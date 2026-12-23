/**
 * Wer Rezepte liest und wer Gesprochenes aufschreibt, aus den
 * Umgebungsvariablen (src/env.ts) zusammengesetzt und geprüft. Beides ist
 * freiwillig und hängt nicht zusammen. Ist es nicht eingerichtet, ist
 * davon nirgends etwas zu sehen.
 *
 * Halb Eingerichtetes bricht den Start ab (hooks.server.ts › init), mit
 * einem Satz, was fehlt.
 */
import { lookup } from 'node:dns/promises';
import {
	KI_ADRESSE,
	KI_ANBIETER,
	KI_MODELL,
	KI_SCHLUESSEL,
	KI_SPRACHE_ADRESSE,
	KI_SPRACHE_MODELL,
	KI_SPRACHE_SCHLUESSEL
} from '$app/env/private';
import { isIP } from 'node:net';
import { privat } from './abruf';

export type Lesekonfig = {
	anbieter: 'claude' | 'openai' | 'kompatibel';
	/** Bis vor `/messages`, `/responses` oder `/chat/completions`, ohne Schrägstrich am Ende. */
	adresse: string;
	modell: string;
	schluessel?: string;
	/** So lange darf eine Antwort dauern. Ein Modell auf eigener Hardware ist langsamer. */
	zeit_ms: number;
};
export type Sprachkonfig = { adresse: string; modell: string; schluessel?: string; zeit_ms: number };
export type KiKonfig = { lesen: Lesekonfig | null; sprache: Sprachkonfig | null };

export type KiWerte = {
	KI_ANBIETER?: 'aus' | Lesekonfig['anbieter'];
	KI_SCHLUESSEL?: string;
	KI_MODELL?: string;
	KI_ADRESSE?: string;
	KI_SPRACHE_ADRESSE?: string;
	KI_SPRACHE_MODELL?: string;
	KI_SPRACHE_SCHLUESSEL?: string;
};

const OPENAI = 'https://api.openai.com/v1';
const FEST = { claude: 'https://api.anthropic.com/v1', openai: OPENAI } as const;
const MODELL = { claude: 'claude-opus-5-6', openai: 'gpt-6.1-terra', kompatibel: 'qwen3-vl:8b' } as const;
const ZEIT_MS = { claude: 150_000, openai: 150_000, kompatibel: 290_000 } as const;
const SPRACHE_ZEIT_MS = 90_000;

/** Ohne Pfad ist `/v1` gemeint: So steht es bei Ollama und jedem anderen, der sich an OpenAI hält. */
function adresse_richten(a: string): string {
	const url = new URL(a);
	return `${url.origin}${url.pathname === '/' ? '/v1' : url.pathname.replace(/\/+$/, '')}`;
}
const ist_openai = (adresse: string) => new URL(adresse).hostname === new URL(OPENAI).hostname;

/** Setzt die Konfiguration aus geprüften Einzelwerten zusammen. Wirft mit einer Anleitung. */
export function ki_bilden(w: KiWerte): KiKonfig {
	const anbieter = w.KI_ANBIETER ?? 'aus';
	// Wer `aus` hinschreibt, darf den Rest stehen lassen. Fehlt die Zeile, wurde sie vergessen.
	if (!w.KI_ANBIETER) {
		const [da] = Object.entries({ KI_ADRESSE: w.KI_ADRESSE, KI_SCHLUESSEL: w.KI_SCHLUESSEL, KI_MODELL: w.KI_MODELL }).flatMap(([name, wert]) => (wert ? [name] : []));
		if (da) throw new Error(`${da} ist gesetzt, aber KI_ANBIETER fehlt. "claude", "openai" oder "kompatibel" eintragen, oder "aus".`);
	}
	let lesen: Lesekonfig | null = null;
	if (anbieter !== 'aus') {
		if (anbieter !== 'kompatibel' && !w.KI_SCHLUESSEL) throw new Error(`KI_ANBIETER=${anbieter} braucht KI_SCHLUESSEL. Den Schlüssel eintragen oder KI_ANBIETER=aus setzen.`);
		if (anbieter !== 'kompatibel' && w.KI_ADRESSE) throw new Error(`KI_ADRESSE gilt nur mit KI_ANBIETER=kompatibel, nicht mit "${anbieter}". Eins von beiden ändern.`);
		if (anbieter === 'kompatibel' && !w.KI_ADRESSE) throw new Error('KI_ANBIETER=kompatibel braucht KI_ADRESSE, z. B. http://ollama:11434/v1.');
		lesen = {
			anbieter,
			adresse: anbieter === 'kompatibel' ? adresse_richten(w.KI_ADRESSE!) : FEST[anbieter],
			modell: w.KI_MODELL || MODELL[anbieter],
			schluessel: w.KI_SCHLUESSEL || undefined,
			zeit_ms: ZEIT_MS[anbieter]
		};
	}
	let sprache: Sprachkonfig | null = null;
	if (w.KI_SPRACHE_ADRESSE) {
		const adresse = adresse_richten(w.KI_SPRACHE_ADRESSE);
		const bei_openai = ist_openai(adresse);
		const schluessel = w.KI_SPRACHE_SCHLUESSEL || (bei_openai && anbieter === 'openai' ? w.KI_SCHLUESSEL : undefined);
		if (bei_openai && !schluessel) throw new Error('KI_SPRACHE_ADRESSE zeigt auf OpenAI, dafür fehlt KI_SPRACHE_SCHLUESSEL.');
		sprache = { adresse, modell: w.KI_SPRACHE_MODELL || (bei_openai ? 'gpt-transcribe' : 'whisper-1'), schluessel, zeit_ms: SPRACHE_ZEIT_MS };
	} else if (w.KI_SPRACHE_MODELL || w.KI_SPRACHE_SCHLUESSEL) {
		throw new Error('KI_SPRACHE_ADRESSE fehlt, z. B. https://api.openai.com/v1. Ohne sie gibt es kein Mikrofon; dann auch KI_SPRACHE_MODELL und KI_SPRACHE_SCHLUESSEL leer lassen.');
	}
	return { lesen, sprache };
}

let aktuell: KiKonfig | undefined;

export function ki_konfig(): KiKonfig {
	aktuell ??= ki_bilden({ KI_ANBIETER, KI_SCHLUESSEL, KI_MODELL, KI_ADRESSE, KI_SPRACHE_ADRESSE, KI_SPRACHE_MODELL, KI_SPRACHE_SCHLUESSEL });
	return aktuell;
}
export const lesen_an = () => ki_konfig().lesen !== null;
export const sprache_an = () => ki_konfig().sprache !== null;

/** Für Tests: eine andere Konfiguration setzen, `undefined` nimmt wieder die der Umgebung. */
export function ki_setzen(k: KiKonfig | undefined) {
	aktuell = k;
}

const host = (adresse: string) => new URL(adresse).host;

/** Fürs Log beim Start, ohne Schlüssel. null: nichts eingerichtet. */
export function ki_beschreiben(): string | null {
	const { lesen, sprache } = ki_konfig();
	const teile = [lesen && `Rezepte liest ${lesen.modell} bei ${host(lesen.adresse)}`, sprache && `Gesprochenes schreibt ${sprache.modell} bei ${host(sprache.adresse)} auf`].filter(Boolean);
	return teile.length > 0 ? `${teile.join(', ')}.` : null;
}

/** Wie der Anbieter in einem Fehlersatz heißt. */
export const anbieter_name = (adresse: string): string =>
	host(adresse) === host(FEST.claude) ? 'Anthropic' : ist_openai(adresse) ? 'OpenAI' : host(adresse);

const NACHSCHLAGEN_MS = 5 * 60_000;
const nachgeschlagen = new Map<string, { wann: number; eigenes: boolean }>();

/**
 * Wohin die Daten gehen, für den Satz beim ersten Mal: der Name des
 * Anbieters, oder null, wenn der Server im eigenen Netz steht. Das gilt nur,
 * wenn **alle** Adressen, zu denen der Name führt, privat sind. Lässt es sich
 * nicht feststellen, steht der Name da.
 */
export async function wohin(adresse: string, nachschlagen: typeof lookup = lookup): Promise<string | null> {
	const name = anbieter_name(adresse);
	if (name === 'Anthropic' || name === 'OpenAI') return name;
	const rechner = new URL(adresse).hostname.replace(/^\[|\]$/g, '');
	if (isIP(rechner)) return privat(rechner) ? null : name;
	const gemerkt = nachschlagen === lookup ? nachgeschlagen.get(rechner) : undefined;
	if (gemerkt && Date.now() - gemerkt.wann < NACHSCHLAGEN_MS) return gemerkt.eigenes ? null : name;
	// Die Seite wartet darauf: Antwortet das DNS nicht, steht der Name da.
	const spaeter = new Promise<never[]>((f) => setTimeout(f, 1500, []).unref());
	const adressen = await Promise.race([nachschlagen(rechner, { all: true }).catch(() => []), spaeter]);
	const eigenes = adressen.length > 0 && adressen.every((a) => privat(a.address));
	if (nachschlagen === lookup) nachgeschlagen.set(rechner, { wann: Date.now(), eigenes });
	return eigenes ? null : name;
}
