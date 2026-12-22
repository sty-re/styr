/**
 * Scanstationen koppeln (2026-12-06, styr-intern #74).
 *
 * Das Gerät im HWR soll ohne persönliche Anmeldung laufen und nur die
 * Station dürfen. Wer an der Wand mit dem eigenen Konto
 * angemeldet bliebe, gäbe jedem im HWR die ganze App unter seinem Namen.
 *
 * - **Anlegen** in Styr › Einstellungen › Scanstationen, von jeder
 *   angemeldeten Person.
 * - **Koppeln:** Styr zeigt einen Code, der einmal und `KOPPEL_MS` lang
 *   gilt, als Text, als Strichcode und als Adresse. Das Gerät öffnet
 *   `/station/koppeln?code=…`, oder jemand hält den Strichcode vor den
 *   Scanner der offenen Koppelseite. Dann bekommt es ein Cookie mit
 *   einem eigenen Schlüssel (192 Bit, nur der Hash liegt in der
 *   Datenbank). Neu koppeln ersetzt den Schlüssel, das alte Gerät ist
 *   damit draußen.
 * - **Was das Cookie öffnet**, steht in `station_darf()`: die
 *   Stationsseite mit ihren Aktionen, Befehlskarte und Prüfbogen, den
 *   Live-Kanal und die Produktfotos. Alles andere leitet zur Station.
 * - **Entfernen** wirkt sofort: Beim nächsten Aufruf gilt das Cookie
 *   nicht mehr.
 *
 * Buchungen der Station tragen ihren Namen im Journal und keinen
 * Benutzer. Wer davorsteht, kann buchen, zuordnen und Lebensmittel
 * anlegen – das ist gewollt.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { STATIONEN } from '$app/env/private';
import { and, asc, eq, gt, isNotNull } from 'drizzle-orm';
import { db } from './db';
import { Fachfehler } from './fehler';
import { station, type Station } from './db/schema';
import { ort_gueltig } from './lagerorte';

export const STATION_COOKIE = 'styr_station';
/** Browser kappen Cookies bei 400 Tagen; Styr erneuert es bei Benutzung. */
export const STATION_COOKIE_TAGE = 400;
/** So lange gilt ein Koppelcode. */
export const KOPPEL_MS = 10 * 60 * 1000;

/**
 * Koppelcodes: zehn Zeichen ohne Y und Z (die vertauscht eine deutsche
 * Belegung, falls der Scanner doch deutsch tippt) und ohne 0/O, 1/I –
 * man soll sie auch abtippen können. Rund 48 Bit, zehn Minuten gültig.
 */
const KOPPEL_ZEICHEN = 'ABCDEFGHJKLMNPQRSTUVWX23456789';
const KOPPEL_LAENGE = 10;
/** Vorsatz, damit ein gescannter Koppelcode nie als Produkt gilt. */
export const KOPPEL_VORSATZ = 'STRKOPPEL';
const KOPPEL_MUSTER = new RegExp(`^(?:${KOPPEL_VORSATZ})?([${KOPPEL_ZEICHEN}]{${KOPPEL_LAENGE}})$`);
const SCHLUESSEL_MUSTER = /^[A-Za-z0-9_-]{32}$/;

/** Cookie der Scanstation: nur für Styr, über HTTPS nur verschlüsselt, so lange, wie Browser es zulassen. */
export function stations_cookie_optionen(url: URL) {
	return {
		path: '/',
		httpOnly: true,
		secure: url.protocol === 'https:',
		sameSite: 'lax' as const,
		maxAge: STATION_COOKIE_TAGE * 24 * 60 * 60
	};
}

let eingeschaltet = STATIONEN === 'an';

/**
 * Sind Scanstationen eingeschaltet (`STATIONEN=an`)? Ohne gibt es weder
 * Einstellungen › Scanstationen noch die Stationsseite, das Koppeln oder
 * das Cookie `styr_station`. Die Aktionen unter /vorrat/station bleiben,
 * denn die Kamera im Vorrat bucht über sie.
 */
export const stationen_an = () => eingeschaltet;

/** Für Tests: ein- oder ausschalten, unabhängig von der Umgebung. */
export const stationen_setzen = (an: boolean) => void (eingeschaltet = an);

/** SHA-256 in Hex. Auch für die Waagen (lib/server/waage_geraet.ts): Dort liegen Schlüssel und Code genauso nur als Hash. */
export const koppel_hash = (klartext: string) => createHash('sha256').update(klartext).digest('hex');
const hash = koppel_hash;

/** Ein neuer Koppelcode aus `KOPPEL_ZEICHEN`, ohne Gruppenstrich. Auch für die Waagen und `styr anmelden` (cli_anmeldung.ts). */
export function koppelcode_neu(): string {
	let code = '';
	for (let i = 0; i < KOPPEL_LAENGE; i++) code += KOPPEL_ZEICHEN[randomInt(KOPPEL_ZEICHEN.length)];
	return code;
}

/** Groß, ohne Leerzeichen und Bindestriche: "abcd-efgh 23" → "ABCDEFGH23". */
export function koppelcode_lesen(eingabe: string): string | null {
	const t = eingabe.toUpperCase().replace(/[\s-]/g, '');
	return KOPPEL_MUSTER.exec(t)?.[1] ?? null;
}

/** Zum Anzeigen in Fünfergruppen: "ABCDE-FGH23". */
export const koppelcode_zeigen = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;

/**
 * Welche Wege ein gekoppeltes Gerät ohne Person öffnen darf. Alles
 * andere leitet hooks.server.ts zur Station um.
 */
export function station_darf(pfad: string): boolean {
	return (
		pfad === '/vorrat/station' ||
		pfad.startsWith('/vorrat/station/') ||
		pfad === '/live' ||
		/^\/produktbild\/[^/]+$/.test(pfad)
	);
}

export class StationsFehler extends Fachfehler {}

export async function station_anlegen(name: string, ort: string, benutzerId: string | null): Promise<Station> {
	const n = name.trim();
	if (!n || n.length > 40) throw new StationsFehler('Der Name fehlt oder ist zu lang.');
	if (!(await ort_gueltig(ort))) throw new StationsFehler('Diesen Ort kennt Styr nicht.');
	const [s] = await db.insert(station).values({ name: n, ort, angelegtVon: benutzerId }).returning();
	return s;
}

export async function stationen_lesen() {
	return db.select().from(station).orderBy(asc(station.angelegtAm));
}

/**
 * Ein neuer Koppelcode für diese Station. Ein älterer, noch nicht
 * benutzter Code gilt danach nicht mehr. Der Schlüssel eines schon
 * gekoppelten Geräts bleibt, bis jemand den Code benutzt.
 */
export async function koppelcode_erzeugen(stationId: string, jetzt = new Date()) {
	const code = koppelcode_neu();
	const bis = new Date(jetzt.getTime() + KOPPEL_MS);
	const [s] = await db
		.update(station)
		.set({ koppelHash: hash(code), koppelBis: bis })
		.where(eq(station.id, stationId))
		.returning({ id: station.id });
	if (!s) throw new StationsFehler('Diese Station gibt es nicht mehr.');
	return { code, bis };
}

/**
 * Löst einen Koppelcode ein. Gibt den neuen Geräteschlüssel (für das
 * Cookie) und die Station zurück, oder null, wenn der Code nicht (mehr)
 * gilt. Ein Code gilt genau einmal.
 */
export async function koppeln(eingabe: string, jetzt = new Date()): Promise<{ schluessel: string; station: Station } | null> {
	const code = koppelcode_lesen(eingabe);
	if (!code) return null;
	const schluessel = randomBytes(24).toString('base64url');
	const [s] = await db
		.update(station)
		.set({
			schluesselHash: hash(schluessel),
			koppelHash: null,
			koppelBis: null,
			gekoppeltAm: jetzt,
			zuletztGesehen: jetzt
		})
		.where(and(eq(station.koppelHash, hash(code)), isNotNull(station.koppelBis), gt(station.koppelBis, jetzt)))
		.returning();
	return s ? { schluessel, station: s } : null;
}

/**
 * Zu welcher Station gehört dieses Cookie? null, wenn es nicht (mehr)
 * gilt. `frisch`: „zuletzt gesehen“ wurde gerade nachgetragen (höchstens
 * einmal je Minute) – dann erneuert der Hook auch das Cookie.
 */
export async function station_pruefen(klartext: string, jetzt = new Date()): Promise<{ station: Station; frisch: boolean } | null> {
	if (!SCHLUESSEL_MUSTER.test(klartext)) return null;
	const [s] = await db.select().from(station).where(eq(station.schluesselHash, hash(klartext))).limit(1);
	if (!s) return null;
	const zuletzt = s.zuletztGesehen?.getTime() ?? 0;
	if (jetzt.getTime() - zuletzt <= 60_000) return { station: s, frisch: false };
	await db.update(station).set({ zuletztGesehen: jetzt }).where(eq(station.id, s.id));
	return { station: { ...s, zuletztGesehen: jetzt }, frisch: true };
}

/** Entfernt die Station; ihr Cookie gilt ab sofort nicht mehr. Das Journal behält den Namen. */
export async function station_entfernen(id: string): Promise<boolean> {
	const weg = await db.delete(station).where(eq(station.id, id)).returning({ id: station.id });
	return weg.length > 0;
}

/** Alle Stationen, wie Einstellungen und Befehle sie zeigen: ohne Hashes. */
export async function stationen_zeigen(jetzt = Date.now()) {
	return (await stationen_lesen()).map((s) => ({
		id: s.id,
		name: s.name,
		ort: s.ort,
		gekoppelt: s.schluesselHash !== null,
		gekoppeltAm: s.gekoppeltAm?.toISOString() ?? null,
		zuletztGesehen: s.zuletztGesehen?.toISOString() ?? null,
		codeOffen: s.koppelBis !== null && s.koppelBis.getTime() > jetzt
	}));
}

/** Neuer Koppelcode als Text, Strichcode und Adresse. Er kommt genau einmal zurück. */
export async function koppelangaben(stationId: string, origin: string) {
	const { code, bis } = await koppelcode_erzeugen(stationId);
	return {
		id: stationId,
		code: koppelcode_zeigen(code),
		strichcode: KOPPEL_VORSATZ + code,
		adresse: `${origin}/station/koppeln?code=${code}`,
		bis: bis.toISOString()
	};
}

/** Wirft, solange Scanstationen ausgeschaltet sind. */
export function stationen_verlangen(): void {
	if (!stationen_an()) throw new StationsFehler('Scanstationen sind ausgeschaltet (STATIONEN).', 404);
}
