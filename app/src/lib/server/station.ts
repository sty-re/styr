/**
 * Die Scanstation im HWR, Seite des Servers (2026-12-06, styr-intern #57–#73).
 * Die Entscheidungen dahinter stehen in docs/scanstation.md.
 *
 * Ein Scan kommt mit Code, Schlüssel vom Gerät, Uhrzeit des Scans,
 * Richtung und Faktor (×6 von der Befehlskarte). `scan_verarbeiten()`
 * entscheidet:
 *
 * - **Unbekannter Code** → Produkt anlegen, die Station fragt nach dem
 *   Lebensmittel. Ohne Verbindung nachgesendete Scans gehen gleich in den
 *   Eingang (`scan_eingang`), dort wird am iPhone zugeordnet.
 * - **Richtung „auto“** (Ruhezustand): Gibt es einen frischen Kauf dieses
 *   Lebensmittels, der noch nicht eingeräumt ist, wird eingeräumt, und die
 *   Station beginnt eine Einräum-Runde. Hat „Einräumen“ auf der Liste oder
 *   ein Kassenbon ihn schon gebucht, bucht die Station nichts und sagt es
 *   („Schon eingeräumt“) – sie kann nicht wissen, ob jemand gerade einräumt
 *   oder schon wieder entnimmt (styr-intern #58). Sonst wird entnommen.
 * - **Entnehmen heißt verbraucht** (Entscheidung, styr-intern #57): Der
 *   Vorrat zählt, was ungeöffnet da ist.
 *
 * Gebucht wird über `buchen()` (lib/server/vorrat.ts) mit Quelle „station“.
 *
 * **Menge aus dem Code** (styr-intern #83, seit 2026-12-18): Trägt ein GS1-Code ein
 * Gewicht (310n) oder Volumen (315n) und wird das Produkt in einer
 * passenden Einheit geführt (g, kg, ml, l), bucht der Scan diese Menge
 * statt der „Menge je Scan“ – umgerechnet mit `in_einheit()`, der
 * einzigen Stelle, an der Styr von kg nach g rechnet. Ein Stück mit
 * eigenem Gewicht zählt einmal: ohne Faktor und ohne Stepper (`jeScan`
 * leer). Trägt der Code eine Stückzahl (30), zählt der Scan so viele.
 * Den Preis (392n) überliest Styr.
 *
 * **Kamera** (styr-intern #76): Die iPhone-Kamera auf der Vorratsseite schickt
 * ihre Scans an dieselben Aktionen, mit `geraet: 'kamera'`. Dann ist die
 * Quelle „kamera“, die Buchung trägt keinen Stationsnamen, und beim
 * Entnehmen wird keine Zeile im HWR bevorzugt – wer in der Küche scannt,
 * nimmt aus der zuletzt geänderten Zeile. „Rückgängig“ von der
 * Befehlskarte lässt Kamera-Buchungen in Ruhe.
 */
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { db } from './db';
import { Fachfehler } from './fehler';
import {
	einkaufsposten,
	kauf,
	lebensmittel,
	produkt,
	scanEingang,
	vorrat,
	vorratBuchung,
	vorratCharge,
	type Produkt,
	type VorratBuchung
} from './db/schema';
import {
	bestand_gesamt,
	buchen,
	nachkauf_pruefen,
	offener_kauf,
	schon_gebuchter_kauf,
	vorrat_geaendert,
	zeile_waehlen,
	zuruecknehmen,
	type Abfrage
} from './vorrat';
import { bon_sperren, verrechnen } from './bon_zeilen';
import { lebensmittel_finden } from './lebensmittel';
import { lebensmittel_sperren } from './sperre';
import { foto_von, fotos_von, type ProduktFoto } from './produktbild';
import { gtin_anzeigen } from '#lib/scan';
import type { ChargeAusCode, MengeAusCode } from '#lib/gs1';
import { chargen_lesen, merkmale_aus_code, type ChargenTeil, type Merkmale } from './chargen';
import type { Haltbar } from '#lib/haltbarkeit';
import { name_bereinigen, neuer_name, packung_lesen, vorschlaege_finden } from '#lib/produktname';
import { erster_ort, ort_gueltig } from './lagerorte';
import { menge_zerlegen } from '#lib/eingabe';
import { einheit_grundform, in_einheit } from '#lib/menge';
import { waise_entfernen } from './zusammenfuehren';
import { ereignis_melden } from './live';

/**
 * Vorgabe, wenn eine Person die Stationsseite benutzt: als Ort der erste
 * Lagerort, an dem man beim Einräumen vorbeikommt (Einstellungen ›
 * Lagerorte, lib/server/lagerorte.ts). Eine gekoppelte Station (Issue
 * styr-intern #74, Tabelle `station`) bringt Name und Ort selbst mit.
 */
export const STATION_NAME = 'Station';
export type StationsAngabe = { name: string; ort: string };
export const station_vorgabe = async (q: Abfrage = db): Promise<StationsAngabe> => ({
	name: STATION_NAME,
	ort: await erster_ort(q)
});

/** So lange gilt ein Kauf als frisch: Ein Scan davon schaltet aufs Einräumen. */
export const FRISCH_MS = 4 * 60 * 60 * 1000;
/** Im laufenden Einräumen werden Käufe so weit zurück aus dem Wagen genommen. */
export const RUNDE_KAUF_MS = 3 * 24 * 60 * 60 * 1000;
/** „Rückgängig“ von der Befehlskarte reicht so weit zurück – nicht morgens die Buchung vom Vorabend. */
export const RUECKGAENGIG_MS = 10 * 60 * 1000;
/** Ein Scan aus der Zukunft oder älter als das bekommt die Zeit des Servers. */
const UHR_TOLERANZ_MS = 7 * 24 * 60 * 60 * 1000;

export type Richtung = 'auto' | 'ein' | 'aus';

/** Woher ein Scan kommt. Siehe Kopf der Datei. */
export type Geraet = 'station' | 'kamera';

export type ScanEingabe = {
	/** 14 Stellen, aus lib/scan.ts. */
	gtin: string;
	schluessel: string;
	zeit?: Date;
	richtung: Richtung;
	faktor?: number;
	/** Aus der Warteschlange ohne Verbindung: Unbekanntes geht gleich in den Eingang. */
	nachgesendet?: boolean;
	benutzerId?: string | null;
	/** Vorgabe `station`. */
	geraet?: Geraet;
	/** Name und Ort der gekoppelten Station; ohne: `station_vorgabe()`. */
	station?: StationsAngabe;
	/** Datum, Los, Seriennummer aus einem GS1-Code (styr-intern #81, `charge_lesen()` in lib/gs1.ts). */
	charge?: ChargeAusCode | null;
	/** Gewicht, Volumen, Stückzahl aus einem GS1-Code (styr-intern #83, `menge_aus_code()` in lib/gs1.ts). */
	mengeAusCode?: MengeAusCode | null;
};

/** Was die Station nach einem Scan zeigt. */
export type BuchungAnzeige = {
	id: string;
	name: string;
	lebensmittelId: string;
	produktId: string | null;
	richtung: 'ein' | 'aus';
	menge: number;
	einheit: string;
	anzahl: number;
	jeScan: number | null;
	/** Bestand über alle Zeilen derselben Einheit nach der Buchung. */
	jetzt: number;
	mindestmenge: number | null;
	zeitpunkt: string;
	zurueckgenommen: boolean;
	/** Foto des gescannten Produkts (lib/server/produktbild.ts). */
	foto: ProduktFoto | null;
	/** Datum der bewegten Packung, wenn sie eins hat (styr-intern #84). */
	haltbar: Haltbar | null;
	/**
	 * Beim Entnehmen: Im Vorrat liegt noch eine Packung mit früherem Datum
	 * als die gescannte (styr-intern #84). Bei einer EAN kommt das nicht vor, die nimmt
	 * die älteste.
	 */
	aelter: (Haltbar & { menge: number }) | null;
};

export type ProduktAnzeige = {
	id: string;
	code: string;
	bezeichnung: string | null;
	marke: string | null;
	packung: string | null;
	menge: number;
	einheit: string;
	ort: string;
	/** Vorgeschlagene vorhandene Lebensmittel. */
	vorschlaege: { id: string; name: string; einheit: string }[];
	/** Name, den ein neues Lebensmittel bekäme („Tomaten, gehackt“), leer ohne Namen. */
	neuerName: string;
	lebensmittelId: string | null;
	foto: ProduktFoto | null;
	/**
	 * Der Code trägt ein Gewicht oder Volumen (styr-intern #83), schon in der Einheit des
	 * Vorschlags („195 g“). Der Dialog sagt dann, dass jeder Scan sein
	 * eigenes bucht.
	 */
	inhaltImCode: { menge: number; einheit: string } | null;
};

export type ScanErgebnis =
	| {
			art: 'gebucht';
			buchung: BuchungAnzeige;
			/** Dieser Scan hat eine Einräum-Runde begonnen (frischer Kauf). */
			runde: boolean;
			/** Ein Posten ging dabei aus dem Wagen. */
			ausDemWagen: boolean;
			/** Unter die Mindestmenge gefallen, jetzt auf der Einkaufsliste. */
			aufDieListe: boolean;
			doppelt: boolean;
	  }
	| { art: 'leer'; name: string; produktId: string }
	| { art: 'schon_eingeraeumt'; name: string; produktId: string }
	/** Diese Packung (Seriennummer im Code) liegt schon im Vorrat (styr-intern #81). */
	| { art: 'schon_da'; name: string; produktId: string }
	| { art: 'unbekannt'; produkt: ProduktAnzeige }
	| { art: 'eingang'; code: string };

const zeit_pruefen = (z: Date | undefined, jetzt = new Date()) =>
	z && Number.isFinite(z.getTime()) && z.getTime() <= jetzt.getTime() + 60_000 && jetzt.getTime() - z.getTime() < UHR_TOLERANZ_MS
		? z
		: jetzt;

/** Eine Buchung für die Anzeige an der Station. */
export async function buchung_anzeigen(b: VorratBuchung, q: Abfrage = db): Promise<BuchungAnzeige> {
	const [l] = await q.select({ name: lebensmittel.name }).from(lebensmittel).where(eq(lebensmittel.id, b.lebensmittelId));
	const { menge, mindestmenge } = await bestand_gesamt(b.lebensmittelId, b.einheit, q);
	return {
		id: b.id,
		name: l?.name ?? '?',
		lebensmittelId: b.lebensmittelId,
		produktId: b.produktId,
		richtung: b.menge >= 0 ? 'ein' : 'aus',
		menge: b.menge,
		einheit: b.einheit,
		anzahl: b.anzahl ?? 1,
		jeScan: b.jeScan,
		jetzt: menge,
		mindestmenge,
		zeitpunkt: b.zeitpunkt.toISOString(),
		zurueckgenommen: b.zurueckgenommenAm !== null,
		foto: await foto_von(b.produktId, q),
		...(await haltbar_anzeigen(b, q))
	};
}

const als_haltbar = (t: Pick<ChargenTeil, 'haltbarBis' | 'datumArt' | 'nurMonat'>): Haltbar | null =>
	t.haltbarBis ? { bis: t.haltbarBis, art: t.datumArt, nurMonat: t.nurMonat } : null;

/**
 * Das Datum zur Buchung (styr-intern #84): die bewegte Packung, bei einer Entnahme
 * über zwei Packungen die erste. Und ob eine ältere da ist, über alle
 * Zeilen dieses Lebensmittels in derselben Einheit, wie `jetzt`.
 */
async function haltbar_anzeigen(b: VorratBuchung, q: Abfrage): Promise<Pick<BuchungAnzeige, 'haltbar' | 'aelter'>> {
	const [erste] = chargen_lesen(b.chargen) ?? [];
	const haltbar = erste ? als_haltbar(erste) : null;
	if (!erste || b.menge >= 0 || b.zurueckgenommenAm) return { haltbar, aelter: null };
	const [frueher] = await q
		.select({ menge: vorratCharge.menge, haltbarBis: vorratCharge.haltbarBis, datumArt: vorratCharge.datumArt, nurMonat: vorratCharge.nurMonat })
		.from(vorratCharge)
		.innerJoin(vorrat, eq(vorrat.id, vorratCharge.vorratId))
		.where(
			and(
				eq(vorrat.lebensmittelId, b.lebensmittelId),
				eq(vorrat.einheit, b.einheit),
				sql`${vorratCharge.menge} > 0`,
				isNotNull(vorratCharge.haltbarBis),
				...(erste.haltbarBis ? [lt(vorratCharge.haltbarBis, new Date(erste.haltbarBis))] : [])
			)
		)
		.orderBy(asc(vorratCharge.haltbarBis))
		.limit(1);
	return {
		haltbar,
		aelter: frueher?.haltbarBis
			? {
					bis: frueher.haltbarBis.toISOString(),
					art: frueher.datumArt === 'mhd' || frueher.datumArt === 'verbrauch' ? frueher.datumArt : null,
					nurMonat: frueher.nurMonat,
					menge: frueher.menge
				}
			: null
	};
}

/** Was ein Scan von diesem Produkt standardmäßig bucht, wenn es neu zugeordnet wird. */
function standard_menge(p: Produkt, standardEinheit: string | null): { menge: number; einheit: string } {
	const packung = packung_lesen(p.packung);
	if (packung && standardEinheit && packung.einheit === standardEinheit) return packung;
	if (packung && packung.einheit === 'Packung') return packung;
	if (standardEinheit && !['g', 'kg', 'ml', 'l'].includes(standardEinheit)) return { menge: 1, einheit: standardEinheit };
	return packung ?? { menge: 1, einheit: 'Packung' };
}

/**
 * Gewicht oder Volumen aus dem Code in der Einheit, die der Dialog
 * vorschlagen soll (styr-intern #83): die Standardeinheit des Lebensmittels, wenn sie
 * passt, sonst g oder ml.
 */
function inhalt_vorschlagen(aus_code: MengeAusCode | null | undefined, standardEinheit: string | null) {
	const i = aus_code?.inhalt;
	if (!i) return null;
	for (const e of [standardEinheit, i.einheit === 'kg' ? 'g' : 'ml']) {
		const m = e ? in_einheit(i.menge, i.einheit, e) : null;
		if (e && m !== null) return { menge: m, einheit: e };
	}
	return null;
}

/** Ein Produkt für den Dialog „Neues Produkt“ an der Station oder im Eingang. */
export async function produkt_anzeigen(p: Produkt, q: Abfrage = db, aus_code?: MengeAusCode | null): Promise<ProduktAnzeige> {
	const bekannte = await q
		.select({ id: lebensmittel.id, name: lebensmittel.name, einheit: lebensmittel.standardEinheit })
		.from(lebensmittel)
		.orderBy(desc(lebensmittel.angelegtAm));
	const bereinigt = p.bezeichnung ? name_bereinigen(p.bezeichnung, p.marke) : '';
	const vorschlaege = vorschlaege_finden(bereinigt, bekannte).map((l) => ({
		id: l.id,
		name: l.name,
		einheit: l.einheit ?? 'Stück'
	}));
	const zugeordnet = p.lebensmittelId ? bekannte.find((l) => l.id === p.lebensmittelId) : undefined;
	const standard = zugeordnet?.einheit ?? vorschlaege[0]?.einheit ?? null;
	const inhaltImCode = inhalt_vorschlagen(aus_code, standard);
	const vorschlag = inhaltImCode ?? standard_menge(p, standard);
	const schon_gesetzt = p.lebensmittelId !== null || p.menge !== 1 || p.einheit !== 'Packung';
	return {
		id: p.id,
		code: gtin_anzeigen(p.code),
		bezeichnung: p.bezeichnung,
		marke: p.marke,
		packung: p.packung,
		menge: schon_gesetzt ? p.menge : vorschlag.menge,
		einheit: schon_gesetzt ? p.einheit : vorschlag.einheit,
		ort: p.ort ?? (await erster_ort(q)),
		vorschlaege: zugeordnet ? [{ id: zugeordnet.id, name: zugeordnet.name, einheit: zugeordnet.einheit ?? 'Stück' }, ...vorschlaege.filter((v) => v.id !== zugeordnet.id)] : vorschlaege,
		neuerName: neuer_name(bereinigt),
		lebensmittelId: p.lebensmittelId,
		foto: await foto_von(p.id, q),
		inhaltImCode
	};
}

/** Produkt zum Code, angelegt, wenn es ihn noch nicht gibt. */
export async function produkt_zum_code(gtin: string, q: Abfrage = db): Promise<Produkt> {
	const [da] = await q.select().from(produkt).where(eq(produkt.code, gtin)).limit(1);
	if (da) return da;
	await q.insert(produkt).values({ code: gtin }).onConflictDoNothing();
	const [neu] = await q.select().from(produkt).where(eq(produkt.code, gtin)).limit(1);
	return neu;
}

type Buchen = {
	richtung: Richtung;
	faktor: number;
	zeit: Date;
	schluessel: string | null;
	benutzerId: string | null;
	/** Aus dem Eingang: Nur Zugänge buchen, eine Entnahme bleibt ungebucht (styr-intern #71). */
	nurZugang?: boolean;
	geraet: Geraet;
	station?: StationsAngabe;
	charge?: Merkmale | null;
	mengeAusCode?: MengeAusCode | null;
};

/**
 * Was ein Scan bucht (styr-intern #83): das Gewicht aus dem Code, wenn das Produkt in
 * einer passenden Einheit geführt wird, sonst die Menge je Scan, bei einer
 * Stückzahl im Code so oft. Siehe Kopf der Datei.
 */
export function scan_menge(
	p: Pick<Produkt, 'menge' | 'einheit'>,
	faktor: number,
	aus_code?: MengeAusCode | null
): { menge: number; anzahl: number; jeScan: number | null } {
	const inhalt = aus_code?.inhalt ? in_einheit(aus_code.inhalt.menge, aus_code.inhalt.einheit, p.einheit) : null;
	if (inhalt !== null && inhalt > 0) return { menge: inhalt, anzahl: 1, jeScan: null };
	const anzahl = Math.min(faktor * (aus_code?.stueck ?? 1), 9999);
	return { menge: p.menge * anzahl, anzahl, jeScan: p.menge };
}

type Gebucht =
	| { art: 'gebucht'; buchung: VorratBuchung; runde: boolean; ausDemWagen: boolean; aufDieListe: boolean; doppelt: boolean }
	| { art: 'leer' | 'schon_eingeraeumt' | 'schon_da' | 'uebersprungen' };

/** Bucht einen Scan eines zugeordneten Produkts. In einer Transaktion. */
async function produkt_buchen(p: Produkt & { lebensmittelId: string }, e: Buchen): Promise<{ g: Gebucht; liste: boolean }> {
	return db.transaction(async (tx) => {
		await bon_sperren(tx);
		if (e.schluessel) {
			const [da] = await tx.select().from(vorratBuchung).where(eq(vorratBuchung.schluessel, e.schluessel)).limit(1);
			if (da) return { g: { art: 'gebucht', buchung: da, runde: false, ausDemWagen: false, aufDieListe: false, doppelt: true }, liste: false };
		}
		// Hat inzwischen jemand zwei Lebensmittel zusammengelegt, gehört der Code jetzt zum anderen. Und trägt es im selben Moment jemand von Hand ein, steht es sonst zweimal da.
		const [jetzt] = await tx.select({ lebensmittelId: produkt.lebensmittelId }).from(produkt).where(eq(produkt.id, p.id));
		if (jetzt?.lebensmittelId) p = { ...p, lebensmittelId: jetzt.lebensmittelId };
		await lebensmittel_sperren(tx, [p.lebensmittelId]);
		let richtung: 'ein' | 'aus';
		let k: typeof kauf.$inferSelect | null = null;
		let runde = false;

		if (e.richtung === 'auto') {
			const seit = new Date(e.zeit.getTime() - FRISCH_MS);
			k = await offener_kauf(p.lebensmittelId, seit, tx);
			if (k) {
				richtung = 'ein';
				runde = true;
			} else if (await schon_gebuchter_kauf(p.lebensmittelId, seit, tx)) {
				return { g: { art: 'schon_eingeraeumt' }, liste: false };
			} else {
				richtung = 'aus';
			}
		} else if (e.richtung === 'ein') {
			richtung = 'ein';
			k = await offener_kauf(p.lebensmittelId, new Date(e.zeit.getTime() - RUNDE_KAUF_MS), tx);
		} else {
			richtung = 'aus';
		}
		if (richtung === 'aus' && e.nurZugang) return { g: { art: 'uebersprungen' }, liste: false };

		const faktor = e.faktor > 0 && e.faktor <= 99 ? e.faktor : 1;
		const sm = scan_menge(p, faktor, e.mengeAusCode);
		const menge = sm.menge * (richtung === 'ein' ? 1 : -1);
		const station = e.geraet === 'station';
		const st = e.station ?? (await station_vorgabe(tx));
		const zeile = await zeile_waehlen(p.lebensmittelId, p.einheit, richtung, station ? st.ort : null, tx, e.charge);
		if (richtung === 'aus' && !zeile) return { g: { art: 'leer' }, liste: false };

		// Einräumen eines frischen Kaufs: Der Posten geht aus dem Wagen (styr-intern #69).
		let postenZurueck: unknown = null;
		if (k?.postenId) {
			const [weg] = await tx
				.delete(einkaufsposten)
				.where(and(eq(einkaufsposten.id, k.postenId), eq(einkaufsposten.erledigt, true)))
				.returning();
			postenZurueck = weg ?? null;
		}

		const r = await buchen(
			{
				vorratId: zeile ?? undefined,
				neu: { lebensmittelId: p.lebensmittelId, einheit: p.einheit, ort: p.ort ?? st.ort },
				menge,
				quelle: e.geraet,
				station: station ? st.name : null,
				benutzerId: e.benutzerId,
				produktId: p.id,
				schluessel: e.schluessel,
				anzahl: sm.anzahl,
				jeScan: sm.jeScan,
				kaufId: k?.id ?? null,
				postenZurueck,
				zeitpunkt: e.zeit,
				charge: e.charge
			},
			tx
		);
		if (r.art === 'leer') return { g: { art: 'leer' }, liste: false };
		if (r.art === 'schon_da') {
			// Der Posten bleibt im Wagen: Nichts ist gebucht, die Transaktion rollt nichts zurück.
			if (postenZurueck) await tx.insert(einkaufsposten).values(postenZurueck as typeof einkaufsposten.$inferInsert).onConflictDoNothing();
			return { g: { art: 'schon_da' }, liste: false };
		}
		if (r.doppelt) return { g: { art: 'gebucht', buchung: r.buchung, runde: false, ausDemWagen: false, aufDieListe: false, doppelt: true }, liste: false };

		if (k) {
			await tx
				.update(kauf)
				.set({ eingeraeumtAm: new Date(), eingeraeumtDurch: e.geraet })
				.where(eq(kauf.id, k.id));
		}
		// Hat ein Kassenbon dieselbe Ware schon eingeräumt, gilt der Scan, und die Buchung des Bons schrumpft.
		if (richtung === 'ein') await verrechnen(tx, r.buchung.id);
		const nachkauf = richtung === 'aus' ? await nachkauf_pruefen(r.buchung, tx) : null;
		const [buchung] = nachkauf
			? await tx.select().from(vorratBuchung).where(eq(vorratBuchung.id, r.buchung.id))
			: [r.buchung];
		return {
			g: { art: 'gebucht', buchung, runde, ausDemWagen: postenZurueck !== null, aufDieListe: nachkauf !== null, doppelt: false },
			liste: postenZurueck !== null || nachkauf !== null
		};
	});
}

/** Siehe Kopf der Datei. Meldet Änderungen selbst (Live-Abgleich). */
export async function scan_verarbeiten(e: ScanEingabe): Promise<ScanErgebnis> {
	const zeit = zeit_pruefen(e.zeit);

	// Derselbe Schlüssel zweimal (Nachsenden ohne Antwort): erstes Ergebnis.
	const [frueher] = await db.select().from(vorratBuchung).where(eq(vorratBuchung.schluessel, e.schluessel)).limit(1);
	if (frueher) {
		return { art: 'gebucht', buchung: await buchung_anzeigen(frueher), runde: false, ausDemWagen: false, aufDieListe: false, doppelt: true };
	}
	const [wartet] = await db.select({ id: scanEingang.id }).from(scanEingang).where(eq(scanEingang.schluessel, e.schluessel)).limit(1);
	if (wartet) return { art: 'eingang', code: gtin_anzeigen(e.gtin) };

	const geraet = e.geraet ?? 'station';
	const p = await produkt_zum_code(e.gtin);
	if (!p.lebensmittelId) {
		if (e.nachgesendet) {
			await in_den_eingang(p.id, e.richtung, e.faktor ?? 1, e.schluessel, zeit, geraet, e.station?.name);
			return { art: 'eingang', code: gtin_anzeigen(e.gtin) };
		}
		return { art: 'unbekannt', produkt: await produkt_anzeigen(p, db, e.mengeAusCode) };
	}

	const [l] = await db.select({ name: lebensmittel.name }).from(lebensmittel).where(eq(lebensmittel.id, p.lebensmittelId));
	const { g, liste } = await produkt_buchen(p as Produkt & { lebensmittelId: string }, {
		richtung: e.richtung,
		faktor: e.faktor ?? 1,
		zeit,
		schluessel: e.schluessel,
		benutzerId: e.benutzerId ?? null,
		geraet,
		station: e.station,
		charge: merkmale_aus_code(e.charge),
		mengeAusCode: e.mengeAusCode
	});
	if (g.art === 'gebucht') {
		if (!g.doppelt) {
			vorrat_geaendert(liste);
			ereignis_melden({
				art: 'station_scan',
				daten: {
					station: g.buchung.station,
					lebensmittel_id: g.buchung.lebensmittelId,
					name: l?.name ?? '?',
					aktion: g.buchung.menge >= 0 ? 'einraeumen' : 'entnehmen',
					menge: Math.abs(g.buchung.menge),
					einheit: g.buchung.einheit
				}
			});
		}
		return { ...g, buchung: await buchung_anzeigen(g.buchung) };
	}
	if (g.art === 'schon_eingeraeumt') return { art: 'schon_eingeraeumt', name: l?.name ?? '?', produktId: p.id };
	if (g.art === 'schon_da') return { art: 'schon_da', name: l?.name ?? '?', produktId: p.id };
	return { art: 'leer', name: l?.name ?? '?', produktId: p.id };
}

/** Legt einen Scan in den Eingang (Später zuordnen, oder nachgesendet und unbekannt). */
export async function in_den_eingang(
	produktId: string,
	richtung: Richtung,
	faktor: number,
	schluessel: string | null,
	zeit = new Date(),
	geraet: Geraet = 'station',
	stationsname: string = STATION_NAME
) {
	await db
		.insert(scanEingang)
		.values({
			produktId,
			richtung,
			anzahl: faktor > 0 && faktor <= 99 ? faktor : 1,
			schluessel,
			station: geraet === 'station' ? stationsname : null,
			gescanntAm: zeit
		})
		.onConflictDoNothing();
	vorrat_geaendert();
}

export type Zuordnung = {
	produktId: string;
	/** Vorhandenes Lebensmittel … */
	lebensmittelId?: string | null;
	/** … oder ein neues mit diesem Namen (über `lebensmittel_finden`). */
	neuerName?: string | null;
	menge: number;
	einheit: string;
	ort?: string | null;
};

export class ZuordnungsFehler extends Fachfehler {}

/** „1 Dose“, „500 g“, „6“ → Menge und Einheit je Scan; ohne Einheit eine Packung. */
export function je_scan_lesen(w: FormDataEntryValue | null): { menge: number; einheit: string } {
	const { menge, einheit } = menge_zerlegen(String(w ?? ''));
	return { menge: menge ?? NaN, einheit: einheit_grundform(einheit?.trim() || 'Packung') };
}

/** Merkt sich, was ein Code bei uns ist (styr-intern #66, #68). Alte Buchungen bleiben, wie sie sind. */
export async function produkt_zuordnen(z: Zuordnung): Promise<Produkt> {
	if (!(z.menge > 0) || z.menge > 100000) throw new ZuordnungsFehler('Bitte eine Menge über null.');
	const einheit = z.einheit.trim();
	if (!einheit || einheit.length > 30) throw new ZuordnungsFehler('Bitte eine Einheit wählen.');
	let lebensmittelId = z.lebensmittelId ?? null;
	if (!lebensmittelId) {
		const name = (z.neuerName ?? '').trim();
		if (!name || name.length > 80) throw new ZuordnungsFehler('Bitte ein Lebensmittel wählen.');
		lebensmittelId = (await lebensmittel_finden(name, einheit)).id;
	} else {
		const [l] = await db.select({ id: lebensmittel.id }).from(lebensmittel).where(eq(lebensmittel.id, lebensmittelId));
		if (!l) throw new ZuordnungsFehler('Dieses Lebensmittel gibt es nicht mehr.');
	}
	const ort = (await ort_gueltig(z.ort)) ? z.ort! : null;
	const [vorher] = await db.select({ lebensmittelId: produkt.lebensmittelId }).from(produkt).where(eq(produkt.id, z.produktId));
	const [p] = await db
		.update(produkt)
		.set({ lebensmittelId, menge: z.menge, einheit, ort })
		.where(eq(produkt.id, z.produktId))
		.returning();
	if (!p) throw new ZuordnungsFehler('Diesen Code gibt es nicht mehr.');
	// Neu zugeordnet („Falsches Produkt?“): Ein falsch angelegtes Lebensmittel,
	// an dem jetzt nichts mehr hängt, soll nicht in den Vorschlägen bleiben.
	if (vorher?.lebensmittelId && vorher.lebensmittelId !== lebensmittelId) await waise_entfernen(vorher.lebensmittelId);
	return p;
}

/**
 * Eingang abarbeiten (styr-intern #71): Das Produkt zuordnen und nachbuchen,
 * was beim Einräumen gescannt wurde. Entnahmen werden nur zugeordnet –
 * sie stammen aus der Zeit vor der Station, und −1 träfe vielleicht
 * eine Zeile, die es nicht gibt. Gibt zurück, wie viele Scans gebucht
 * wurden.
 */
export async function eingang_zuordnen(z: Zuordnung, benutzerId: string | null): Promise<number> {
	const p = await produkt_zuordnen(z);
	const wartend = await db.select().from(scanEingang).where(eq(scanEingang.produktId, p.id)).orderBy(scanEingang.gescanntAm);
	let gebucht = 0;
	let liste = false;
	for (const w of wartend) {
		if (w.richtung !== 'aus') {
			const r = await produkt_buchen(p as Produkt & { lebensmittelId: string }, {
				richtung: w.richtung === 'ein' ? 'ein' : 'auto',
				faktor: w.anzahl,
				zeit: w.gescanntAm,
				schluessel: w.schluessel ?? `eingang:${w.id}`,
				benutzerId,
				nurZugang: true,
				geraet: w.station ? 'station' : 'kamera'
			});
			if (r.g.art === 'gebucht' && !r.g.doppelt) gebucht++;
			liste ||= r.liste;
		}
		await db.delete(scanEingang).where(eq(scanEingang.id, w.id));
	}
	vorrat_geaendert(liste);
	return gebucht;
}

/** Was im Eingang wartet, je Code zusammengefasst. */
export async function eingang_lesen() {
	const zeilen = await db
		.select({
			id: scanEingang.id,
			produktId: scanEingang.produktId,
			richtung: scanEingang.richtung,
			anzahl: scanEingang.anzahl,
			gescanntAm: scanEingang.gescanntAm,
			code: produkt.code,
			bezeichnung: produkt.bezeichnung,
			marke: produkt.marke
		})
		.from(scanEingang)
		.innerJoin(produkt, eq(scanEingang.produktId, produkt.id))
		.orderBy(desc(scanEingang.gescanntAm));
	const je = new Map<
		string,
		{ produktId: string; code: string; bezeichnung: string | null; marke: string | null; scans: number; zuletzt: string; foto: ProduktFoto | null }
	>();
	for (const z of zeilen) {
		const e = je.get(z.produktId);
		if (e) e.scans += 1;
		else
			je.set(z.produktId, {
				produktId: z.produktId,
				code: gtin_anzeigen(z.code),
				bezeichnung: z.bezeichnung,
				marke: z.marke,
				scans: 1,
				zuletzt: z.gescanntAm.toISOString(),
				foto: null
			});
	}
	const fotos = await fotos_von([...je.keys()]);
	return [...je.values()].map((e) => ({ ...e, foto: fotos.get(e.produktId) ?? null }));
}

/**
 * Rückgängig an der Station: eine bestimmte Buchung, oder (Befehlskarte)
 * die letzte der Station, die noch nicht zurückgenommen ist und nicht
 * älter als `RUECKGAENGIG_MS`.
 */
export async function station_rueckgaengig(buchungId: string | null, stationsname?: string): Promise<BuchungAnzeige | null> {
	let id = buchungId;
	if (!id) {
		const [letzte] = await db
			.select({ id: vorratBuchung.id })
			.from(vorratBuchung)
			.where(
				and(
					eq(vorratBuchung.quelle, 'station'),
					stationsname ? eq(vorratBuchung.station, stationsname) : undefined,
					isNull(vorratBuchung.zurueckgenommenAm),
					gte(vorratBuchung.zeitpunkt, new Date(Date.now() - RUECKGAENGIG_MS))
				)
			)
			.orderBy(desc(vorratBuchung.zeitpunkt))
			.limit(1);
		if (!letzte) return null;
		id = letzte.id;
	}
	const r = await zuruecknehmen(id);
	if (r.art !== 'zurueck' || !r.buchung) return null;
	vorrat_geaendert(r.liste);
	return buchung_anzeigen(r.buchung);
}
