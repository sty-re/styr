/**
 * Gesprochenes aufschreiben (docs/ki.md): eine Aufnahme hinein, Text
 * heraus, über `/audio/transcriptions`, wie es OpenAI und die eigenen
 * Whisper-Server anbieten. Was aus dem Text wird, entscheidet der Aufrufer.
 * Die Aufnahme behält Styr nicht.
 *
 * https://developers.openai.com/api/docs/guides/speech-to-text
 */
import { drossel } from './drossel';
import { KiFehler, schicken, schlange } from './ki';
import type { Freigabe } from './ki_freigabe';
import { anbieter_name, ki_konfig } from './ki_konfig';

/** Reicht für fünf Minuten vom Telefon. Als base64 (Befehle) bleibt es unter den 10 MB je Anfrage. */
export const AUFNAHME_HOECHSTGROESSE = 7 * 1024 * 1024;
const TEXT_HOECHSTENS = 20_000;

const je_person = drossel(120, 60 * 60_000);
const anstellen = schlange(2, 4);
export const sprache_bremse_leeren = () => je_person.leeren();
export function sprache_bremsen(person: string) {
	if (!je_person.erlaubt(person)) throw new KiFehler('Das waren sehr viele Aufnahmen. In einer Stunde geht es weiter.', 429);
}

/** HEIC, AVIF und Verwandte stecken im selben Behälter wie M4A und nennen sich gleich danach. */
const BILD_IM_BEHAELTER = /^(?:he[iv][a-z]|mi[af][0-9a-z]|msf1|avi[fso]|jp[2xm] |crx )/;

/** Endung und Typ aus den ersten Bytes. Der Server am anderen Ende richtet sich nach der Endung. */
export function tonart(d: Uint8Array): { endung: string; typ: string } | null {
	const text = (von: number, bis: number) => String.fromCharCode(...d.subarray(von, bis));
	if (d[0] === 0x1a && d[1] === 0x45 && d[2] === 0xdf && d[3] === 0xa3) return { endung: 'webm', typ: 'audio/webm' };
	if (text(4, 8) === 'ftyp') return BILD_IM_BEHAELTER.test(text(8, 12)) ? null : { endung: 'm4a', typ: 'audio/mp4' };
	if (text(0, 4) === 'OggS') return { endung: 'ogg', typ: 'audio/ogg' };
	if (text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') return { endung: 'wav', typ: 'audio/wav' };
	if (text(0, 4) === 'fLaC') return { endung: 'flac', typ: 'audio/flac' };
	if (text(0, 3) === 'ID3' || (d[0] === 0xff && (d[1] & 0xe0) === 0xe0)) return { endung: 'mp3', typ: 'audio/mpeg' };
	return null;
}

export async function verstehen(aufnahme: Uint8Array, freigabe: Freigabe, signal?: AbortSignal): Promise<{ text: string; dauer_ms: number }> {
	const k = ki_konfig().sprache;
	if (!k) throw new KiFehler('Das ist in diesem Styr nicht eingerichtet.', 404);
	if (aufnahme.byteLength === 0) throw new KiFehler('Die Aufnahme ist leer.', 400);
	if (aufnahme.byteLength > AUFNAHME_HOECHSTGROESSE) throw new KiFehler('Die Aufnahme ist zu lang.', 413);
	const art = tonart(aufnahme);
	if (!art) throw new KiFehler('Das ist keine Tonaufnahme, die Styr kennt (WebM, M4A, MP3, Ogg, WAV oder FLAC).', 415);
	return anstellen(async () => {
		const beginn = Date.now();
		const form = new FormData();
		form.set('model', k.modell);
		form.set('file', new Blob([aufnahme as Uint8Array<ArrayBuffer>], { type: art.typ }), `aufnahme.${art.endung}`);
		// gpt-transcribe kennt nur noch die Mehrzahl, alle anderen die Einzahl. Beides zusammen lehnt OpenAI ab.
		if (/^gpt-(?:live-)?transcribe/.test(k.modell)) form.append('languages[]', 'de');
		else form.set('language', 'de');
		form.set('prompt', 'Jemand spricht ein Kochrezept: 800 g Tomaten, 2 EL Öl, 45 Minuten bei 180 °C.');
		const { daten } = await schicken(
			`${k.adresse}/audio/transcriptions`,
			{ headers: { accept: 'application/json', ...(k.schluessel ? { authorization: `Bearer ${k.schluessel}` } : {}) }, body: form },
			{ freigabe, zeit_ms: k.zeit_ms, signal, schluessel: k.schluessel, variable: 'KI_SPRACHE_SCHLUESSEL', modell: k.modell }
		);
		const dauer_ms = Date.now() - beginn;
		console.log(`[ki] sprache: ${k.modell}, ${(dauer_ms / 1000).toFixed(1)} s`);
		if (typeof daten?.text !== 'string') throw new KiFehler(`Von ${anbieter_name(k.adresse)} kam nichts Brauchbares zurück. Versuch es noch einmal.`, 502);
		const text = daten.text.replace(/\s+/g, ' ').trim().slice(0, TEXT_HOECHSTENS);
		if (!text) throw new KiFehler('Darauf war nichts zu verstehen.', 422);
		return { text, dauer_ms };
	}, signal);
}
