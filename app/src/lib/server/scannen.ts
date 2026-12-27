/**
 * Was ein Scan von außen braucht, bevor station.ts ihn bucht: Code und
 * GS1-Text lesen, bei Open Food Facts fragen, zuordnen, in den Eingang
 * legen. Für die Aktionen der Stationsseite (die auch die Kamera im
 * Vorrat nutzt) und die Befehle `scan.*`.
 */
import { eq } from 'drizzle-orm';
import { db } from './db';
import { produkt, scanEingang, vorratBuchung } from './db/schema';
import { Fachfehler } from './fehler';
import { produkt_nachschlagen } from './open_food_facts';
import { zeilen_anlegen } from './rueckgaengig';
import {
	buchung_anzeigen,
	in_den_eingang,
	produkt_anzeigen,
	produkt_zuordnen,
	scan_verarbeiten,
	station_rueckgaengig,
	type Geraet,
	type Richtung,
	type ScanErgebnis,
	type StationsAngabe,
	type Zuordnung
} from './station';
import { anzahl_aendern, vorrat_geaendert } from './vorrat';
import { charge_lesen, gs1_lesen, gtin14, menge_aus_code, type ChargeAusCode, type MengeAusCode } from '#lib/gs1';
import { ist_hauscode } from '#lib/scan';

export const richtung_lesen = (w: unknown): Richtung => (w === 'ein' || w === 'aus' ? w : 'auto');
export const geraet_lesen = (w: unknown): Geraet => (w === 'kamera' ? 'kamera' : 'station');
export const faktor_lesen = (w: unknown) => {
	const n = Number(w ?? 1);
	return Number.isInteger(n) && n >= 1 && n <= 99 ? n : 1;
};
/** Ein Schlüssel vom Gerät: UUID, höchstens 64 Zeichen. */
export const schluessel_lesen = (w: unknown) => {
	const s = String(w ?? '');
	return /^[\w-]{8,64}$/.test(s) ? s : null;
};
const zeit_lesen = (w: unknown) => (w ? new Date(String(w)) : undefined);

/** Wer scannt und womit. */
export type Scanner = { benutzerId: string | null; geraet: Geraet; station?: StationsAngabe };
export type ScanAngaben = {
	schluessel: string;
	zeit?: string | null;
	richtung?: unknown;
	faktor?: unknown;
	nachgesendet?: boolean;
	/** Der gelesene GS1-Text, wenn der Code einer ist. */
	gs1?: string | null;
};

/**
 * Datum, Los und Seriennummer (styr-intern #81), Gewicht und Stückzahl (styr-intern #83): Das
 * Gerät schickt den gelesenen GS1-Text mit (`gs1`), der Server liest ihn
 * selbst. Gehört er nicht zu dieser GTIN, zählt er nicht.
 */
function aus_dem_code(w: unknown, gtin: string): { charge: ChargeAusCode | null; mengeAusCode: MengeAusCode | null } {
	if (typeof w !== 'string' || w === '' || w.length > 500) return { charge: null, mengeAusCode: null };
	const g = gs1_lesen(w);
	if (g?.art !== 'gs1' || g.gs1.gtin !== gtin) return { charge: null, mengeAusCode: null };
	return { charge: charge_lesen(g.gs1.felder), mengeAusCode: menge_aus_code(g.gs1.felder) };
}

/** GTIN mit 14 Stellen oder Hauscode (`STRH0001`), sonst `null`. */
export function produktcode_lesen(roh: string): string | null {
	const t = roh.trim();
	return ist_hauscode(t.toUpperCase()) ? t.toUpperCase() : gtin14(t);
}

/** Ein Scan. Ein unbekannter Code wird einmal bei Open Food Facts nachgeschlagen, mit kurzer Zeitgrenze. */
export async function scannen(code: string, a: ScanAngaben, wer: Scanner): Promise<ScanErgebnis> {
	const gtin = produktcode_lesen(code);
	if (!gtin) throw new Fachfehler('Das ist kein Produktcode.');
	const gelesen = aus_dem_code(a.gs1, gtin);
	const ergebnis = await scan_verarbeiten({
		gtin,
		schluessel: a.schluessel,
		zeit: zeit_lesen(a.zeit),
		richtung: richtung_lesen(a.richtung),
		faktor: faktor_lesen(a.faktor),
		nachgesendet: a.nachgesendet === true,
		...wer,
		...gelesen
	});
	if (ergebnis.art !== 'unbekannt') return ergebnis;
	const [p] = await db.select().from(produkt).where(eq(produkt.id, ergebnis.produkt.id));
	return p
		? { art: 'unbekannt', produkt: await produkt_anzeigen(await produkt_nachschlagen(p), db, gelesen.mengeAusCode) }
		: ergebnis;
}

/** Zuordnen und, wenn `scan` dabei ist, den wartenden Scan buchen. */
export async function zuordnen_und_buchen(z: Zuordnung, scan: ScanAngaben | null, wer: Scanner): Promise<ScanErgebnis | null> {
	const p = await produkt_zuordnen(z);
	if (!scan) return null;
	return scan_verarbeiten({
		gtin: p.code,
		schluessel: scan.schluessel,
		zeit: zeit_lesen(scan.zeit),
		richtung: richtung_lesen(scan.richtung),
		faktor: faktor_lesen(scan.faktor),
		...wer,
		...aus_dem_code(scan.gs1, p.code)
	});
}

/** „Später zuordnen“: Der Scan wartet im Eingang des Vorrats. */
export async function spaeter_zuordnen(
	produktId: string,
	a: Omit<ScanAngaben, 'schluessel'> & { schluessel: string | null },
	wer: Scanner
): Promise<void> {
	const zeit = zeit_lesen(a.zeit) ?? new Date();
	if (!(await db.$count(produkt, eq(produkt.id, produktId)))) throw new Fachfehler('Diesen Code gibt es nicht mehr.', 404);
	await in_den_eingang(
		produktId,
		richtung_lesen(a.richtung),
		faktor_lesen(a.faktor),
		a.schluessel,
		Number.isFinite(zeit.getTime()) ? zeit : new Date(),
		wer.geraet,
		wer.station?.name
	);
}

/** Die Buchung soll `anzahl` Scans zählen. */
export async function scan_anzahl_setzen(buchungId: string, anzahl: number) {
	const r = await anzahl_aendern(buchungId, anzahl);
	if (!r) throw new Fachfehler('Diese Buchung lässt sich nicht mehr ändern.', 409);
	vorrat_geaendert();
	return buchung_anzeigen(r.buchung);
}

/** Diese Buchung zurück, ohne Id die letzte der Station. */
export async function scan_zuruecknehmen(buchungId: string | null, stationsname?: string) {
	const b = await station_rueckgaengig(buchungId, stationsname);
	if (!b) throw new Fachfehler('Da ist nichts mehr zurückzunehmen.', 409);
	return b;
}

/** „Falsches Produkt?“ (styr-intern #68): nimmt die Buchung zurück und liefert den Code zum neuen Zuordnen. */
export async function falsches_produkt(buchungId: string) {
	const [b] = await db.select().from(vorratBuchung).where(eq(vorratBuchung.id, buchungId));
	if (!b?.produktId) throw new Fachfehler('Zu dieser Buchung gibt es keinen Code.', 404);
	await station_rueckgaengig(buchungId);
	return {
		produkt: await produkt_lesen(b.produktId),
		richtung: b.menge >= 0 ? ('ein' as const) : ('aus' as const),
		faktor: b.anzahl ?? 1
	};
}

/** Ein Code mit Vorschlägen zum Zuordnen; `nachschlagen` fragt vorher bei Open Food Facts. */
export async function produkt_lesen(produktId: string, nachschlagen = false) {
	const [p] = await db.select().from(produkt).where(eq(produkt.id, produktId));
	if (!p) throw new Fachfehler('Diesen Code gibt es nicht mehr.', 404);
	return produkt_anzeigen(nachschlagen ? await produkt_nachschlagen(p) : p);
}

/** „Verwerfen“: Die wartenden Scans dieses Codes gehen weg. Gibt sie für Rückgängig zurück. */
export async function eingang_verwerfen(produktId: string) {
	const geloescht = await db.delete(scanEingang).where(eq(scanEingang.produktId, produktId)).returning();
	vorrat_geaendert();
	return geloescht;
}

export async function eingang_zuruecklegen(zeilen: Record<string, unknown>[]): Promise<number> {
	const n = await zeilen_anlegen(scanEingang, zeilen);
	if (n > 0) vorrat_geaendert();
	return n;
}
