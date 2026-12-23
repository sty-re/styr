/**
 * Die CA des Waagen-Tors (docs/waage.md › Zertifikat).
 *
 * Caddy stellt im Hausnetz ein Zertifikat seiner eigenen CA aus und
 * schickt die Wurzel nicht in der Kette mit. Die Waage holt sie deshalb
 * beim Einrichten unter `/waage/v1/ca`, zeigt ihren Fingerabdruck, und
 * ein Mensch vergleicht ihn mit der Koppelseite in Styr. Beides kommt aus
 * derselben Datei: `WAAGE_CA_DATEI`, schreibgeschützt aus dem
 * Datenordner von Caddy eingebunden.
 *
 * Gelesen wird bei jedem Aufruf: Die Datei ist klein, und eine neue
 * Wurzel gilt so ohne Neustart.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { grund } from './log';

const PEM_MUSTER = /-----BEGIN CERTIFICATE-----\s*([A-Za-z0-9+/=\s]+?)\s*-----END CERTIFICATE-----/;

export type WaagenCa = { pem: string; fingerabdruck: string[] };

/**
 * SHA-256 über die DER-Form, in Großbuchstaben, 16 Gruppen zu vier in
 * vier Zeilen. Genau so zeigt es die Waage (Firmware, kern/vertrauen.c).
 */
export function fingerabdruck(der: Uint8Array): string[] {
	const hex = createHash('sha256').update(der).digest('hex').toUpperCase();
	const gruppen = hex.match(/.{4}/g)!;
	return [0, 4, 8, 12].map((i) => gruppen.slice(i, i + 4).join(' '));
}

/** Das erste Zertifikat aus einem PEM-Text, oder null. */
export function ca_aus_pem(text: string): WaagenCa | null {
	const m = PEM_MUSTER.exec(text);
	if (!m) return null;
	const b64 = m[1].replace(/\s+/g, '');
	const der = Buffer.from(b64, 'base64');
	if (der.length < 64 || der.toString('base64') !== b64) return null;
	const zeilen = b64.match(/.{1,64}/g)!.join('\n');
	return { pem: `-----BEGIN CERTIFICATE-----\n${zeilen}\n-----END CERTIFICATE-----\n`, fingerabdruck: fingerabdruck(der) };
}

/** Liest die CA aus der Datei. null ohne Pfad; eine fehlende oder kaputte Datei steht im Protokoll. */
export async function ca_lesen(pfad: string | undefined): Promise<WaagenCa | null> {
	if (!pfad) return null;
	let text: string;
	try {
		text = await readFile(pfad, 'utf8');
	} catch (f) {
		console.error(`[waage] WAAGE_CA_DATEI ${pfad} nicht lesbar:`, grund(f));
		return null;
	}
	const ca = ca_aus_pem(text);
	if (!ca) console.error(`[waage] WAAGE_CA_DATEI ${pfad} enthält kein Zertifikat im PEM-Format`);
	return ca;
}
