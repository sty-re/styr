/**
 * Küchenwaagen koppeln (2026-12-18, docs/waage.md).
 *
 * Wie die Scanstation (lib/server/station_geraet.ts), mit denselben
 * Koppelcodes und demselben Hash, aber mit einem Schlüssel im Kopf
 * `Authorization: Bearer styrw_…` statt eines Cookies: Die Waage ist ein
 * ESP32 und kein Browser.
 *
 * - **Anlegen** unter Einstellungen › Waagen, von jeder angemeldeten Person.
 * - **Koppeln:** Styr zeigt einen Code, der einmal und `KOPPEL_MS` lang
 *   gilt. Die Waage schickt ihn an `/waage/v1/koppeln` und bekommt ihren
 *   Schlüssel (`styrw_` und 32 Zeichen base64url, 192 Bit). In der
 *   Datenbank liegt nur der Hash. Neu koppeln ersetzt den Schlüssel.
 * - **Was der Schlüssel öffnet:** alles unter `/waage/v1/` und sonst
 *   nichts (hooks.server.ts). Umgekehrt öffnen weder Sitzung noch
 *   Stations-Cookie noch Kurzbefehl-Schlüssel diese Wege.
 * - **Entfernen** beendet den offenen Kanal und wirkt beim nächsten
 *   Aufruf: 401. Neu koppeln ebenso für das alte Gerät.
 *
 * Das Koppeln ist der einzige Weg unter `/waage/v1/`, der ohne Schlüssel
 * offen ist. Gegen Raten bremst `koppeln_bremsen()`: fünf Versuche je
 * Minute und Absender.
 */
import { createHash, randomBytes } from 'node:crypto';
import { WAAGEN } from '$app/env/private';
import { and, asc, eq, gt, isNotNull } from 'drizzle-orm';
import { db } from './db';
import { Fachfehler } from './fehler';
import { alle_stroeme_schliessen } from './live';
import { waage, waageFirmware, type Waage } from './db/schema';
import { KOPPEL_MS, koppel_hash, koppelcode_lesen, koppelcode_neu } from './station_geraet';

export const WAAGE_VORSATZ = 'styrw_';
const SCHLUESSEL_MUSTER = /^styrw_[A-Za-z0-9_-]{32}$/;

let eingeschaltet = WAAGEN === 'an';

/**
 * Sind Küchenwaagen eingeschaltet (`WAAGEN=an`)? Ohne gibt es weder
 * Einstellungen › Waagen noch „Mit der Waage wiegen“, und `/waage` und
 * `/waage/v1/` antworten 404.
 */
export const waagen_an = () => eingeschaltet;

/** Für Tests: ein- oder ausschalten, unabhängig von der Umgebung. */
export const waagen_setzen = (an: boolean) => void (eingeschaltet = an);

/** So oft darf ein Absender je Minute einen Koppelcode probieren. */
export const KOPPEL_VERSUCHE = 5;
/** Ein Firmware-Abbild für den ESP32 ist um 1,5 MB groß; Styr nimmt höchstens 4 MB an, die OTA-Partition fasst 5 MB. */
export const FIRMWARE_HOECHSTENS = 4 * 1024 * 1024;
const FASSUNG_MUSTER = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;

export class WaagenFehler extends Fachfehler {}

export async function waage_anlegen(name: string, benutzerId: string | null): Promise<Waage> {
	const n = name.trim();
	if (!n || n.length > 40) throw new WaagenFehler('Der Name fehlt oder ist zu lang.');
	const [w] = await db.insert(waage).values({ name: n, angelegtVon: benutzerId }).returning();
	return w;
}

export async function waagen_lesen() {
	return db.select().from(waage).orderBy(asc(waage.angelegtAm));
}

/** Wie viele Waagen gekoppelt sind, ausgeschaltet keine: Nur mit einer zeigen Vorrat und Kochmodus etwas von der Waage. */
export async function gekoppelte_waagen(): Promise<number> {
	if (!waagen_an()) return 0;
	return (await db.select({ id: waage.id }).from(waage).where(isNotNull(waage.schluesselHash))).length;
}

/**
 * Ein neuer Koppelcode für diese Waage. Ein älterer, nicht benutzter
 * gilt danach nicht mehr; der Schlüssel einer schon gekoppelten Waage
 * bleibt, bis jemand den neuen Code benutzt.
 */
export async function waage_koppelcode(waageId: string, jetzt = new Date()) {
	const code = koppelcode_neu();
	const bis = new Date(jetzt.getTime() + KOPPEL_MS);
	const [w] = await db
		.update(waage)
		.set({ koppelHash: koppel_hash(code), koppelBis: bis })
		.where(eq(waage.id, waageId))
		.returning({ id: waage.id });
	if (!w) throw new WaagenFehler('Diese Waage gibt es nicht mehr.');
	return { code, bis };
}

const kurzer_text = (x: unknown, n: number) => (typeof x === 'string' && x.length > 0 && x.length <= n ? x : null);
const fassung_lesen = (x: unknown) => (typeof x === 'string' && FASSUNG_MUSTER.test(x) ? x : null);
/** Auch ein Kennzeichen, das Styr (noch) nicht kennt, steht in der Liste: Dann sieht man, wofür Firmware fehlt. */
const platine_lesen = (x: unknown) => (typeof x === 'string' && /^[a-z0-9-]{1,20}$/.test(x) ? x : null);

/**
 * Löst einen Koppelcode ein. Gibt den Schlüssel im Klartext genau
 * dieses eine Mal zurück, oder null, wenn der Code nicht (mehr) gilt.
 */
export async function waage_koppeln(
	eingabe: string,
	angaben: { fassung?: unknown; geraet?: unknown; platine?: unknown } = {},
	jetzt = new Date()
): Promise<{ schluessel: string; waage: Waage } | null> {
	const code = koppelcode_lesen(eingabe);
	if (!code) return null;
	const schluessel = WAAGE_VORSATZ + randomBytes(24).toString('base64url');
	const geraet = kurzer_text(angaben.geraet, 32);
	const [w] = await db
		.update(waage)
		.set({
			schluesselHash: koppel_hash(schluessel),
			koppelHash: null,
			koppelBis: null,
			gekoppeltAm: jetzt,
			zuletztGesehen: jetzt,
			geraet: geraet && /^[0-9a-fA-F:]+$/.test(geraet) ? geraet.toLowerCase() : null,
			fassung: fassung_lesen(angaben.fassung),
			platine: platine_lesen(angaben.platine)
		})
		.where(and(eq(waage.koppelHash, koppel_hash(code)), isNotNull(waage.koppelBis), gt(waage.koppelBis, jetzt)))
		.returning();
	if (!w) return null;
	// War schon ein Gerät gekoppelt, gilt sein Schlüssel nicht mehr.
	alle_stroeme_schliessen();
	return { schluessel, waage: w };
}

/**
 * Zu welcher Waage gehört dieser Schlüssel? null, wenn er nicht (mehr)
 * gilt. „Zuletzt gesehen“ wird höchstens einmal je Minute nachgetragen.
 */
export async function waage_pruefen(klartext: string, jetzt = new Date()): Promise<Waage | null> {
	if (!SCHLUESSEL_MUSTER.test(klartext)) return null;
	const [w] = await db.select().from(waage).where(eq(waage.schluesselHash, koppel_hash(klartext))).limit(1);
	if (!w) return null;
	if (jetzt.getTime() - (w.zuletztGesehen?.getTime() ?? 0) <= 60_000) return w;
	await db.update(waage).set({ zuletztGesehen: jetzt }).where(eq(waage.id, w.id));
	return { ...w, zuletztGesehen: jetzt };
}

/** Entfernt die Waage; ihr Schlüssel gilt ab sofort nicht mehr. */
export async function waage_entfernen(id: string): Promise<boolean> {
	const weg = await db.delete(waage).where(eq(waage.id, id)).returning({ id: waage.id });
	if (weg.length > 0) alle_stroeme_schliessen();
	return weg.length > 0;
}

/** Meldung `zustand`: Akku, Laden, Fassung, Platine, Empfang. Unlesbares bleibt, wie es war. */
export async function waage_zustand(id: string, z: Record<string, unknown>, jetzt = new Date()) {
	const ganz = (x: unknown, von: number, bis: number) =>
		typeof x === 'number' && Number.isInteger(x) && x >= von && x <= bis ? x : undefined;
	await db
		.update(waage)
		.set({
			akku: ganz(z.akku, 0, 100),
			laedt: typeof z.laedt === 'boolean' ? z.laedt : undefined,
			fassung: fassung_lesen(z.fassung) ?? undefined,
			platine: platine_lesen(z.platine) ?? undefined,
			rssi: ganz(z.rssi, -127, 0),
			zuletztGesehen: jetzt
		})
		.where(eq(waage.id, id));
}

/* --- Bremse für das Koppeln ---------------------------------------- */
const versuche = new Map<string, number[]>();

/**
 * true, wenn dieser Absender noch probieren darf, und zählt den Versuch.
 * Im Speicher: Ein Neustart setzt die Bremse zurück, das ist bei 48 Bit
 * je Code und zehn Minuten Frist ohne Belang.
 */
export function koppeln_bremsen(absender: string, jetzt = Date.now()): boolean {
	for (const [a, zeiten] of versuche) if (zeiten.every((t) => jetzt - t >= 60_000)) versuche.delete(a);
	const zeiten = (versuche.get(absender) ?? []).filter((t) => jetzt - t < 60_000);
	if (zeiten.length >= KOPPEL_VERSUCHE) {
		versuche.set(absender, zeiten);
		return false;
	}
	versuche.set(absender, [...zeiten, jetzt]);
	return true;
}

/** Nur für die Tests. */
export const bremse_vergessen = () => versuche.clear();

/* --- Firmware ---------------------------------------------------- */

/**
 * Die Platinen, für die Styr Firmware annimmt, mit dem Namen in den
 * Einstellungen. Das Kennzeichen steht im Abbild als Projektname
 * `styr-waage-<kennzeichen>` (firmware/CMakeLists.txt im Repo styr-waage).
 */
export const PLATINEN: Record<string, string> = {
	testboard: 'Testboard',
	'platine-a': 'Eigene Platine'
};
const PROJEKT_VORSATZ = 'styr-waage-';
export const platine_bekannt = (x: unknown): x is string => typeof x === 'string' && Object.hasOwn(PLATINEN, x);

/**
 * Liest Platine und Fassung aus der App-Beschreibung eines ESP-Abbilds.
 * esp_app_desc_t liegt hinter dem Kopf des Abbilds (24 Byte) und dem Kopf
 * des ersten Segments (8 Byte): Magic Word 0xABCD5432 bei 32, `version`
 * (32 Byte) bei 48, `project_name` (32 Byte) bei 80, beide mit Null am Ende.
 */
export function app_beschreibung(daten: Uint8Array): { platine: string; fassung: string } {
	// Ein ESP32-Abbild beginnt mit dem Magic Byte 0xE9.
	if (daten[0] !== 0xe9 || daten.byteLength < 112) {
		throw new WaagenFehler('Das ist kein Abbild für den ESP32 (die .bin aus dem Build, nicht bootloader oder merged).');
	}
	const sicht = new DataView(daten.buffer, daten.byteOffset, daten.byteLength);
	if (sicht.getUint32(32, true) !== 0xabcd5432) {
		throw new WaagenFehler('Im Abbild fehlt die App-Beschreibung. Ist es die .bin der Waage?');
	}
	const text = (von: number) => {
		const feld = daten.subarray(von, von + 32);
		const ende = feld.indexOf(0);
		return new TextDecoder().decode(ende < 0 ? feld : feld.subarray(0, ende));
	};
	const projekt = text(80);
	const platine = projekt.startsWith(PROJEKT_VORSATZ) ? projekt.slice(PROJEKT_VORSATZ.length) : '';
	if (!platine_bekannt(platine)) {
		throw new WaagenFehler(
			`Das Abbild ist für „${projekt}“. Styr nimmt nur ${Object.keys(PLATINEN).map((p) => PROJEKT_VORSATZ + p).join(' und ')}.`
		);
	}
	const fassung = fassung_lesen(text(48));
	if (!fassung) throw new WaagenFehler(`Die Fassung im Abbild („${text(48)}“) sieht nicht aus wie 1.0.2.`);
	return { platine, fassung };
}

/**
 * Legt eine neue Fassung ab und ersetzt die alte derselben Platine:
 * Styr hält je Platine genau eine bereit. Platine und Fassung kommen aus
 * dem Abbild, den SHA-256 rechnet Styr selbst; die Waage prüft ihn nach
 * dem Laden.
 */
export async function firmware_speichern(daten: Uint8Array, benutzerId: string | null) {
	if (daten.byteLength === 0) throw new WaagenFehler('Die Datei ist leer.');
	if (daten.byteLength > FIRMWARE_HOECHSTENS) throw new WaagenFehler('Die Datei ist größer als 4 MB.');
	const { platine, fassung } = app_beschreibung(daten);
	const sha256 = createHash('sha256').update(daten).digest('hex');
	return db.transaction(async (tx) => {
		await tx.delete(waageFirmware).where(eq(waageFirmware.platine, platine));
		const [neu] = await tx
			.insert(waageFirmware)
			.values({ platine, fassung, daten, groesse: daten.byteLength, sha256, hochgeladenVon: benutzerId })
			.returning({
				platine: waageFirmware.platine,
				fassung: waageFirmware.fassung,
				sha256: waageFirmware.sha256,
				groesse: waageFirmware.groesse
			});
		return neu;
	});
}

/** Zieht die Fassung einer Platine zurück; danach sagt die Auskunft „keine“. */
export async function firmware_loeschen(platine: string): Promise<boolean> {
	const weg = await db.delete(waageFirmware).where(eq(waageFirmware.platine, platine)).returning({ id: waageFirmware.id });
	return weg.length > 0;
}

const auskunft_felder = {
	platine: waageFirmware.platine,
	fassung: waageFirmware.fassung,
	groesse: waageFirmware.groesse,
	sha256: waageFirmware.sha256,
	hochgeladenAm: waageFirmware.hochgeladenAm
};

/** Was für diese Platine bereitliegt, ohne die Bytes. */
export async function firmware_auskunft(platine: string) {
	const [f] = await db.select(auskunft_felder).from(waageFirmware).where(eq(waageFirmware.platine, platine)).limit(1);
	return f ?? null;
}

/** Alles, was bereitliegt, ohne die Bytes, nach Platine. */
export async function firmware_alle() {
	return db.select(auskunft_felder).from(waageFirmware).orderBy(asc(waageFirmware.platine));
}

export async function firmware_abbild(platine: string, fassung: string) {
	const [f] = await db
		.select({ daten: waageFirmware.daten, sha256: waageFirmware.sha256 })
		.from(waageFirmware)
		.where(and(eq(waageFirmware.platine, platine), eq(waageFirmware.fassung, fassung)))
		.limit(1);
	return f ?? null;
}
