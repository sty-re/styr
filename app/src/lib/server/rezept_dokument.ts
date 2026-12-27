/**
 * Rezepte lesen und sichern (2026-12-23). Alles, was ein Rezept ändert,
 * geht durch `dokument_sichern()`: Editor, Import, Aufnahme und
 * Schnittstelle. Nicht in einer Seite an `rezept_schritt` oder
 * `rezept_zutat` vorbei schreiben.
 *
 * - **Version:** Wer sichert, sagt, welchen Stand er kennt. Hat
 *   inzwischen jemand anderes gesichert, ändert sich nichts und er
 *   bekommt den aktuellen Stand.
 * - **Ids** vergibt, wer den Eintrag anlegt, und sie bleiben. Eine Id,
 *   die zu einem anderen Rezept gehört, wird abgelehnt.
 * - **Lebensmittel** ohne Id sucht oder legt `lebensmittel_finden()` an,
 *   vor der Transaktion (PGlite hat nur eine Verbindung). Was kein
 *   Lebensmittel ist („Salz und Pfeffer“), bleibt Freitext.
 * - **Fassungen:** Festgehalten wird der Stand davor, wenn die letzte
 *   Änderung über 30 Minuten her ist, von jemand anderem kam oder einen
 *   anderen Anlass hatte. So gibt es eine je Bearbeitung und nicht eine
 *   je Tastendruck.
 */
import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, ne, not, notInArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { isDeepStrictEqual } from 'node:util';
import {
	DokumentFehler,
	alle_fotos,
	alle_zutaten,
	dokument_pruefen,
	grenzen_fuer,
	neues_dokument,
	type Anlass,
	type Fassungsinhalt,
	type Grenzen,
	type Rezeptdokument,
	type Zutatzeile
} from '#lib/rezept_dokument';
import { einheit_waehlen, name_aufraeumen } from '#lib/eingabe';
import { einheit_grundform } from '#lib/menge';
import { LESART, berichtigt } from '#lib/schritt_details';
import { ist_freitext } from '#lib/rezept_lesen';
import { rezept_leer } from '#lib/rezept_bearbeiten';
import { ist_uuid } from '#lib/uuid';
import { db } from './db';
import { aufnahme, aufnahmeHandlung, benutzer, lebensmittel, rezept, rezeptFassung, rezeptSchritt, rezeptSchrittBild, rezeptZutat } from './db/schema';
import { gebinde_im_namen, lebensmittel_finden } from './lebensmittel';
import { melden } from './live';
import { fotos_aufraeumen } from './schrittbilder';
import type { Abfrage } from './vorrat';

const FASSUNG_NACH_MS = 30 * 60_000;
/** So tief dürfen Rezepte ineinander stecken. */
export const HOECHSTENS_TIEF = 5;
/** So viele Schritte darf ein Rezept mit den Rezepten haben, die in ihm stecken. */
const HOECHSTENS_ENTFALTET = 500;
/** So viele Sicherungen merkt sich ein Rezept. Mehr macht der Editor nicht, ohne zwischendurch eine Antwort zu bekommen. */
const SICHERUNGEN_GEMERKT = 20;
/** Ein nicht übernommener Stand soll nie an seiner Länge scheitern: Er läge sonst nirgends. */
export const FASSUNG_GRENZEN: Grenzen = { schritte: 1000, zutaten: 2000, text: 20_000 };

export type Dokumentstand = {
	id: string;
	version: number;
	entwurf: boolean;
	varianteVon: string | null;
	geaendertAm: Date;
	geaendertVon: string | null;
	geaendertAnlass: string | null;
	/** Womit Zeit und Hitze gelesen sind (`LESART`). `dokument` ist schon berichtigt. */
	lesart: number;
	dokument: Rezeptdokument;
	/** Die letzten Sicherungen, die der Editor nummeriert hat, siehe `rezept.sicherungen`. */
	sicherungen: { id: string; version: number }[];
	/** Bild-Id → Format. Die Waage kann nur JPEG. */
	bildtypen: Record<string, string>;
};

/* --- Lesen ----------------------------------------------------------- */

const gleich = <T>(x: T): T => x;
const neu_gelesen = <D extends Rezeptdokument>(d: D): D => ({ ...d, schritte: d.schritte.map(berichtigt) });

/** Mehrere Rezepte mit drei Abfragen, `null` heißt alle. Was es nicht gibt, fehlt. */
export async function dokumente_lesen(ids: string[] | null, q: Abfrage = db): Promise<Dokumentstand[]> {
	if (ids?.length === 0) return [];
	const koepfe = await q
		.select()
		.from(rezept)
		.where(ids ? inArray(rezept.id, ids) : undefined);
	const schritte = await q
		.select({ s: rezeptSchritt, bildTyp: rezeptSchrittBild.typ })
		.from(rezeptSchritt)
		.leftJoin(rezeptSchrittBild, eq(rezeptSchrittBild.id, rezeptSchritt.bildId))
		.where(ids ? inArray(rezeptSchritt.rezeptId, ids) : undefined)
		.orderBy(asc(rezeptSchritt.position), asc(rezeptSchritt.id));
	const zutaten = await q
		.select({ z: rezeptZutat, name: lebensmittel.name })
		.from(rezeptZutat)
		.leftJoin(lebensmittel, eq(lebensmittel.id, rezeptZutat.lebensmittelId))
		.where(ids ? inArray(rezeptZutat.rezeptId, ids) : undefined)
		.orderBy(asc(rezeptZutat.position), asc(rezeptZutat.id));

	const staende = new Map(
		koepfe.map((r): [string, Dokumentstand] => [
			r.id,
			{
				id: r.id,
				version: r.version,
				entwurf: r.entwurf,
				varianteVon: r.varianteVon,
				geaendertAm: r.geaendertAm,
				geaendertVon: r.geaendertVon,
				geaendertAnlass: r.geaendertAnlass,
				lesart: r.lesart,
				dokument: {
					titel: r.titel,
					beschreibung: r.beschreibung,
					portionen: r.portionen,
					dauer_minuten: r.dauerMinuten,
					quelle: r.quelle,
					bildId: r.bildId,
					schritte: [],
					zutaten: [],
					fraglich: r.fraglich
				},
				sicherungen: r.sicherungen,
				bildtypen: {}
			}
		])
	);
	const aeltere = new Set(koepfe.filter((r) => r.lesart < LESART).map((r) => r.id));
	const je_schritt = new Map<string, Zutatzeile[]>();
	for (const { s, bildTyp } of schritte) {
		const stand = staende.get(s.rezeptId);
		if (!stand) continue;
		const eigene: Zutatzeile[] = [];
		je_schritt.set(s.id, eigene);
		if (s.bildId && bildTyp) stand.bildtypen[s.bildId] = bildTyp;
		stand.dokument.schritte.push({
			id: s.id,
			abschnitt: s.abschnitt,
			...(aeltere.has(s.rezeptId) ? berichtigt : gleich)({ text: s.text, dauer_s: s.dauerSekunden, grad: s.grad, hitze: s.hitze }),
			laeuft_allein: s.laeuftAllein,
			platz: s.platz,
			nach: s.nach,
			bildId: s.bildId,
			unterrezept: s.unterrezeptId ? { id: s.unterrezeptId, faktor: s.unterrezeptFaktor } : null,
			dauer_gemessen_s: s.dauerGemessenS,
			zutaten: eigene
		});
	}
	for (const { z, name } of zutaten)
		(je_schritt.get(z.schrittId ?? '') ?? staende.get(z.rezeptId)?.dokument.zutaten)?.push({
			id: z.id,
			lebensmittelId: z.lebensmittelId,
			// Der Name kommt aus dem Lebensmittel: Wird es umbenannt, stimmt das Rezept mit.
			name: name ?? z.freitext ?? '',
			menge: z.menge,
			einheit: z.einheit,
			skaliert: z.skaliert,
			ersatz: z.ersatz,
			gemessen: z.gemessen
		});
	return [...staende.values()];
}

export async function dokument_lesen(id: string, q: Abfrage = db): Promise<Dokumentstand | null> {
	if (!ist_uuid(id)) return null;
	return (await dokumente_lesen([id], q))[0] ?? null;
}

/* --- Vor dem Schreiben ----------------------------------------------- */

const zutaten_aendern = (d: Rezeptdokument, wie: (z: Zutatzeile) => Zutatzeile): Rezeptdokument => ({
	...d,
	schritte: d.schritte.map((s) => ({ ...s, zutaten: s.zutaten.map(wie) })),
	zutaten: d.zutaten.map(wie)
});

/** Zeigt etwas auf eine Zeile, die es nicht (mehr) gibt, meldet Postgres 23503. */
const fehlt_etwas = (f: unknown) => (f as { code?: string })?.code === '23503' || (f as { cause?: { code?: string } })?.cause?.code === '23503';

/** Legt jemand in diesem Moment zwei Lebensmittel zusammen, gibt es das eben gefundene beim Schreiben nicht mehr. Dann noch einmal von vorn, mit neu gesuchten Namen. */
async function notfalls_zweimal<T>(tun: () => Promise<T>): Promise<T> {
	try {
		return await tun();
	} catch (f) {
		if (!fehlt_etwas(f)) throw f;
		return tun();
	}
}

/** Gibt jeder Zutat ihr Lebensmittel. Läuft über `db`, also nie in einer Transaktion aufrufen. */
async function lebensmittel_zuordnen(d: Rezeptdokument, bisher: Rezeptdokument | null): Promise<Rezeptdokument> {
	const zutaten = alle_zutaten(d);
	const genannt = [...new Set(zutaten.flatMap((z) => z.lebensmittelId ?? []))];
	const bekannt = new Set(
		genannt.length > 0
			? (await db.select({ id: lebensmittel.id }).from(lebensmittel).where(inArray(lebensmittel.id, genannt))).map((l) => l.id)
			: []
	);
	const vorher = new Map(bisher ? alle_zutaten(bisher).map((z) => [z.id, z]) : []);
	const neu = new Map<string, Zutatzeile>();
	for (const z of zutaten) {
		const einheit = einheit_grundform(z.einheit);
		const alt = vorher.get(z.id);
		if (z.lebensmittelId && bekannt.has(z.lebensmittelId)) neu.set(z.id, { ...z, einheit });
		else if (!z.name || (alt && !alt.lebensmittelId && alt.name === z.name) || ist_freitext(z.name))
			neu.set(z.id, { ...z, einheit, lebensmittelId: null });
		else {
			const name = name_aufraeumen(z.name);
			const ganz = await gebinde_im_namen(name, einheit);
			if (ganz) {
				neu.set(z.id, { ...z, name: ganz.name, lebensmittelId: ganz.id, einheit: einheit_waehlen(z.menge, null, ganz.standardEinheit) });
				continue;
			}
			const l = await lebensmittel_finden(name, einheit);
			neu.set(z.id, { ...z, lebensmittelId: l.id, einheit: einheit_waehlen(z.menge, einheit, l.standardEinheit) });
		}
	}
	return zutaten_aendern(d, (z) => neu.get(z.id)!);
}

/** Kein Eintrag darf einem anderen Rezept gehören, sonst wanderte er beim Schreiben herüber. */
async function fremde_ids_ablehnen(tx: Abfrage, id: string, d: Rezeptdokument) {
	for (const [tabelle, ids] of [
		[rezeptSchritt, d.schritte.map((s) => s.id)],
		[rezeptZutat, alle_zutaten(d).map((z) => z.id)]
	] as const) {
		if (ids.length === 0) continue;
		const [fremd] = await tx
			.select({ id: tabelle.id })
			.from(tabelle)
			.where(and(inArray(tabelle.id, ids), ne(tabelle.rezeptId, id)))
			.limit(1);
		if (fremd) throw new DokumentFehler('Ein Eintrag gehört zu einem anderen Rezept.');
	}
}

/** Ein Foto, das es hier nicht (mehr) gibt oder das zu einem anderen Rezept gehört, fällt weg. */
async function fotos_pruefen(tx: Abfrage, id: string, d: Rezeptdokument): Promise<Rezeptdokument> {
	const ids = alle_fotos(d);
	if (ids.length === 0) return d;
	const eigene = new Set(
		(
			await tx
				.select({ id: rezeptSchrittBild.id })
				.from(rezeptSchrittBild)
				.where(and(inArray(rezeptSchrittBild.id, ids), eq(rezeptSchrittBild.rezeptId, id)))
		).map((b) => b.id)
	);
	const da = (b: string | null) => (b && eigene.has(b) ? b : null);
	return { ...d, bildId: da(d.bildId), schritte: d.schritte.map((s) => (s.bildId && !eigene.has(s.bildId) ? { ...s, bildId: null } : s)) };
}

/** Wer ein Rezept in ein anderes setzt oder eins löscht, das in einem steckt, ist damit allein. */
const unterrezepte_sperren = (tx: Abfrage) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('styr:unterrezepte'))`);

/**
 * Rezepte im Rezept: Es muss sie geben, keins steckt in sich selbst, und
 * das Ganze bleibt überschaubar. Ein Entwurf kommt nicht neu hinein.
 */
async function unterrezepte_pruefen(tx: Abfrage, id: string, d: Rezeptdokument, bisher: Rezeptdokument | null) {
	const ids = [...new Set(d.schritte.flatMap((s) => s.unterrezept?.id ?? []))];
	if (ids.length > 0) {
		// Sonst könnten zwei Rezepte zur selben Zeit einander aufnehmen.
		await unterrezepte_sperren(tx);
		const da = await tx.select({ id: rezept.id, entwurf: rezept.entwurf }).from(rezept).where(inArray(rezept.id, ids));
		const nr = d.schritte.findIndex((s) => s.unterrezept && !da.some((r) => r.id === s.unterrezept!.id));
		if (nr >= 0) throw new DokumentFehler(`Das Rezept in Schritt ${nr + 1} gibt es nicht mehr.`);
		const schon = new Set(bisher?.schritte.map((s) => s.unterrezept?.id));
		const roh = d.schritte.findIndex((s) => s.unterrezept && !schon.has(s.unterrezept.id) && da.some((r) => r.entwurf && r.id === s.unterrezept!.id));
		if (roh >= 0) throw new DokumentFehler(`Das Rezept in Schritt ${roh + 1} ist noch ein Entwurf.`);
	}
	const kanten = await tx
		.select({ von: rezeptSchritt.rezeptId, nach: rezeptSchritt.unterrezeptId, n: sql<number>`count(*)::int` })
		.from(rezeptSchritt)
		.where(ne(rezeptSchritt.rezeptId, id))
		.groupBy(rezeptSchritt.rezeptId, rezeptSchritt.unterrezeptId);
	kanten.push(...d.schritte.map((s) => ({ von: id, nach: s.unterrezept?.id ?? null, n: 1 })));

	const je_rezept = new Map<string, typeof kanten>();
	for (const k of kanten) je_rezept.set(k.von, [...(je_rezept.get(k.von) ?? []), k]);
	const fertig = new Map<string, { tief: number; schritte: number }>();
	const offen = new Set<string>();
	const messen = (r: string): { tief: number; schritte: number } => {
		const schon = fertig.get(r);
		if (schon) return schon;
		if (offen.has(r)) throw new DokumentFehler('Ein Rezept kann nicht in sich selbst stecken.');
		offen.add(r);
		const m = { tief: 0, schritte: 0 };
		for (const { nach, n } of je_rezept.get(r) ?? []) {
			const innen = nach ? messen(nach) : null;
			if (innen) m.tief = Math.max(m.tief, innen.tief + 1);
			m.schritte += n * (1 + (innen?.schritte ?? 0));
		}
		offen.delete(r);
		fertig.set(r, m);
		if (m.tief > HOECHSTENS_TIEF) throw new DokumentFehler(`Rezepte lassen sich höchstens ${HOECHSTENS_TIEF} Ebenen tief verschachteln.`);
		if (m.tief > 0 && m.schritte > HOECHSTENS_ENTFALTET)
			throw new DokumentFehler(`Mit den Rezepten darin werden es zu viele Schritte, höchstens ${HOECHSTENS_ENTFALTET}.`);
		return m;
	};
	// Gemessen wird dieses Rezept und jedes, in dem es steckt.
	const betroffen = new Set([id]);
	for (const r of betroffen) for (const k of kanten) if (k.nach === r) betroffen.add(k.von);
	for (const r of betroffen) messen(r);
}

/* --- Schreiben ------------------------------------------------------- */

/** Für `on conflict do update`: alle Spalten außer der Id bekommen den neuen Wert. */
const neue_werte = (tabelle: PgTable) =>
	Object.fromEntries(
		Object.entries(getTableColumns(tabelle))
			.filter(([name]) => name !== 'id')
			.map(([name, spalte]): [string, SQL] => [name, sql.raw(`excluded."${spalte.name}"`)])
	);

/** Bringt Schritte und Zutaten in die Tabellen. Was nicht mehr im Dokument steht, geht. */
export async function zeilen_schreiben(tx: Abfrage, id: string, d: Rezeptdokument) {
	const schritte = d.schritte.map((s, position) => ({
		id: s.id,
		rezeptId: id,
		position,
		abschnitt: s.abschnitt,
		text: s.text,
		dauerSekunden: s.dauer_s,
		laeuftAllein: s.laeuft_allein,
		platz: s.platz,
		grad: s.grad,
		hitze: s.hitze,
		nach: s.nach,
		bildId: s.bildId,
		unterrezeptId: s.unterrezept?.id ?? null,
		unterrezeptFaktor: s.unterrezept?.faktor ?? 1,
		dauerGemessenS: s.dauer_gemessen_s
	}));
	const zutaten = [
		...d.schritte.flatMap((s) => s.zutaten.map((z) => ({ z, schrittId: s.id as string | null }))),
		...d.zutaten.map((z) => ({ z, schrittId: null }))
	].map(({ z, schrittId }, position) => ({
		id: z.id,
		rezeptId: id,
		schrittId,
		lebensmittelId: z.lebensmittelId,
		freitext: z.lebensmittelId ? null : z.name || null,
		menge: z.menge,
		einheit: z.einheit,
		position,
		skaliert: z.skaliert,
		ersatz: z.ersatz,
		gemessen: z.gemessen
	}));

	if (schritte.length > 0)
		await tx
			.insert(rezeptSchritt)
			.values(schritte)
			.onConflictDoUpdate({ target: rezeptSchritt.id, set: neue_werte(rezeptSchritt), setWhere: eq(rezeptSchritt.rezeptId, id) });
	if (zutaten.length > 0)
		await tx
			.insert(rezeptZutat)
			.values(zutaten)
			.onConflictDoUpdate({ target: rezeptZutat.id, set: neue_werte(rezeptZutat), setWhere: eq(rezeptZutat.rezeptId, id) });
	const uebrig = (spalte: typeof rezeptSchritt.id | typeof rezeptZutat.id, ids: string[]) =>
		ids.length > 0 ? notInArray(spalte, ids) : undefined;
	await tx.delete(rezeptZutat).where(and(eq(rezeptZutat.rezeptId, id), uebrig(rezeptZutat.id, zutaten.map((z) => z.id))));
	await tx.delete(rezeptSchritt).where(and(eq(rezeptSchritt.rezeptId, id), uebrig(rezeptSchritt.id, schritte.map((s) => s.id))));
}

const kopf = (d: Rezeptdokument) => ({
	titel: d.titel,
	beschreibung: d.beschreibung,
	portionen: d.portionen,
	dauerMinuten: d.dauer_minuten,
	quelle: d.quelle,
	bildId: d.bildId,
	fraglich: d.fraglich,
	lesart: LESART
});

/** Derselbe Inhalt? Namen zählen nur, wo kein Lebensmittel dahintersteht. */
function gleicher_inhalt(a: Rezeptdokument, b: Rezeptdokument): boolean {
	const ohne = (d: Rezeptdokument) => zutaten_aendern(d, (z) => (z.lebensmittelId ? { ...z, name: '' } : z));
	return isDeepStrictEqual(ohne(a), ohne(b));
}

export type Gesichert =
	| { art: 'gesichert'; stand: Dokumentstand }
	/** Inzwischen hat jemand anderes gesichert. `stand` ist, was jetzt gilt. */
	| { art: 'veraltet'; stand: Dokumentstand }
	| { art: 'fehlt' };

/**
 * Sichert ein Rezept im Ganzen. Wirft `DokumentFehler` mit einem Satz,
 * wenn das Dokument nicht stimmt. Ändert es nichts, bleibt auch die
 * Version. `fertig` macht aus einem Entwurf ein Rezept.
 *
 * `sicherung` ist die Id, die der Editor dieser Anfrage gibt. Sie steht
 * danach in `sicherungen`. Mit `neue_version` zählt die Version auch ohne
 * Änderung weiter: Dann kann eine frühere Anfrage, von der der Editor nicht
 * weiß, wo sie blieb, nicht nachträglich ankommen.
 */
export async function dokument_sichern(
	id: string,
	dokument: unknown,
	version: number,
	wer: string | null,
	anlass: Anlass,
	{
		fertig = false,
		jetzt = Date.now(),
		dazu,
		sicherung,
		neue_version = false,
		immer_fassung = false,
		wie
	}: {
		fertig?: boolean;
		jetzt?: number;
		/** Läuft in derselben Transaktion nach dem Schreiben, auch wenn sich am Rezept nichts geändert hat. */
		dazu?: (tx: Abfrage) => Promise<void>;
		sicherung?: string;
		neue_version?: boolean;
		/** Der Stand davor wird eine Fassung, auch wenn dieselbe Person eben erst gesichert hat. Mit einem Namen heißt sie so und bleibt auch nach einer Aufnahme. */
		immer_fassung?: boolean | string;
		/** Ein früherer Stand dieses Rezepts: So groß darf es wieder werden. */
		wie?: Rezeptdokument;
	} = {}
): Promise<Gesichert> {
	const vorab = await dokument_lesen(id);
	if (!vorab) return { art: 'fehlt' };
	if (vorab.version !== version) return { art: 'veraltet', stand: vorab };
	let geprueft = dokument_pruefen(dokument, grenzen_fuer(vorab.dokument, wie ?? null), vorab.dokument.bildId, vorab.dokument.fraglich);
	// War der Editor schon vor der neuen Lesart offen, schickt er noch die alten Werte.
	if (vorab.lesart < LESART) geprueft = neu_gelesen(geprueft);
	const entwurf = vorab.entwurf && !fertig;
	if (!entwurf && !geprueft.titel) throw new DokumentFehler('Ohne Namen geht es nicht.');

	let geaendert = false;
	const ergebnis = await notfalls_zweimal(async () => {
		const zugeordnet = await lebensmittel_zuordnen(geprueft, vorab.dokument);
		return db.transaction(async (tx): Promise<Gesichert> => {
			// Vor der eigenen Zeile: Setzen zwei zugleich ihre Rezepte ineinander, hielte sonst jeder fest, was der andere braucht.
			if (zugeordnet.schritte.some((s) => s.unterrezept)) await unterrezepte_sperren(tx);
			await tx.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, id)).for('update');
			const bisher = await dokument_lesen(id, tx);
			if (!bisher) return { art: 'fehlt' };
			if (bisher.version !== version) return { art: 'veraltet', stand: bisher };

			await fremde_ids_ablehnen(tx, id, zugeordnet);
			const neu = await fotos_pruefen(tx, id, zugeordnet);
			const gezaehlt = {
				version: version + 1,
				...(sicherung ? { sicherungen: [...bisher.sicherungen, { id: sicherung, version: version + 1 }].slice(-SICHERUNGEN_GEMERKT) } : {})
			};
			if (entwurf === bisher.entwurf && gleicher_inhalt(neu, bisher.dokument)) {
				await dazu?.(tx);
				if (!neue_version) return { art: 'gesichert', stand: bisher };
				await tx.update(rezept).set({ ...gezaehlt, geaendertAm: bisher.geaendertAm }).where(eq(rezept.id, id));
				return { art: 'gesichert', stand: (await dokument_lesen(id, tx))! };
			}
			await unterrezepte_pruefen(tx, id, neu, bisher.dokument);

			// Wer im Editor „Fertig“ sagt, beendete sonst die Aufnahme, an der gerade jemand kocht.
			if (fertig && bisher.entwurf && anlass !== 'aufnahme' && (await wird_aufgenommen(tx, id)))
				throw new DokumentFehler('Dieses Rezept wird gerade aufgenommen. Fertig wird es dort.');

			await fassung_festhalten(tx, bisher, wer, anlass, jetzt, immer_fassung);
			await zeilen_schreiben(tx, id, neu);
			await tx
				.update(rezept)
				.set({ ...kopf(neu), ...gezaehlt, entwurf, geaendertAm: new Date(jetzt), geaendertVon: wer, geaendertAnlass: anlass })
				.where(eq(rezept.id, id));
			await dazu?.(tx);
			await fotos_aufraeumen(id, tx, jetzt);
			geaendert = true;
			return { art: 'gesichert', stand: (await dokument_lesen(id, tx))! };
		});
	});
	if (geaendert) melden('rezepte');
	return ergebnis;
}

/**
 * Legt ein Rezept an, auch leer als Entwurf. `dazu` läuft in derselben
 * Transaktion vor den Schritten, für Fotos, auf die sie zeigen. `vorlage`
 * ist das Rezept, von dem dieses eine Kopie ist: Was dort ging, geht auch hier.
 * `danach` läuft zum Schluss, ebenfalls darin. `schon_da` läuft zuerst: Nennt
 * es eine Id, gibt es das Rezept schon, und es entsteht keins.
 */
export async function rezept_anlegen(
	dokument: unknown,
	o: {
		wer: string | null;
		entwurf?: boolean;
		varianteVon?: string;
		vorlage?: Rezeptdokument;
		anlass?: Anlass;
		/** Die Id vergibt sonst die Datenbank. */
		id?: string;
		schon_da?: (tx: Abfrage) => Promise<string | null>;
		dazu?: (tx: Abfrage, id: string) => Promise<void>;
		danach?: (tx: Abfrage, id: string) => Promise<void>;
	}
): Promise<string> {
	const geprueft = dokument_pruefen(dokument, grenzen_fuer(o.vorlage ?? null));
	if (!o.entwurf && !geprueft.titel) throw new DokumentFehler('Ohne Namen geht es nicht.');
	const id = await notfalls_zweimal(async () => {
		const zugeordnet = await lebensmittel_zuordnen(geprueft, null);
		return db.transaction(async (tx) => {
			const da = await o.schon_da?.(tx);
			if (da) return da;
			const [r] = await tx
				.insert(rezept)
				.values({
					id: o.id,
					...kopf(zugeordnet),
					// Das Foto gibt es noch nicht, es kommt mit `dazu`.
					bildId: null,
					entwurf: o.entwurf ?? false,
					varianteVon: o.varianteVon,
					angelegtVon: o.wer,
					geaendertVon: o.wer,
					geaendertAnlass: o.anlass ?? 'bearbeitet'
				})
				.returning({ id: rezept.id });
			await o.dazu?.(tx, r.id);
			await fremde_ids_ablehnen(tx, r.id, zugeordnet);
			const d = await fotos_pruefen(tx, r.id, zugeordnet);
			await unterrezepte_pruefen(tx, r.id, d, o.vorlage ?? null);
			await zeilen_schreiben(tx, r.id, d);
			if (d.bildId) await tx.update(rezept).set({ bildId: d.bildId }).where(eq(rezept.id, r.id));
			await o.danach?.(tx, r.id);
			return r.id;
		});
	});
	melden('rezepte');
	return id;
}

/**
 * Legt ein gelöschtes Rezept unter seiner alten Id wieder an, leer und als
 * Entwurf: Jemand hatte noch Änderungen daran. Gibt es es schon wieder,
 * bleibt es, wie es ist. Die Version beginnt so hoch, dass kein Editor von
 * früher zufällig dieselbe hat.
 */
export async function rezept_wieder_anlegen(id: string, wer: string, jetzt = Date.now()): Promise<Dokumentstand> {
	const version = Math.floor((jetzt - Date.UTC(2026, 0, 1)) / 1000);
	const neu = await db
		.insert(rezept)
		.values({ id, ...kopf(neues_dokument()), version, entwurf: true, angelegtVon: wer, geaendertVon: wer, geaendertAnlass: 'bearbeitet' })
		.onConflictDoNothing()
		.returning({ id: rezept.id });
	if (neu.length > 0) melden('rezepte');
	return (await dokument_lesen(id))!;
}

/**
 * Löscht ein Rezept. Wo es in einem anderen steckt, bleibt dort ein
 * Schritt mit seinem Namen stehen.
 */
export async function rezept_loeschen(id: string): Promise<void> {
	if (!ist_uuid(id)) return;
	await db.transaction(async (tx) => {
		await unterrezepte_sperren(tx);
		await zeilen_loeschen(tx, id);
	});
	melden('rezepte');
}

const wird_aufgenommen = async (tx: Abfrage, id: string) => (await tx.select({ id: aufnahme.id }).from(aufnahme).where(eq(aufnahme.rezeptId, id))).length > 0;

/** In einer Transaktion des Aufrufers, der danach `rezepte` meldet. */
export async function zeilen_loeschen(tx: Abfrage, id: string) {
	const [r] = await tx.select({ titel: rezept.titel }).from(rezept).where(eq(rezept.id, id)).for('update');
	if (!r) return;
	const darin = await tx.selectDistinct({ id: rezeptSchritt.rezeptId }).from(rezeptSchritt).where(eq(rezeptSchritt.unterrezeptId, id));
	if (darin.length > 0) {
		await tx
			.update(rezeptSchritt)
			.set({ text: r.titel })
			.where(and(eq(rezeptSchritt.unterrezeptId, id), eq(rezeptSchritt.text, '')));
		await tx
			.update(rezept)
			.set({ version: sql`${rezept.version} + 1` })
			.where(inArray(rezept.id, darin.map((x) => x.id)));
	}
	await tx.delete(rezept).where(eq(rezept.id, id));
}

/**
 * Räumt einen Entwurf weg, in den nie etwas kam. Prüft und löscht in einem
 * Zug: Ein anderer Tab kann gerade sichern. Einer, der gerade aufgenommen
 * wird, geht nur mit `auch_aufnahme`. Gibt zurück, ob er weg ist.
 */
export async function leeren_entwurf_loeschen(id: string, auch_aufnahme = false): Promise<boolean> {
	if (!ist_uuid(id)) return false;
	const weg = await db.transaction(async (tx) => {
		await tx.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, id)).for('update');
		const stand = await dokument_lesen(id, tx);
		if (!stand?.entwurf || !rezept_leer(stand.dokument)) return false;
		if (!auch_aufnahme && (await wird_aufgenommen(tx, id))) return false;
		// Ein Foto kann schon da sein, bevor sein Schritt gesichert ist, und eine Fassung, obwohl der Stand leer ist.
		// Was in einer Aufnahme fotografiert und wieder zurückgenommen wurde, und ihre Zwischenstände, zählen nicht.
		const zurueckgenommen = auch_aufnahme
			? sql`exists (select 1 from ${aufnahmeHandlung} where ${aufnahmeHandlung.handlung} = ${rezeptSchrittBild.id}::text)`
			: sql`false`;
		const zwischenstand = auch_aufnahme ? and(eq(rezeptFassung.anlass, 'aufnahme'), isNull(rezeptFassung.name))! : sql`false`;
		for (const [t, ohne] of [[rezeptSchrittBild, zurueckgenommen], [rezeptFassung, zwischenstand]] as const) {
			if ((await tx.select({ id: t.id }).from(t).where(and(eq(t.rezeptId, id), not(ohne))).limit(1)).length > 0) return false;
		}
		await zeilen_loeschen(tx, id);
		return true;
	});
	if (weg) melden('rezepte');
	return weg;
}

/* --- Fassungen und Varianten ------------------------------------------ */

/** Was in einer Fassung steht, Zeit und Hitze so gelesen wie heute. */
function fassung_auspacken({ lesart = 1, ...inhalt }: Fassungsinhalt): Fassungsinhalt {
	return lesart < LESART ? neu_gelesen(inhalt) : inhalt;
}

async function fassung_festhalten(tx: Abfrage, bisher: Dokumentstand, wer: string | null, anlass: Anlass, jetzt: number, immer: boolean | string) {
	const d = bisher.dokument;
	// Nur ein Name ist noch kein Stand, den jemand zurückwill.
	if (rezept_leer({ ...d, titel: '' })) return;
	const dieselbe_bearbeitung =
		!immer && bisher.geaendertAnlass === anlass && bisher.geaendertVon === wer && jetzt - bisher.geaendertAm.getTime() <= FASSUNG_NACH_MS;
	if (dieselbe_bearbeitung) return;
	const name = typeof immer === 'string' ? immer : null;
	const [letzte] = await tx
		.select({ id: rezeptFassung.id, nr: rezeptFassung.nr, name: rezeptFassung.name, inhalt: rezeptFassung.inhalt })
		.from(rezeptFassung)
		.where(eq(rezeptFassung.rezeptId, bisher.id))
		.orderBy(desc(rezeptFassung.nr))
		.limit(1);
	if (letzte) {
		const { vor_dem_umzug: _, ...inhalt } = fassung_auspacken(letzte.inhalt);
		if (gleicher_inhalt(inhalt, d)) {
			if (name && !letzte.name) await tx.update(rezeptFassung).set({ name }).where(eq(rezeptFassung.id, letzte.id));
			return;
		}
	}
	await tx.insert(rezeptFassung).values({
		rezeptId: bisher.id,
		nr: (letzte?.nr ?? 0) + 1,
		name,
		anlass: (bisher.geaendertAnlass as Anlass | null) ?? 'bearbeitet',
		inhalt: { ...d, lesart: LESART },
		angelegtVon: bisher.geaendertVon,
		// Wann dieser Stand entstanden ist, nicht wann er abgelöst wurde.
		angelegtAm: bisher.geaendertAm
	});
}

/** Die früheren Stände, der neueste zuerst. */
export function fassungen_lesen(rezeptId: string) {
	return db
		.select({
			id: rezeptFassung.id,
			nr: rezeptFassung.nr,
			name: rezeptFassung.name,
			anlass: rezeptFassung.anlass,
			angelegtAm: rezeptFassung.angelegtAm,
			von: benutzer.anzeigename
		})
		.from(rezeptFassung)
		.leftJoin(benutzer, eq(benutzer.id, rezeptFassung.angelegtVon))
		.where(eq(rezeptFassung.rezeptId, rezeptId))
		.orderBy(desc(rezeptFassung.nr));
}

/**
 * Hält einen Stand fest, der nie galt: Zwei haben denselben Schritt
 * geändert, und der andere war schneller. false, wenn es das Rezept nicht
 * gibt. Der aktuelle Stand bleibt, wie er ist.
 *
 * Die Id vergibt der Editor. Kommt sie noch einmal, war die Antwort
 * verloren gegangen oder inzwischen mehr getippt: Es bleibt eine Fassung.
 */
export async function fassung_behalten(rezeptId: string, id: string, dokument: unknown, wer: string, name: string): Promise<boolean> {
	const geprueft = dokument_pruefen(dokument, FASSUNG_GRENZEN);
	if (!ist_uuid(id)) throw new DokumentFehler('Die Fassung hat keine gültige Id.');
	if (!ist_uuid(rezeptId)) return false;
	return db.transaction(async (tx) => {
		const [r] = await tx.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, rezeptId)).for('update');
		if (!r) return false;
		const inhalt = { ...(await fotos_pruefen(tx, rezeptId, geprueft)), lesart: LESART };
		const [schon] = await tx.select().from(rezeptFassung).where(eq(rezeptFassung.id, id));
		if (schon) {
			if (schon.rezeptId !== rezeptId || schon.angelegtVon !== wer) throw new DokumentFehler('Diese Fassung gehört zu etwas anderem.');
			await tx.update(rezeptFassung).set({ inhalt }).where(eq(rezeptFassung.id, id));
			return true;
		}
		const [{ nr }] = await tx
			.select({ nr: sql<number>`coalesce(max(${rezeptFassung.nr}), 0)::int + 1` })
			.from(rezeptFassung)
			.where(eq(rezeptFassung.rezeptId, rezeptId));
		await tx.insert(rezeptFassung).values({ id, rezeptId, nr, name, anlass: 'bearbeitet', inhalt, angelegtVon: wer });
		return true;
	});
}

/** So heißt der Stand, bevor „Sätze glätten“ etwas ändert. Den hält Styr immer fest, auch in derselben Bearbeitung. */
export const VOR_DEM_GLAETTEN = 'Vor dem Glätten';

/** Gibt einer Fassung einen Namen, leer nimmt ihn weg. false, wenn es sie nicht gibt. */
export async function fassung_benennen(rezeptId: string, fassungId: string, name: string | null): Promise<boolean> {
	if (!ist_uuid(rezeptId) || !ist_uuid(fassungId)) return false;
	const weg = await db
		.update(rezeptFassung)
		.set({ name: name?.trim().slice(0, 120) || null })
		.where(and(eq(rezeptFassung.id, fassungId), eq(rezeptFassung.rezeptId, rezeptId)))
		.returning({ id: rezeptFassung.id });
	return weg.length > 0;
}

/** Der Name einer Person, für „Anna hat gerade dasselbe geändert“. */
export async function name_von(id: string | null): Promise<string | null> {
	if (!id) return null;
	const [b] = await db.select({ name: benutzer.anzeigename }).from(benutzer).where(eq(benutzer.id, id));
	return b?.name ?? null;
}

/**
 * In welchen Rezepten dieses steckt, auch über andere. Keins davon darf
 * in ihm stecken.
 */
export async function enthalten_in(id: string): Promise<string[]> {
	const kanten = await db
		.selectDistinct({ von: rezeptSchritt.rezeptId, nach: rezeptSchritt.unterrezeptId })
		.from(rezeptSchritt)
		.where(isNotNull(rezeptSchritt.unterrezeptId));
	const drin = new Set([id]);
	for (const r of drin) for (const k of kanten) if (k.nach === r) drin.add(k.von);
	drin.delete(id);
	return [...drin];
}

export async function fassung_lesen(rezeptId: string, fassungId: string): Promise<Fassungsinhalt | null> {
	if (!ist_uuid(rezeptId) || !ist_uuid(fassungId)) return null;
	const [f] = await db
		.select({ inhalt: rezeptFassung.inhalt })
		.from(rezeptFassung)
		.where(and(eq(rezeptFassung.id, fassungId), eq(rezeptFassung.rezeptId, rezeptId)));
	return f ? fassung_auspacken(f.inhalt) : null;
}

/** Eine Fassung gilt wieder. Der Stand davor wird selbst eine, es geht also nichts verloren. */
export async function fassung_zurueckholen(
	rezeptId: string,
	fassungId: string,
	version: number,
	wer: string | null,
	jetzt = Date.now()
): Promise<Gesichert> {
	const inhalt = await fassung_lesen(rezeptId, fassungId);
	if (!inhalt) return { art: 'fehlt' };
	const ids = inhalt.schritte.flatMap((s) => s.unterrezept?.id ?? []);
	const da = ids.length > 0 ? (await db.select({ id: rezept.id }).from(rezept).where(inArray(rezept.id, ids))).map((r) => r.id) : [];
	const schritte = inhalt.schritte.map((s) =>
		s.unterrezept && !da.includes(s.unterrezept.id) ? { ...s, unterrezept: null, text: s.text || 'Gelöschtes Rezept' } : s
	);
	return dokument_sichern(rezeptId, { ...inhalt, schritte, fraglich: inhalt.fraglich ?? [] }, version, wer, 'zurueckgeholt', { jetzt, wie: inhalt });
}

/**
 * Eine Kopie zum Abwandeln. null, wenn es das Rezept nicht gibt. `id`
 * vergibt der Editor: Ging nur die Antwort verloren und kommt dieselbe noch
 * einmal, bleibt es bei der einen Variante.
 */
export async function variante_anlegen(rezeptId: string, wer: string | null, titel?: string, id?: string): Promise<string | null> {
	const stand = await dokument_lesen(rezeptId);
	if (!stand) return null;
	const d = stand.dokument;
	const schon_da = async (tx: Abfrage): Promise<string | null> => {
		if (!id) return null;
		await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`styr:variante:${id}`}))`);
		const [r] = await tx.select({ von: rezept.varianteVon }).from(rezept).where(eq(rezept.id, id));
		if (r && r.von !== rezeptId) throw new DokumentFehler('Diese Id gehört zu einem anderen Rezept.');
		return r ? id : null;
	};
	return (await kopie_anlegen(rezeptId, { ...d, titel: (titel ?? `${d.titel.slice(0, 109)} (Variante)`).trim() }, { wer, id, schon_da })).id;
}

/** Dokument `d` von Rezept `rezeptId` als neues Rezept, mit eigenen Ids und eigenen Fotos. `ids`: alte Id → neue. */
export async function kopie_anlegen(
	rezeptId: string,
	d: Rezeptdokument,
	o: { wer: string | null; id?: string; schon_da?: (tx: Abfrage) => Promise<string | null>; entwurf?: boolean; anlass?: Anlass; danach?: (tx: Abfrage, id: string, ids: Map<string, string>) => Promise<void> }
): Promise<{ id: string; ids: Map<string, string> }> {
	const neu = new Map<string, string>();
	const andere = (id: string) => {
		if (!neu.has(id)) neu.set(id, crypto.randomUUID());
		return neu.get(id)!;
	};
	const zutat = (z: Zutatzeile) => ({ ...z, id: andere(z.id) });
	const fotos = alle_fotos(d);
	const id = await rezept_anlegen(
		{
			...d,
			bildId: d.bildId && andere(d.bildId),
			schritte: d.schritte.map((s) => ({
				...s,
				id: andere(s.id),
				nach: s.nach?.map(andere) ?? null,
				bildId: s.bildId && andere(s.bildId),
				zutaten: s.zutaten.map(zutat)
			})),
			zutaten: d.zutaten.map(zutat),
			fraglich: d.fraglich.map((x) => neu.get(x) ?? x)
		},
		{
			...o,
			danach: (tx, id) => o.danach?.(tx, id, neu) ?? Promise.resolve(),
			varianteVon: rezeptId,
			vorlage: d,
			dazu: async (tx, id) => {
				for (const b of fotos)
					await tx.execute(sql`insert into rezept_schritt_bild (id, rezept_id, daten, typ, groesse)
						select ${andere(b)}::uuid, ${id}::uuid, daten, typ, groesse from rezept_schritt_bild where id = ${b}::uuid`);
			}
		}
	);
	return { id, ids: neu };
}

/**
 * Beim Zusammenführen zweier Lebensmittel: Auch frühere Fassungen und die
 * Stände, zu denen eine Aufnahme zurückkann, nennen danach das neue. Ids
 * kommen nur einmal vor, deshalb genügt der Text.
 */
export async function lebensmittel_in_fassungen_ersetzen(quelleId: string, zielId: string, q: Abfrage): Promise<void> {
	await q
		.update(rezeptFassung)
		.set({ inhalt: sql`replace(${rezeptFassung.inhalt}::text, ${quelleId}, ${zielId})::jsonb` })
		.where(sql`strpos(${rezeptFassung.inhalt}::text, ${quelleId}) > 0`);
	const ersetzt = (spalte: AnyColumn) => sql`replace(${spalte}::text, ${quelleId}, ${zielId})::jsonb`;
	await q.update(aufnahme).set({ vorlage: ersetzt(aufnahme.vorlage) }).where(isNotNull(aufnahme.vorlage));
	await q
		.update(aufnahmeHandlung)
		.set({ vorher: ersetzt(aufnahmeHandlung.vorher), nachher: ersetzt(aufnahmeHandlung.nachher) })
		.where(isNotNull(aufnahmeHandlung.vorher));
}
