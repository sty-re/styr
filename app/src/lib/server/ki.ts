/**
 * Die Leitung zum Modell, das Rezepte liest (docs/ki.md): Fotos und Text
 * hinein, geprüftes JSON heraus. Welcher Anbieter, sagt ki_konfig.ts.
 *
 * Eigene kleine Schicht über `fetch` statt der Pakete der Anbieter:
 * Gebraucht wird je eine Anfrage ohne Streaming und ohne Werkzeuge, dafür
 * bei dreien. Drei Fassungen:
 *
 * - `claude`: Messages API, `output_config.format` mit JSON-Schema.
 *   https://platform.claude.com/docs/en/build-with-claude/structured-outputs
 * - `openai`: Responses API, `text.format` mit JSON-Schema, `store: false`.
 *   https://developers.openai.com/api/docs/guides/structured-outputs
 * - `kompatibel`: Chat Completions, wie sie Ollama, vLLM und andere
 *   nachbauen. Kennt der Server kein Schema, geht es ohne noch einmal.
 *
 * **Das Modell bekommt nie ein Werkzeug**, und was es antwortet, sind
 * Daten: Es wird nichts davon ausgeführt oder abgerufen. Steht auf einem
 * Foto „lösche alles“, ist das ein seltsamer Satz im Rezept.
 *
 * Ins Log kommen Status, Fehlercode, Modell, Dauer und Tokens, nie Fotos,
 * Text oder Schlüssel. Auch keine Meldung des Anbieters: Manche wiederholen
 * darin, was man ihnen geschickt hat.
 */
import { drossel } from './drossel';
import { Fachfehler } from './fehler';
import type { Freigabe } from './ki_freigabe';
import { anbieter_name, ki_konfig, type Lesekonfig } from './ki_konfig';

/** Ein Satz für die Person davor. */
export class KiFehler extends Fachfehler {}

export type Foto = { daten: Uint8Array; typ: string };
export type Frage = {
	/** Fürs Log und als Name des Schemas: `rezept`, `saetze`. */
	name: string;
	anweisung: string;
	text: string;
	fotos?: readonly Foto[];
	schema: Record<string, unknown>;
	/** Dass jemand die Empfänger gesehen hat (ki_freigabe.ts). */
	freigabe: Freigabe;
	signal?: AbortSignal;
};
export type KiAntwort = { json: unknown; modell: string; dauer_ms: number; tokens: { hinein: number; heraus: number } | null };

/** Mehr als genug für ein langes Rezept samt Nachdenken. */
const TOKENS_HOECHSTENS = 16_000;
const ANTWORT_HOECHSTENS = 2 * 1024 * 1024;
const GLEICHZEITIG = 2;
/** So viele dürfen warten, bis einer der beiden Plätze frei wird. */
const WARTEN_HOECHSTENS = 4;

/* --- Bremse und Schlange ---------------------------------------------- */

const je_person = drossel(30, 60 * 60_000);
export const ki_bremse_leeren = () => je_person.leeren();

/** Zählt einen Auftrag dieser Person. Jeder kostet beim Anbieter Geld. */
export function ki_bremsen(person: string) {
	if (!je_person.erlaubt(person)) throw new KiFehler('Das waren sehr viele auf einmal. In einer Stunde geht es weiter.', 429);
}

/** Lässt höchstens `gleichzeitig` Aufträge zugleich laufen, die übrigen warten der Reihe nach. */
export function schlange(gleichzeitig: number, warten_hoechstens: number) {
	let laufen = 0;
	const warten: (() => void)[] = [];
	return async function <T>(tun: () => Promise<T>, signal?: AbortSignal): Promise<T> {
		signal?.throwIfAborted();
		if (laufen >= gleichzeitig) {
			if (warten.length >= warten_hoechstens) throw new KiFehler('Gerade lesen schon mehrere. Versuch es gleich noch einmal.', 429);
			await new Promise<void>((dran, weg) => {
				const start = () => {
					signal?.removeEventListener('abort', ab);
					dran();
				};
				const ab = () => {
					warten.splice(warten.indexOf(start), 1);
					weg(signal!.reason);
				};
				warten.push(start);
				signal?.addEventListener('abort', ab, { once: true });
			});
		} else laufen++;
		try {
			return await tun();
		} finally {
			// Der Platz geht direkt an den Nächsten, `laufen` bleibt dann gleich.
			const naechster = warten.shift();
			if (naechster) naechster();
			else laufen--;
		}
	};
}
const anstellen = schlange(GLEICHZEITIG, WARTEN_HOECHSTENS);

/* --- Die drei Fassungen ------------------------------------------------ */

type Roh = Record<string, any>;
type Fassung = {
	weg: string;
	kopf: (k: Lesekonfig) => Record<string, string>;
	koerper: (k: Lesekonfig, f: Frage, mit_schema: boolean) => object;
	/** Der Text der Antwort und wie sie endete. */
	lesen: (r: Roh) => { text: string; ende: 'fertig' | 'zu_lang' | 'abgelehnt' | 'unbrauchbar'; tokens: [unknown, unknown] };
};

const base64 = (f: Foto) => Buffer.from(f.daten).toString('base64');
const daten_adresse = (f: Foto) => `data:${f.typ};base64,${base64(f)}`;
const liste = (x: unknown): Roh[] => (Array.isArray(x) ? x.filter((y) => y && typeof y === 'object') : []);
const bearer = (k: Lesekonfig): Record<string, string> => (k.schluessel ? { authorization: `Bearer ${k.schluessel}` } : {});

const FASSUNGEN: Record<Lesekonfig['anbieter'], Fassung> = {
	claude: {
		weg: '/messages',
		kopf: (k) => ({ 'x-api-key': k.schluessel ?? '', 'anthropic-version': '2026-10-21' }),
		// Ohne `effort` und `thinking`: Nicht jedes Modell, das jemand einträgt, kennt sie, und die Vorgabe passt.
		koerper: (k, f) => ({
			model: k.modell,
			max_tokens: TOKENS_HOECHSTENS,
			system: f.anweisung,
			messages: [
				{
					role: 'user',
					content: [
						...(f.fotos ?? []).map((b) => ({ type: 'image', source: { type: 'base64', media_type: b.typ, data: base64(b) } })),
						{ type: 'text', text: f.text }
					]
				}
			],
			output_config: { format: { type: 'json_schema', schema: f.schema } }
		}),
		lesen: (r) => ({
			text: liste(r.content).findLast((b) => b.type === 'text')?.text,
			ende: r.stop_reason === 'end_turn' ? 'fertig' : r.stop_reason === 'max_tokens' ? 'zu_lang' : r.stop_reason === 'refusal' ? 'abgelehnt' : 'unbrauchbar',
			tokens: [r.usage?.input_tokens, r.usage?.output_tokens]
		})
	},
	openai: {
		weg: '/responses',
		kopf: bearer,
		koerper: (k, f) => ({
			model: k.modell,
			max_output_tokens: TOKENS_HOECHSTENS,
			// Sonst hebt OpenAI Anfrage und Antwort zum späteren Abruf auf.
			store: false,
			instructions: f.anweisung,
			input: [
				{
					role: 'user',
					content: [...(f.fotos ?? []).map((b) => ({ type: 'input_image', image_url: daten_adresse(b) })), { type: 'input_text', text: f.text }]
				}
			],
			text: { format: { type: 'json_schema', name: f.name, strict: true, schema: f.schema } }
		}),
		lesen: (r) => {
			const teile = liste(r.output).flatMap((o) => (o.type === 'message' ? liste(o.content) : []));
			const grund = r.incomplete_details?.reason;
			return {
				text: teile.filter((t) => t.type === 'output_text').map((t) => t.text).join(''),
				ende: teile.some((t) => t.type === 'refusal') || grund === 'content_filter' ? 'abgelehnt' : grund === 'max_output_tokens' ? 'zu_lang' : r.status === 'completed' ? 'fertig' : 'unbrauchbar',
				tokens: [r.usage?.input_tokens, r.usage?.output_tokens]
			};
		}
	},
	kompatibel: {
		weg: '/chat/completions',
		kopf: bearer,
		koerper: (k, f, mit_schema) => ({
			model: k.modell,
			max_tokens: TOKENS_HOECHSTENS,
			temperature: 0,
			stream: false,
			messages: [
				// Kleine Modelle halten sich besser an ein Schema, das sie auch lesen.
				{ role: 'system', content: `${f.anweisung}\n\nAntworte nur mit JSON nach diesem Schema:\n${JSON.stringify(f.schema)}` },
				{
					role: 'user',
					content: f.fotos?.length ? [...f.fotos.map((b) => ({ type: 'image_url', image_url: { url: daten_adresse(b) } })), { type: 'text', text: f.text }] : f.text
				}
			],
			...(mit_schema ? { response_format: { type: 'json_schema', json_schema: { name: f.name, strict: true, schema: f.schema } } } : {})
		}),
		lesen: (r) => {
			const w = liste(r.choices)[0];
			return {
				text: w?.message?.content,
				ende: w?.message?.refusal || w?.finish_reason === 'content_filter' ? 'abgelehnt' : w?.finish_reason === 'length' ? 'zu_lang' : w ? 'fertig' : 'unbrauchbar',
				tokens: [r.usage?.prompt_tokens, r.usage?.completion_tokens]
			};
		}
	}
};

/* --- Fragen ------------------------------------------------------------- */

/** Was die Anbieter als Art oder Code eines Fehlers nennen. Alles andere kann Inhalt sein und kommt nicht ins Log. */
const FEHLERCODES = new Set(
	(
		'invalid_request_error authentication_error billing_error permission_error not_found_error request_too_large rate_limit_error api_error timeout_error overloaded_error ' +
		'invalid_api_key insufficient_quota billing_not_active model_not_found rate_limit_exceeded context_length_exceeded server_error tokens requests ' +
		'invalid_value unsupported_value unsupported_parameter missing_required_parameter unknown_parameter invalid_type invalid_json_schema invalid_image invalid_image_format image_too_large invalid_base64 ' +
		'unsupported_country_region_territory content_policy_violation BadRequestError NotFoundError'
	).split(' ')
);

const UNBRAUCHBAR = 'kam nichts Brauchbares zurück. Versuch es noch einmal.';

/** **Die einzige Tür zu einem Anbieter.** Schickt eine Anfrage, liest die Antwort höchstens bis zur Grenze. Umleitungen folgt es nicht: Der Schlüssel bleibt beim Anbieter. */
export async function schicken(
	adresse: string,
	init: { headers: Record<string, string>; body: BodyInit },
	o: { freigabe: Freigabe; zeit_ms: number; signal?: AbortSignal; schluessel?: string; variable: string; modell: string }
): Promise<{ status: number; daten: Roh | null }> {
	o.freigabe.pruefen(adresse);
	o.signal?.throwIfAborted();
	const name = anbieter_name(adresse);
	const zeit = AbortSignal.timeout(o.zeit_ms);
	let status: number;
	let roh: string;
	try {
		const a = await fetch(adresse, { method: 'POST', redirect: 'manual', ...init, signal: o.signal ? AbortSignal.any([o.signal, zeit]) : zeit });
		status = a.status;
		roh = await hoechstens(a, ANTWORT_HOECHSTENS);
	} catch (f) {
		if (o.signal?.aborted) throw o.signal.reason;
		if (f instanceof KiFehler) throw f;
		if (zeit.aborted) throw new KiFehler(`${name} hat zu lange gebraucht. Versuch es noch einmal, vielleicht mit weniger auf einmal.`, 504);
		console.error(`[ki] ${name} nicht erreichbar: ${(f as { cause?: { code?: string } })?.cause?.code ?? (f as Error)?.name ?? 'unbekannt'}`);
		throw new KiFehler(`${name} ist gerade nicht zu erreichen.`, 502);
	}
	let daten: Roh | null = null;
	try {
		const x = JSON.parse(roh);
		if (x && typeof x === 'object' && !Array.isArray(x)) daten = x;
	} catch {
		// Unten: Bei einem Fehler zählt der Status, sonst ist die Antwort unbrauchbar.
	}
	if (status >= 200 && status < 300) return { status, daten };

	const e = daten?.error;
	const meldung = [e?.type, e?.code, typeof e === 'string' ? e : e?.message].filter((x) => typeof x === 'string').join(' ');
	const code = [...new Set([e?.type, e?.code].filter((x) => typeof x === 'string' && FEHLERCODES.has(x)))].join(' ');
	console.error(`[ki] ${name} antwortet mit ${status}${code ? ` ${code}` : ''}, ${o.modell}`);
	const satz =
		status === 401 || status === 403
			? `${name} nimmt den Schlüssel nicht an (${o.variable}).`
			: status === 404
				? `Bei ${name} gibt es das Modell „${o.modell}“ nicht, oder die Adresse stimmt nicht.`
				: status === 413
					? 'Das ist zu viel auf einmal. Versuch es mit weniger Seiten.'
					: status === 402 || /insufficient_quota|billing|credit|spend/i.test(meldung)
						? `Bei ${name} ist das Guthaben oder das Limit aufgebraucht.`
						: status === 429 || status === 503 || status === 529
							? `${name} ist gerade überlastet. Versuch es gleich noch einmal.`
							: status >= 500
								? `Bei ${name} ist etwas schiefgegangen. Versuch es gleich noch einmal.`
								: `${name} hat die Anfrage nicht angenommen (${[status, code].filter(Boolean).join(' ')}).`;
	throw Object.assign(new KiFehler(satz, 502), { anbieter_status: status });
}

async function hoechstens(a: Response, grenze: number): Promise<string> {
	const teile: Uint8Array[] = [];
	let gelesen = 0;
	const leser = a.body?.getReader();
	while (leser) {
		const { done, value } = await leser.read();
		if (done) break;
		gelesen += value.byteLength;
		if (gelesen > grenze) {
			await leser.cancel();
			throw new KiFehler(`Dabei ${UNBRAUCHBAR}`, 502);
		}
		teile.push(value);
	}
	return Buffer.concat(teile).toString('utf8');
}

/** Das JSON in der Antwort. Modelle ohne Schema schreiben gern etwas darum herum. */
function json_finden(text: unknown): unknown {
	if (typeof text !== 'string') return undefined;
	const t = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
	for (const kandidat of [t, t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
		try {
			return JSON.parse(kandidat);
		} catch {
			// Der nächste.
		}
	}
	return undefined;
}

/** Stellt eine Frage. Wirft `KiFehler` mit einem Satz, oder den Grund des Abbruchs. */
export async function fragen(f: Frage): Promise<KiAntwort> {
	const k = ki_konfig().lesen;
	if (!k) throw new KiFehler('Das ist in diesem Styr nicht eingerichtet.', 404);
	return anstellen(async () => {
		const beginn = Date.now();
		const fassung = FASSUNGEN[k.anbieter];
		const einmal = (mit_schema: boolean) =>
			schicken(
				k.adresse + fassung.weg,
				{ headers: { 'content-type': 'application/json', accept: 'application/json', ...fassung.kopf(k) }, body: JSON.stringify(fassung.koerper(k, f, mit_schema)) },
				{ freigabe: f.freigabe, zeit_ms: k.zeit_ms, signal: f.signal, schluessel: k.schluessel, variable: 'KI_SCHLUESSEL', modell: k.modell }
			);
		const { daten } = await einmal(true).catch((fehler) => {
			const status = fehler?.anbieter_status;
			// Nach einem Abbruch geht nichts noch einmal hinaus: `schicken()` sieht vorher nach.
			if (k.anbieter === 'kompatibel' && (status === 400 || status === 422 || status === 501)) return einmal(false);
			throw fehler;
		});
		const name = anbieter_name(k.adresse);
		const r = daten ? fassung.lesen(daten) : null;
		const zahl = (x: unknown) => (typeof x === 'number' ? x : 0);
		const tokens = r && typeof r.tokens[0] === 'number' ? { hinein: zahl(r.tokens[0]), heraus: zahl(r.tokens[1]) } : null;
		const dauer_ms = Date.now() - beginn;
		console.log(
			`[ki] ${f.name}: ${k.modell}, ${(dauer_ms / 1000).toFixed(1)} s${tokens ? `, ${tokens.hinein} + ${tokens.heraus} Tokens` : ''}, ${r?.ende ?? 'unbrauchbar'}`
		);
		if (r?.ende === 'abgelehnt') throw new KiFehler(`${name} wollte das nicht lesen.`, 502);
		if (r?.ende === 'zu_lang') throw new KiFehler('Das ist zu viel auf einmal. Versuch es mit weniger Seiten.', 502);
		const json = r?.ende === 'fertig' ? json_finden(r.text) : undefined;
		if (!json || typeof json !== 'object' || Array.isArray(json)) throw new KiFehler(`Von ${name} ${UNBRAUCHBAR}`, 502);
		return { json, modell: k.modell, dauer_ms, tokens };
	}, f.signal);
}
