/** Bilder und Aufnahmen: erkannt an den ersten Bytes, wie es auch der Server tut. */
import { Abbruch, AUFRUF } from './fehler.mjs';

export const BILD_HOECHSTENS = 3 * 1024 * 1024;
/** Als base64 passt mehr nicht in eine Anfrage (BODY_SIZE_LIMIT, 10M). */
export const TON_HOECHSTENS = 7 * 1024 * 1024;
export const FIRMWARE_HOECHSTENS = 4 * 1024 * 1024;
const ANFAENGE = [
	[0xff, 0xd8, 0xff],
	[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
	[0x47, 0x49, 0x46, 0x38]
];

const ist_bild = (b) =>
	ANFAENGE.some((a) => a.every((x, i) => b[i] === x)) ||
	(b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP');

/** Firmware der Küchenwaage: ein Abbild für den ESP32 beginnt mit 0xE9. */
export function firmware_als_base64(bytes, woher) {
	if (bytes[0] !== 0xe9 || bytes.length > FIRMWARE_HOECHSTENS) throw new Abbruch(`${woher} ist keine Firmware für die Waage (.bin, höchstens 4 MB).`, AUFRUF);
	return bytes.toString('base64');
}

/** Eine Tonaufnahme: WebM, M4A, Ogg, WAV, FLAC oder MP3. */
export function ton_als_base64(bytes, woher) {
	const text = (von, bis) => bytes.subarray(von, bis).toString('latin1');
	// HEIC und AVIF stecken im selben Behälter wie M4A.
	const bild = /^(?:he[iv][a-z]|mi[af][0-9a-z]|msf1|avi[fso]|jp[2xm] |crx )/.test(text(8, 12));
	const ist_ton =
		bytes.subarray(0, 4).toString('hex') === '1a45dfa3' ||
		(text(4, 8) === 'ftyp' && !bild) ||
		['OggS', 'fLaC'].includes(text(0, 4)) ||
		(text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') ||
		text(0, 3) === 'ID3' ||
		(bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
	if (!ist_ton) throw new Abbruch(`${woher === '-' ? 'Die Standardeingabe' : woher} ist keine Tonaufnahme (M4A, MP3, WebM, Ogg, WAV oder FLAC).`, AUFRUF);
	if (bytes.length > TON_HOECHSTENS) throw new Abbruch(`${woher === '-' ? 'Die Aufnahme' : woher} ist zu groß (höchstens 7 MB).`, AUFRUF);
	return bytes.toString('base64');
}

/** Was kein Bild ist, verlässt den Rechner nicht. */
export function bild_als_base64(bytes, woher) {
	if (!ist_bild(bytes)) throw new Abbruch(`${woher === '-' ? 'Die Standardeingabe' : woher} ist kein Bild (JPEG, PNG, WebP oder GIF).`, AUFRUF);
	if (bytes.length > BILD_HOECHSTENS) throw new Abbruch(`${woher === '-' ? 'Das Bild' : woher} ist zu groß (höchstens 3 MB).`, AUFRUF);
	return bytes.toString('base64');
}
