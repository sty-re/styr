/**
 * Beim Kochen aufnehmen (2026-12-23, docs/aufnehmen.md): die eine Stelle,
 * an der Waage, Telefon und Befehle eine Aufnahme ändern. Was eine
 * Handlung bewirkt, steht rein in lib/aufnahme.ts.
 *
 * - **In der Datenbank:** Jede Handlung sichert sofort das Rezept
 *   (`dokument_sichern()`) und in derselben Transaktion den Stand der
 *   Aufnahme. Nach einem Neustart geht es weiter, die Uhren laufen durch.
 * - **Einmal:** Jede Handlung trägt eine `id` vom Gerät. Kommt sie noch
 *   einmal, ändert sie nichts.
 * - **Der Reihe nach:** Mehrere Geräte handeln gleichzeitig, angewendet
 *   wird je Aufnahme eine Handlung nach der anderen.
 * - **Nachkochen** arbeitet auf einer Kopie als Entwurf. Das Rezept selbst
 *   ändert sich erst mit `aufnahme_uebernehmen()`.
 * - **Neben dem Editor:** Am selben Entwurf darf jemand schreiben. War er
 *   schneller, wird die Handlung auf seinen Stand angewendet. Rückgängig
 *   nimmt nur den Unterschied zurück, den die Handlung gemacht hat, und
 *   nichts, wenn daran inzwischen jemand etwas geändert hat.
 * - **Ein Ende, eine Transaktion:** Fertig, Übernehmen, Verwerfen und das
 *   Aufräumen leerer Aufnahmen prüfen und ändern in einem Zug, mit Sperre
 *   auf dem Entwurf. Was bis dahin gesichert war, ist dabei.
 * - **Eine Bearbeitung:** Gesichert wird im Namen dessen, der die Aufnahme
 *   begonnen hat. Sonst entstünde bei jedem Wechsel zwischen Waage und
 *   Telefon eine Fassung.
 *
 * Gemeldet wird der Bereich `aufnahme`, nur an `/live` und die Waage.
 */
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import {
	abschluss,
	anwenden,
	AufnahmeFehler,
	laeufe,
	lage_richten,
	neue_lage,
	noch_offen,
	benennen_id,
	doppeltes_benennen,
	doppeltes_gewicht,
	SCHON_EINGETRAGEN,
	schritt_id,
	titel_vorschlag,
	zutat_id,
	type Aufnahme,
	type Handlung
} from '#lib/aufnahme';
import { abweichungen_uebernehmen, anteil, gemessenes_einsetzen, vergleich_stand, vergleichen, type Abweichung, type Vorlage } from '#lib/aufnahme_vergleich';
import { nachtrag_einfuegen } from '#lib/aufnahme_schlange';
import { falten, name_aufraeumen } from '#lib/eingabe';
import { namen_vorschlagen, verben_vorschlagen } from '#lib/namensvorschlag';
import { satz_umrechnen, zutat_umrechnen } from '#lib/portionen';
import { zusammenfuehren } from '#lib/rezept_abgleich';
import { rezept_leer } from '#lib/rezept_bearbeiten';
import { alle_fotos, alle_zutaten, dokument_pruefen, HOECHSTENS, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { ist_freitext } from '#lib/rezept_lesen';
import { kurz_verb } from '#lib/verben';
import { ist_uuid } from '#lib/uuid';
import { wissen, wissen_vergessen } from './aufnahme_wissen';
import { db } from './db';
import { aufnahme, aufnahmeHandlung, benutzer, lebensmittel, rezept, rezeptFassung } from './db/schema';
import { geplante_portionen } from './essensplan';
import { Fachfehler } from './fehler';
import { melden } from './live';
import {
	dokument_lesen,
	dokument_sichern,
	fassung_behalten,
	FASSUNG_GRENZEN,
	kopie_anlegen,
	leeren_entwurf_loeschen,
	rezept_anlegen,
	VOR_DEM_GLAETTEN,
	zeilen_loeschen
} from './rezept_dokument';
import { lebensmittel_finden } from './lebensmittel';
import type { Abfrage } from './vorrat';

const MINUTE = 60_000;
/** So lange zeigt die Waage eine Aufnahme nach der letzten Handlung. Am Telefon geht sie danach weiter. */
const FRIST_LAEUFT = 12 * 60 * MINUTE;
const FRIST_DURCHSEHEN = 15 * MINUTE;
/** So viele Handlungen lassen sich zurücknehmen. */
const ZURUECK_HOECHSTENS = 40;
const VERSUCHE = 12;

const WEG = () => new Fachfehler('Diese Aufnahme gibt es nicht mehr.', 404);

type Zeile = typeof aufnahme.$inferSelect;
export type Stand = Aufnahme & {
	id: string;
	rezeptId: string;
	version: number;
	/** Das Rezept, das nachgekocht wird. */
	original: string | null;
	begonnenVon: string | null;
	zuletztAm: Date;
	vorlage: Vorlage | null;
};

/** Beendete Aufnahmen → wo es weitergeht. Wer kein Netz hatte, erfährt es beim Zurückkommen, und zweimal „Fertig“ ist einmal. */
const beendete = new Map<string, { ziel: string | null; wann: number; /** Handlungen, die zählten, wenn das Rezept selbst weg ist. */ ids: ReadonlySet<string> }>();
const BEENDET_MERKEN = 12 * 60 * MINUTE;
function beendet_merken(rezeptId: string, ziel: string | null, jetzt: number, ids: ReadonlySet<string> = new Set()) {
	for (const [id, b] of beendete) if (jetzt - b.wann > BEENDET_MERKEN) beendete.delete(id);
	beendete.set(rezeptId, { ziel, wann: jetzt, ids });
}
const gezaehlte = async (rezeptId: string) =>
	new Set((await db.select({ id: aufnahmeHandlung.handlung }).from(aufnahmeHandlung).where(eq(aufnahmeHandlung.rezeptId, rezeptId))).map((h) => h.id));
/** Wohin nach dem Ende: die Id des Rezepts, null, wenn es verworfen ist. undefined: Das weiß Styr nicht (mehr). */
export async function ziel_nach(rezeptId: string): Promise<string | null | undefined> {
	// Das Rezept selbst sagt es auch nach einem Neustart, oder wenn aus einer gelöschten Aufnahme wieder ein Entwurf wurde.
	return (await dokument_lesen(rezeptId)) ? rezeptId : beendete.get(rezeptId)?.ziel;
}

/* --- Lesen ------------------------------------------------------------ */

async function stand_von(z: Zeile): Promise<Stand | null> {
	const r = await dokument_lesen(z.rezeptId);
	if (!r) return null;
	return {
		id: z.id,
		rezeptId: z.rezeptId,
		version: r.version,
		original: z.art === 'nachkochen' ? r.varianteVon : null,
		begonnenVon: z.begonnenVon,
		zuletztAm: z.zuletztAm,
		vorlage: z.vorlage,
		dokument: r.dokument,
		// Im Editor gelöschte Schritte haben keine Uhr mehr.
		lage: lage_richten(r.dokument, {
			...z.lage,
			// Hat jemand das Rezept, das nachgekocht wird, gelöscht, wird aus der Kopie ein neues.
			art: z.art === 'nachkochen' && r.varianteVon ? 'nachkochen' : 'neu',
			jetzt: z.schrittId ? { schritt: z.schrittId, beginn: z.schrittBeginn?.getTime() ?? null } : null
		})
	};
}

export async function aufnahme_lesen(rezeptId: string): Promise<Stand | null> {
	if (!ist_uuid(rezeptId)) return null;
	const [z] = await db.select().from(aufnahme).where(eq(aufnahme.rezeptId, rezeptId));
	return z ? stand_von(z) : null;
}

/** Die Aufnahme, die gerade in der Küche läuft: die mit der letzten Handlung, zum Durchsehen nur noch kurz. */
export async function laufende_aufnahme(jetzt = Date.now()): Promise<Stand | null> {
	const zeilen = await db
		.select()
		.from(aufnahme)
		.where(gt(aufnahme.zuletztAm, new Date(jetzt - FRIST_LAEUFT)))
		.orderBy(desc(aufnahme.zuletztAm));
	const z = zeilen.find((x) => x.lage.phase === 'laeuft' || jetzt - x.zuletztAm.getTime() < FRIST_DURCHSEHEN);
	return z ? stand_von(z) : null;
}

/** Im Entwurf steht noch nichts. */
const LEER = sql<boolean>`(${rezept.titel} = '' and not exists (select 1 from rezept_schritt s where s.rezept_id = ${rezept.id}) and not exists (select 1 from rezept_zutat z where z.rezept_id = ${rezept.id}))`;

/** Alle offenen Aufnahmen, die neueste zuerst. */
export async function aufnahmen_lesen() {
	return db
		.select({
			id: aufnahme.id,
			rezeptId: aufnahme.rezeptId,
			titel: rezept.titel,
			art: aufnahme.art,
			phase: sql<string>`${aufnahme.lage}->>'phase'`,
			begonnenAm: aufnahme.begonnenAm,
			leer: LEER,
			von: benutzer.anzeigename
		})
		.from(aufnahme)
		.innerJoin(rezept, eq(rezept.id, aufnahme.rezeptId))
		.leftJoin(benutzer, eq(benutzer.id, aufnahme.begonnenVon))
		.orderBy(desc(aufnahme.zuletztAm));
}

/** Wo es mit einem Entwurf weitergeht: in seiner Aufnahme oder im Editor. */
export async function entwurf_wege<R extends { id: string }>(entwuerfe: R[]): Promise<(R & { weg: string })[]> {
	if (entwuerfe.length === 0) return [];
	const ids = entwuerfe.map((r) => r.id);
	const auf = new Set((await db.select({ id: aufnahme.rezeptId }).from(aufnahme).where(inArray(aufnahme.rezeptId, ids))).map((x) => x.id));
	return entwuerfe.map((r) => ({ ...r, weg: `/rezepte/${r.id}/${auf.has(r.id) ? 'aufnehmen' : 'bearbeiten'}` }));
}

/** Was Rückgängig als Nächstes zurücknimmt und was dann dasteht, oder null. */
async function letzte_handlung(a: Pick<Stand, 'rezeptId' | 'dokument'>) {
	const [h] = await db
		.select()
		.from(aufnahmeHandlung)
		.where(and(eq(aufnahmeHandlung.rezeptId, a.rezeptId), isNotNull(aufnahmeHandlung.vorher)))
		.orderBy(desc(aufnahmeHandlung.nr))
		.limit(1);
	if (!h?.vorher || !h.nachher) return null;
	// Nur der Unterschied, den diese Handlung gemacht hat. Hat daran seither jemand etwas geändert, bleibt es.
	const e = zusammenfuehren(h.nachher, h.vorher.dokument, a.dokument);
	return e.streit ? null : { ...h, vorher: h.vorher, dokument: e.dokument };
}

export const kann_zurueck = async (a: Pick<Stand, 'rezeptId' | 'dokument'>) => (await letzte_handlung(a)) !== null;

/* --- Der Reihe nach --------------------------------------------------- */

const ketten = new Map<string, Promise<unknown>>();
function nacheinander<T>(schluessel: string, tun: () => Promise<T>): Promise<T> {
	const davor = ketten.get(schluessel) ?? Promise.resolve();
	const lauf = davor.then(tun, tun);
	const ruhig = lauf.catch(() => {});
	ketten.set(schluessel, ruhig);
	void ruhig.then(() => {
		if (ketten.get(schluessel) === ruhig) ketten.delete(schluessel);
	});
	return lauf;
}

const lage_zeile = (a: Aufnahme, jetzt: number) => {
	const { art: _, jetzt: j, ...lage } = lage_richten(a.dokument, a.lage);
	return {
		lage,
		schrittId: j?.schritt ?? null,
		schrittBeginn: j?.beginn != null ? new Date(j.beginn) : null,
		zuletztAm: new Date(jetzt)
	};
};

/**
 * Liest die Aufnahme, lässt `wie` den neuen Stand bestimmen und sichert
 * beides zusammen. `wie` gibt null zurück, wenn nichts zu tun ist.
 */
async function aendern(
	rezeptId: string,
	jetzt: number,
	wie: (a: Stand) => Promise<{ neu: Aufnahme; dazu: (tx: Abfrage) => Promise<void>; immer_fassung?: string } | null>
): Promise<Stand> {
	return nacheinander(rezeptId, async () => {
		for (let i = 0; i < VERSUCHE; i++) {
			const a = await aufnahme_lesen(rezeptId);
			if (!a) throw WEG();
			const e = await wie(a);
			if (!e) return a;
			const g = await dokument_sichern(rezeptId, e.neu.dokument, a.version, a.begonnenVon, 'aufnahme', {
				jetzt,
				immer_fassung: e.immer_fassung,
				dazu: async (tx) => {
					await e.dazu(tx);
					await tx.update(aufnahme).set(lage_zeile(e.neu, jetzt)).where(eq(aufnahme.id, a.id));
				}
			});
			if (g.art === 'fehlt') throw WEG();
			if (g.art === 'gesichert') {
				melden('aufnahme');
				return (await aufnahme_lesen(rezeptId)) ?? a;
			}
		}
		throw new Fachfehler('Das Rezept ändert gerade jemand anderes. Bitte gleich noch einmal versuchen.', 409);
	});
}

/* --- Beginnen --------------------------------------------------------- */

/**
 * Beginnt eine Aufnahme: ohne `rezept` ein neues Rezept als Entwurf, mit
 * `rezept` das Nachkochen auf einer Kopie. Ist `rezept` selbst ein Entwurf,
 * geht die Aufnahme in ihm weiter; was schon darin steht, gilt als getan.
 * `id` vergibt das Gerät: Kommt dieselbe noch einmal, geht die Aufnahme
 * weiter. Wird das Rezept schon aufgenommen, steigt man dort ein. Mit
 * `nur_fertige` geht kein Entwurf, in dem noch keine Aufnahme läuft. Gibt
 * die Id des Entwurfs zurück.
 */
export async function aufnahme_beginnen(
	o: { id: string; rezept?: string; portionen?: number | null; nur_fertige?: boolean },
	wer: string | null,
	jetzt = Date.now()
): Promise<string> {
	const id = zutat_id(o.id);
	return nacheinander(`beginnen:${o.rezept ?? id}`, async () => {
		const [da] = await db.select({ rezeptId: aufnahme.rezeptId }).from(aufnahme).where(eq(aufnahme.id, id));
		if (da) return da.rezeptId;
		const zeile = (rezeptId: string, a: Aufnahme, vorlage: Vorlage | null = null): typeof aufnahme.$inferInsert => ({
			id,
			rezeptId,
			art: a.lage.art,
			vorlage,
			begonnenVon: wer,
			begonnenAm: new Date(jetzt),
			...lage_zeile(a, jetzt)
		});
		let rezeptId: string;
		if (o.rezept) {
			const original = await dokument_lesen(o.rezept);
			if (!original) throw new Fachfehler('Dieses Rezept gibt es nicht (mehr).', 404);
			if (original.entwurf) {
				if (o.nur_fertige && !(await aufnahme_lesen(original.id))) throw new Fachfehler('Das ist noch ein Entwurf. Weiter geht es damit am Telefon.', 409);
				return im_entwurf(original.id, wer, jetzt, zeile);
			}
			const [laeuft] = await db
				.select({ rezeptId: aufnahme.rezeptId })
				.from(aufnahme)
				.innerJoin(rezept, eq(rezept.id, aufnahme.rezeptId))
				.where(and(eq(aufnahme.art, 'nachkochen'), eq(rezept.varianteVon, original.id), sql`${aufnahme.lage}->>'phase' = 'laeuft'`));
			if (laeuft) return laeuft.rezeptId;
			const d = original.dokument;
			if (d.schritte.length === 0) throw new Fachfehler('Dieses Rezept hat noch keine Schritte.', 409);
			const portionen = Math.round(o.portionen ?? (await geplante_portionen(original.id)) ?? d.portionen);
			const faktor = portionen / d.portionen;
			const umrechnen = <Z extends { menge: number | null; einheit: string | null; skaliert: boolean; gemessen: number | null }>(z: Z) => ({
				...zutat_umrechnen(z, faktor),
				gemessen: null
			});
			const kopie: Rezeptdokument = {
				...d,
				portionen,
				zutaten: d.zutaten.map(umrechnen),
				schritte: d.schritte.map((s) => ({
					...s,
					text: satz_umrechnen(s, faktor, alle_zutaten(d)),
					dauer_gemessen_s: null,
					unterrezept: s.unterrezept && { ...s.unterrezept, faktor: anteil(s.unterrezept.faktor * faktor) },
					zutaten: s.zutaten.map(umrechnen)
				}))
			};
			const k = await kopie_anlegen(original.id, kopie, {
				wer,
				entwurf: true,
				anlass: 'aufnahme',
				danach: async (tx, neu, ids) => {
					const herkunft = Object.fromEntries([...ids].map(([alt, x]) => [x, alt]));
					const { dokument } = (await dokument_lesen(neu, tx))!;
					const a = anwenden({ dokument, lage: neue_lage('nachkochen', herkunft) }, { art: 'schritt_beginnen', schritt: dokument.schritte[0].id }, id, jetzt);
					await tx.insert(aufnahme).values(zeile(neu, a, { faktor, dokument }));
				}
			});
			rezeptId = k.id;
		} else {
			// Geöffnet und wieder gegangen: Die leere von vorhin tut es auch, sonst sammelten sich leere Entwürfe.
			const [leer] = await db
				.select({ id: aufnahme.id, rezeptId: aufnahme.rezeptId })
				.from(aufnahme)
				.innerJoin(rezept, eq(rezept.id, aufnahme.rezeptId))
				.where(and(eq(aufnahme.art, 'neu'), sql`${aufnahme.lage}->>'phase' = 'laeuft'`, LEER, wer ? eq(aufnahme.begonnenVon, wer) : isNull(aufnahme.begonnenVon)));
			if (leer) {
				await db.update(aufnahme).set({ begonnenAm: new Date(jetzt), zuletztAm: new Date(jetzt) }).where(eq(aufnahme.id, leer.id));
				melden('aufnahme');
				return leer.rezeptId;
			}
			rezeptId = await rezept_anlegen(neues_dokument(), {
				wer,
				entwurf: true,
				anlass: 'aufnahme',
				danach: async (tx, neu) => void (await tx.insert(aufnahme).values(zeile(neu, { dokument: neues_dokument(), lage: neue_lage('neu') })))
			});
		}
		melden('aufnahme');
		return rezeptId;
	});
}

async function im_entwurf(rezeptId: string, wer: string | null, jetzt: number, zeile: (id: string, a: Aufnahme) => typeof aufnahme.$inferInsert): Promise<string> {
	return nacheinander(rezeptId, async () => {
		for (let i = 0; i < VERSUCHE; i++) {
			if (await aufnahme_lesen(rezeptId)) return rezeptId;
			const s = await dokument_lesen(rezeptId);
			if (!s?.entwurf) throw new Fachfehler('Dieses Rezept gibt es nicht (mehr).', 404);
			const dokument = { ...s.dokument, schritte: s.dokument.schritte.map((x) => ({ ...x, dauer_gemessen_s: 0 })) };
			const lage = { ...neue_lage('neu'), ...(rezept_leer(s.dokument) ? {} : { aus_entwurf: true }) };
			const g = await dokument_sichern(rezeptId, dokument, s.version, wer, 'aufnahme', {
				jetzt,
				dazu: async (tx) => void (await tx.insert(aufnahme).values(zeile(rezeptId, { dokument, lage })))
			});
			if (g.art !== 'gesichert') continue;
			melden('aufnahme');
			return rezeptId;
		}
		throw new Fachfehler('Das Rezept ändert gerade jemand anderes. Bitte gleich noch einmal versuchen.', 409);
	});
}

/* --- Handeln und zurücknehmen ------------------------------------------ */

const ID_MUSTER = /^(?:[0-9a-f]{16}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
export const handlungs_id = (x: unknown): x is string => typeof x === 'string' && ID_MUSTER.test(x);

/** Der Name, unter dem Styr das Lebensmittel führt („Zwiebel“ → „Zwiebeln“). So steht er gleich richtig im Satz, und der wächst weiter mit. */
async function mit_bekanntem_namen(h: Handlung): Promise<Handlung> {
	const bekannt = async (roh: string, einheit: string | null) => {
		const name = name_aufraeumen(roh.replace(/\s+/g, ' '));
		if (!name || ist_freitext(name)) return roh;
		const { id } = await lebensmittel_finden(name, einheit);
		const [l] = await db.select({ name: lebensmittel.name }).from(lebensmittel).where(eq(lebensmittel.id, id));
		return l?.name ?? roh;
	};
	if (h.art === 'satz') {
		const zutaten = [];
		for (const z of h.zutaten ?? []) zutaten.push({ ...z, name: await bekannt(z.name, z.einheit) });
		return { ...h, zutaten };
	}
	if (!('name' in h) || !h.name) return h;
	return { ...h, name: await bekannt(h.name, h.art === 'wiegen' ? 'g' : 'einheit' in h ? (h.einheit ?? null) : null) };
}

/** Eine Handlung vom Gerät. `jetzt` ist, wann sie geschah, bei nachgeholten also früher. */
export async function aufnahme_handeln(rezeptId: string, roh: Handlung, id: string, jetzt = Date.now()): Promise<Stand> {
	const h = await mit_bekanntem_namen(roh);
	let doppelt = false;
	const stand = await aendern(rezeptId, jetzt, async (a) => {
		const [schon] = await db
			.select({ nr: aufnahmeHandlung.nr })
			.from(aufnahmeHandlung)
			.where(and(eq(aufnahmeHandlung.rezeptId, a.rezeptId), eq(aufnahmeHandlung.handlung, id)));
		if (schon) return null;
		// Dasselbe Gewicht, vom Telefon und an der Waage bestätigt: Eins davon zählt. Gemerkt wird, wo es steht.
		doppelt = h.art === 'wiegen' && h.tara_nr !== undefined && h.tara_nr !== a.lage.tara.nr;
		let vorher: Aufnahme = { dokument: a.dokument, lage: a.lage };
		let handlung = id;
		let e: ReturnType<typeof anwenden>;
		try {
			if (doppelt && h.art === 'wiegen') {
				vorher = doppeltes_gewicht(vorher, h, id);
				handlung = benennen_id(id);
				// Das Benennen zählt einmal: Hat es jemand zurückgenommen, benennt dieselbe Meldung nicht noch einmal.
				const [benannt] = await db
					.select({ nr: aufnahmeHandlung.nr })
					.from(aufnahmeHandlung)
					.where(and(eq(aufnahmeHandlung.rezeptId, a.rezeptId), eq(aufnahmeHandlung.handlung, handlung)));
				const n = benannt ? null : doppeltes_benennen(vorher, h, id, jetzt);
				if (!n) return { neu: vorher, dazu: async () => {} };
				e = n;
			} else e = anwenden(a, h, id, jetzt);
		} catch (f) {
			if (f instanceof AufnahmeFehler) throw new Fachfehler(f.message, 409);
			throw f;
		}
		const { was, ...neu } = e;
		if (['benennen', 'umbenennen', 'wiegen', 'zutat_dazu', 'satz'].includes(h.art)) {
			// Ein Name, den Styr noch nicht kannte, soll gleich vorgeschlagen werden.
			const kennt = new Set((await wissen()).kandidaten.map((k) => falten(k.name)));
			if (alle_zutaten(neu.dokument).some((z) => !kennt.has(falten(z.name)))) wissen_vergessen();
		}
		// Wer einen Satz nach dem anderen übernimmt, braucht nur den Stand vor dem ersten.
		const glaettet = h.art === 'saetze' && (await letzte_handlung(a))?.was !== was;
		return {
			neu,
			immer_fassung: glaettet ? VOR_DEM_GLAETTEN : undefined,
			dazu: async (tx) => {
				const { dokument: nachher } = (await dokument_lesen(rezeptId, tx))!;
				await tx.insert(aufnahmeHandlung).values({
					rezeptId: a.rezeptId,
					handlung,
					was,
					gewogen: h.art === 'wiegen' && !doppelt ? h.g : null,
					vorher,
					nachher
				});
				const [alt] = await tx
					.select({ nr: aufnahmeHandlung.nr })
					.from(aufnahmeHandlung)
					.where(and(eq(aufnahmeHandlung.rezeptId, a.rezeptId), isNotNull(aufnahmeHandlung.vorher)))
					.orderBy(desc(aufnahmeHandlung.nr))
					.offset(ZURUECK_HOECHSTENS)
					.limit(1);
				if (alt)
					await tx
						.update(aufnahmeHandlung)
						.set({ vorher: null, nachher: null })
						.where(and(eq(aufnahmeHandlung.rezeptId, a.rezeptId), lt(aufnahmeHandlung.nr, alt.nr + 1)));
			}
		};
	});
	if (doppelt) throw new Fachfehler(SCHON_EINGETRAGEN, 409);
	return stand;
}

/**
 * Nimmt die letzte Handlung zurück, gleich von wem. `ziel` ist die, die auf
 * dem Gerät als letzte zu sehen war: Kam inzwischen eine dazu, geschieht
 * nichts. `was` sagt, welche es war; null, wenn nichts zurückgenommen ist.
 */
export async function aufnahme_zurueck(rezeptId: string, id: string, jetzt = Date.now(), ziel?: string): Promise<{ stand: Stand; was: string | null }> {
	let was: string | null = null;
	const stand = await aendern(rezeptId, jetzt, async (a) => {
		const [schon] = await db
			.select({ was: aufnahmeHandlung.was })
			.from(aufnahmeHandlung)
			.where(and(eq(aufnahmeHandlung.rezeptId, a.rezeptId), eq(aufnahmeHandlung.handlung, id)));
		if (schon) {
			was = schon.was;
			return null;
		}
		const h = await letzte_handlung(a);
		// Vom abgelehnten Gewicht gilt nur das Benennen, also ist das gemeint.
		if (!h || (ziel && h.handlung !== ziel && h.handlung !== benennen_id(ziel))) return null;
		was = h.was;
		const { vorher } = h;
		// Der Zähler läuft weiter, sonst übersähe die Waage die nächste Zutat. Ihre Null geht um genau dieses Gewicht zurück.
		const tara = h.gewogen === null ? a.lage.tara : { nr: a.lage.tara.nr + 1, g: -h.gewogen };
		return {
			neu: { dokument: h.dokument, lage: { ...vorher.lage, tara, gewogen: { ...a.lage.gewogen, ...vorher.lage.gewogen }, statt: { ...a.lage.statt, ...vorher.lage.statt } } },
			dazu: async (tx) => {
				await tx.update(aufnahmeHandlung).set({ vorher: null, nachher: null }).where(eq(aufnahmeHandlung.nr, h.nr));
				await tx.insert(aufnahmeHandlung).values({ rezeptId: a.rezeptId, handlung: id, was: h.was });
			}
		};
	});
	return { stand, was };
}

/* --- Ende ------------------------------------------------------------- */

/** Ist sie schon zu Ende, steht hier, wo es weitergeht. Sonst wirft es. */
async function schon_beendet(rezeptId: string): Promise<string | null> {
	const ziel = await ziel_nach(rezeptId);
	if (ziel === undefined) throw WEG();
	return ziel;
}

/** Aus dem Entwurf wird ein Rezept. Ohne Titel bekommt es einen nach seinen Zutaten. Gibt seine Id zurück. */
export function aufnahme_fertig(
	rezeptId: string,
	o: { titel?: string | null; portionen?: number | null; runden?: boolean },
	jetzt = Date.now()
): Promise<string | null> {
	return nacheinander(rezeptId, async () => {
		for (let i = 0; i < VERSUCHE; i++) {
			let a: Aufnahme | null = await aufnahme_lesen(rezeptId);
			if (!a) return schon_beendet(rezeptId);
			const stand = a as Stand;
			if (a.lage.phase === 'laeuft') a = anwenden(a, { art: 'beenden' }, crypto.randomUUID(), jetzt);
			if (o.runden !== undefined && a.lage.art === 'neu') a = anwenden(a, { art: 'runden', runden: o.runden }, crypto.randomUUID(), jetzt);
			const d = abschluss(stand.vorlage ? gemessenes_einsetzen(a.dokument, stand.vorlage.dokument, a.lage) : a.dokument);
			if (d.schritte.length === 0 && alle_zutaten(d).length === 0) throw new Fachfehler('In dieser Aufnahme steht noch nichts.', 409);
			// Wer der Kopie im Editor einen eigenen Namen gab, bekommt den.
			const wie_das_rezept = stand.original !== null && d.titel === stand.vorlage?.dokument.titel;
			d.titel = o.titel?.trim() || (wie_das_rezept ? `${d.titel.slice(0, 109)} (Variante)` : d.titel) || titel_vorschlag(d);
			if (o.portionen) d.portionen = o.portionen;
			const g = await dokument_sichern(rezeptId, d, stand.version, stand.begonnenVon, 'aufnahme', {
				fertig: true,
				jetzt,
				dazu: async (tx) => {
					await tx.delete(aufnahme).where(eq(aufnahme.id, stand.id));
					// Welche Handlungen schon zählten, bleibt: Eine Antwort ging vielleicht verloren, und dann kommt dieselbe noch einmal.
					await tx.update(aufnahmeHandlung).set({ vorher: null, nachher: null }).where(eq(aufnahmeHandlung.rezeptId, rezeptId));
					// Zwischenstände einer Aufnahme sind keine Fassungen, zu denen jemand zurückwill. Was im Editor geschrieben wurde, schon.
					await tx.delete(rezeptFassung).where(and(eq(rezeptFassung.rezeptId, rezeptId), eq(rezeptFassung.anlass, 'aufnahme'), isNull(rezeptFassung.name)));
				}
			});
			if (g.art === 'fehlt') throw WEG();
			if (g.art === 'veraltet') continue;
			beendet_merken(rezeptId, rezeptId, jetzt);
			melden('aufnahme');
			return rezeptId;
		}
		throw new Fachfehler('Das Rezept ändert gerade jemand anderes. Bitte gleich noch einmal versuchen.', 409);
	});
}

/** Was beim Nachkochen anders war, und wozu es gehört. null: Es wird nichts nachgekocht, oder das Rezept gibt es nicht mehr. */
export async function vergleich(a: Stand) {
	const original = a.original ? await dokument_lesen(a.original) : null;
	if (!original || !a.vorlage) return null;
	const zeilen = vergleichen(original.dokument, a, a.vorlage);
	return { original, vorlage: a.vorlage, abweichungen: zeilen, stand: vergleich_stand(original.version, a.version, zeilen) };
}
export const abweichungen = async (a: Stand): Promise<Abweichung[]> => (await vergleich(a))?.abweichungen ?? [];

class Ueberholt extends Error {}
/** Hält ein Rezept fest. Wirft `Ueberholt`, wenn es nicht mehr das ist, mit dem gerechnet wurde. */
async function version_sperren(tx: Abfrage, id: string, version: number) {
	const [r] = await tx.select({ version: rezept.version }).from(rezept).where(eq(rezept.id, id)).for('update');
	if (r?.version !== version) throw new Ueberholt();
}
async function entwurf_sperren(tx: Abfrage, a: Pick<Stand, 'id' | 'rezeptId' | 'version'>) {
	await version_sperren(tx, a.rezeptId, a.version);
	const [z] = await tx.select({ id: aufnahme.id }).from(aufnahme).where(eq(aufnahme.id, a.id));
	if (!z) throw new Ueberholt();
}

/**
 * Die gewählten Abweichungen kommen ins nachgekochte Rezept, ohne `mit`
 * alle. `stand` ist der des Vergleichs, den jemand dafür gesehen hat: Hat
 * sich am Rezept oder an der Kopie seither etwas geändert, geschieht
 * nichts. Der Stand davor bleibt immer als Fassung. Gibt die Id des Rezepts
 * zurück.
 */
export function aufnahme_uebernehmen(rezeptId: string, o: { mit?: readonly string[]; stand: string }, wer: string | null, jetzt = Date.now()): Promise<string | null> {
	return nacheinander(rezeptId, async () => {
		for (let i = 0; i < VERSUCHE; i++) {
			const a = await aufnahme_lesen(rezeptId);
			if (!a) return schon_beendet(rezeptId);
			const v = await vergleich(a);
			if (!v) throw new Fachfehler('Das nachgekochte Rezept gibt es nicht mehr. Die Aufnahme lässt sich als eigenes Rezept sichern.', 409);
			const { original, vorlage } = v;
			if (a.lage.phase === 'laeuft') throw new Fachfehler('Die Aufnahme läuft noch. Erst beenden, dann steht da, was anders war.', 409);
			const mit = new Set(o.mit ?? v.abweichungen.map((x) => x.id));
			if (o.stand !== v.stand || ![...mit].every((id) => v.abweichungen.some((x) => x.id === id)))
				throw new Fachfehler('Inzwischen hat sich etwas geändert. Bitte noch einmal ansehen.', 409);
			// Neue Fotos gehören noch der Aufnahme. Das Rezept bekommt eigene; bricht es hier ab, räumt Styr sie nach einem Tag weg.
			const alle = alle_fotos(a.dokument);
			const fotos = new Map<string, string>(alle.flatMap((b) => (a.lage.herkunft[b] ? [] : [[b, crypto.randomUUID()] as const])));
			for (const [alt, neu] of fotos)
				await db.execute(sql`insert into rezept_schritt_bild (id, rezept_id, daten, typ, groesse)
					select ${neu}::uuid, ${original.id}::uuid, daten, typ, groesse from rezept_schritt_bild where id = ${alt}::uuid`);
			for (const b of alle) if (a.lage.herkunft[b]) fotos.set(b, a.lage.herkunft[b]);
			const d = abweichungen_uebernehmen(original.dokument, a, vorlage, mit, fotos);
			const ids = await gezaehlte(rezeptId);
			try {
				const g = await dokument_sichern(original.id, d, original.version, wer, 'aufnahme', {
					jetzt,
					immer_fassung: true,
					// Rezept und Entwurf zusammen: Sonst käme beim zweiten Versuch alles noch einmal dazu.
					dazu: async (tx) => {
						await entwurf_sperren(tx, a);
						await zeilen_loeschen(tx, rezeptId);
					}
				});
				if (g.art === 'veraltet') continue;
				if (g.art === 'fehlt') throw WEG();
			} catch (f) {
				// Am Entwurf hat gerade noch jemand etwas geändert.
				if (f instanceof Ueberholt) continue;
				throw f;
			}
			beendet_merken(rezeptId, original.id, jetzt, ids);
			melden('rezepte');
			melden('aufnahme');
			return original.id;
		}
		throw new Fachfehler('Das Rezept ändert gerade jemand anderes. Bitte gleich noch einmal versuchen.', 409);
	});
}

export const NICHT_LEER = () => new Fachfehler('Inzwischen ist etwas eingetragen.', 409);
/**
 * Aufnahme und Entwurf sind weg. Ein nachgekochtes Rezept bleibt, wie es
 * war. Mit `nur_leer` nur, wenn wirklich nichts darin steht, mit
 * `nur_gleich` nur, wenn beim Nachkochen nichts anders war: Vielleicht hat
 * gerade jemand etwas eingetragen. Dann kommt undefined, und sie läuft
 * weiter. Hat dabei jemand nur ein „bitte nachsehen“ bestätigt, gilt das
 * auch am Rezept. Mit `nur_eigene` bleibt ein Entwurf, den es schon davor gab.
 */
export function aufnahme_verwerfen(
	rezeptId: string,
	{ jetzt = Date.now(), nur_leer = false, nur_gleich = false, nur_eigene = false } = {}
): Promise<string | null | undefined> {
	return nacheinander(rezeptId, async () => {
		for (let i = 0; i < VERSUCHE; i++) {
			const a = await aufnahme_lesen(rezeptId);
			if (!a) return schon_beendet(rezeptId);
			const ids = await gezaehlte(rezeptId);
			if (nur_leer) {
				if (!(await leeren_entwurf_loeschen(rezeptId, true))) return undefined;
			} else {
				if (nur_eigene && a.lage.aus_entwurf) throw new Fachfehler('Diesen Entwurf gab es schon vor der Aufnahme. Löschen geht am Telefon.', 409);
				const v = nur_gleich ? await vergleich(a) : null;
				if (nur_gleich && (!v || v.abweichungen.length > 0 || a.lage.phase === 'laeuft')) return undefined;
				try {
					const fraglich = v ? abweichungen_uebernehmen(v.original.dokument, a, v.vorlage, new Set()).fraglich : [];
					if (v && fraglich.length < v.original.dokument.fraglich.length) {
						const g = await dokument_sichern(v.original.id, { ...v.original.dokument, fraglich }, v.original.version, a.begonnenVon, 'aufnahme', {
							jetzt,
							dazu: async (tx) => {
								await entwurf_sperren(tx, a);
								await zeilen_loeschen(tx, rezeptId);
							}
						});
						if (g.art === 'veraltet') continue;
						if (g.art === 'fehlt') throw WEG();
						beendet_merken(rezeptId, a.original, jetzt, ids);
						melden('rezepte');
						melden('aufnahme');
						return a.original;
					}
					// Hat sie inzwischen jemand fertiggestellt, ist es ein Rezept und bleibt.
					const weg = await db.transaction(async (tx) => {
						if (v) {
							// In der Reihenfolge, in der auch das Übernehmen sperrt.
							await version_sperren(tx, v.original.id, v.original.version);
							await entwurf_sperren(tx, a);
						} else await tx.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, rezeptId)).for('update');
						const [z] = await tx.select({ id: aufnahme.id }).from(aufnahme).where(eq(aufnahme.id, a.id));
						if (z) await zeilen_loeschen(tx, rezeptId);
						return !!z;
					});
					if (!weg) return schon_beendet(rezeptId);
				} catch (f) {
					if (f instanceof Ueberholt) continue;
					throw f;
				}
				melden('rezepte');
			}
			beendet_merken(rezeptId, a.original, jetzt, ids);
			melden('aufnahme');
			return a.original;
		}
		throw new Fachfehler('Das Rezept ändert gerade jemand anderes. Bitte gleich noch einmal versuchen.', 409);
	});
}

/* --- Nachzügler ------------------------------------------------------- */

const NICHT_UEBERNOMMEN = 'Nicht übernommen';

/**
 * Eine Handlung kam erst nach dem Ende an, weil ihr Gerät kein Netz hatte.
 * Eingetragen wird davon nichts. Gibt zurück, wo das Rezept steht: Was das
 * Gerät noch hat, schickt es danach zusammen (`aufnahme_nachtragen()`).
 * null: Das Rezept ist weg, das Gerät behält sie.
 */
export async function aufnahme_vorbei(rezeptId: string, id: string, ohne_inhalt: boolean): Promise<{ ziel: string | null } | null> {
	if (await dokument_lesen(rezeptId)) return { ziel: rezeptId };
	// Verworfen, oder die Werte sind in ein anderes Rezept übernommen: Dort passt sie nicht mehr hin.
	const vorbei = beendete.get(rezeptId);
	return vorbei && (ohne_inhalt || vorbei.ids.has(id)) ? { ziel: vorbei.ziel } : null;
}

/**
 * Alles, was ein Gerät vor dem Ende nicht mehr losgeworden ist, zusammen:
 * `dokument` ist das Rezept, wie es damit wäre, auf dem Stand `basis`, den
 * das Gerät kannte, `ids` sind die Handlungen darin. Das fertige Rezept
 * ändert sich davon nicht mehr. Es liegt als Fassung daran, wie ein nicht
 * übernommener Stand aus dem Editor (`spaet`). Hat jemand aus einer
 * gelöschten Aufnahme wieder einen Entwurf gemacht, kommt es dort hinein,
 * und als Fassung nur, wenn sich beides widerspricht. Zählten alle
 * Handlungen schon, geschieht nichts. Kommt es noch einmal, vielleicht mit
 * mehr darin, bleibt es eine Fassung: Ihre Id `fassung` ist dieselbe.
 * null: Das Rezept ist weg.
 */
export function aufnahme_nachtragen(
	rezeptId: string,
	n: { dokument: unknown; basis: unknown; ids: readonly string[]; fassung: string },
	wer: string,
	jetzt: number
): Promise<{ ziel: string | null; spaet: boolean } | null> {
	return nacheinander(rezeptId, async () => {
		for (let i = 0; i < VERSUCHE; i++) {
			const stand = await dokument_lesen(rezeptId);
			const vorbei = beendete.get(rezeptId);
			if (!stand) return vorbei && n.ids.every((id) => vorbei.ids.has(id)) ? { ziel: vorbei.ziel, spaet: false } : null;
			const schon = new Map(
				(
					await db
						.select({ id: aufnahmeHandlung.handlung, was: aufnahmeHandlung.was })
						.from(aufnahmeHandlung)
						.where(and(eq(aufnahmeHandlung.rezeptId, rezeptId), inArray(aufnahmeHandlung.handlung, [...n.ids])))
				).map((h) => [h.id, h.was])
			);
			const offen = [...new Set(n.ids)].filter((id) => !schon.has(id));
			if (offen.length === 0) return { ziel: rezeptId, spaet: [...schon.values()].includes(NICHT_UEBERNOMMEN) };
			const zaehlen = (q: Abfrage, was: string) => q.insert(aufnahmeHandlung).values(offen.map((handlung) => ({ rezeptId, handlung, was })));
			if (stand.entwurf) {
				const [basis, dokument] = [n.basis, n.dokument].map((d) => dokument_pruefen(d, FASSUNG_GRENZEN));
				// Widerspricht sich beides, liegt der Nachtrag noch einmal ganz daneben.
				const e = nachtrag_einfuegen({ basis, dokument }, stand.dokument);
				if (e.dokument.schritte.length <= HOECHSTENS.schritte && alle_zutaten(e.dokument).length <= HOECHSTENS.zutaten) {
					// Zuerst die Fassung: Geht danach etwas schief, kommt alles noch einmal, und sie ist dieselbe.
					if (e.streit) await fassung_behalten(rezeptId, n.fassung, n.dokument, wer, NICHT_UEBERNOMMEN);
					const g = await dokument_sichern(rezeptId, e.dokument, stand.version, wer, 'aufnahme', { jetzt, dazu: async (tx) => void (await zaehlen(tx, 'Nachgetragen')) });
					if (g.art !== 'gesichert') continue;
					return { ziel: rezeptId, spaet: e.streit };
				}
			}
			if (!(await fassung_behalten(rezeptId, n.fassung, n.dokument, wer, NICHT_UEBERNOMMEN))) continue;
			await zaehlen(db, NICHT_UEBERNOMMEN);
			return { ziel: rezeptId, spaet: true };
		}
		throw new Fachfehler('Das Rezept ändert gerade jemand anderes. Bitte gleich noch einmal versuchen.', 503);
	});
}

/* --- Vorschläge ------------------------------------------------------- */

/** Namen für das, was auf der Waage liegt. */
export async function vorschlaege(a: Stand, g: number | null, jetzt = Date.now()): Promise<string[]> {
	const zutaten = alle_zutaten(a.dokument);
	return namen_vorschlagen((await wissen(jetzt)).kandidaten, {
		g,
		genannt: zutaten.filter((z) => a.lage.art === 'neu' || z.gemessen !== null).map((z) => z.name),
		zuletzt: zutaten.find((z) => z.id === a.lage.zuletzt)?.name,
		erwartet: noch_offen(a)
	});
}

/** Verben für den Schritt, der gerade entsteht, das wahrscheinlichste zuerst. */
export async function verbvorschlaege(a: Stand, jetzt = Date.now()): Promise<string[]> {
	const { verben } = await wissen(jetzt);
	const j = a.lage.jetzt;
	const s = a.dokument.schritte.find((x) => x.id === j?.schritt);
	const wartet = j?.beginn === null ? s : undefined;
	const gezaehlt = new Map<string, number>();
	for (const z of wartet?.zutaten ?? []) for (const [v, n] of verben.get(falten(z.name)) ?? []) gezaehlt.set(v, (gezaehlt.get(v) ?? 0) + n);
	const davor = a.dokument.schritte.findLast((x) => x !== wartet && x.text);
	return verben_vorschlagen(davor ? kurz_verb(davor.text) : null, gezaehlt);
}

/* --- Für die Telefone -------------------------------------------------- */

/** Alles, was die Seite „Aufnehmen“ zeigt. Zeiten als Laufzeit, nie als Uhrzeit. null, wenn es keine Aufnahme (mehr) gibt. */
export async function aufnahme_sicht(rezeptId: string, jetzt = Date.now()) {
	const a = await aufnahme_lesen(rezeptId);
	if (!a) return null;
	const { jetzt: j, nebenbei, ...lage } = a.lage;
	const zurueck = await letzte_handlung(a);
	const v = a.lage.phase === 'durchsehen' ? await vergleich(a) : null;
	return {
		rezeptId,
		version: a.version,
		original: a.original,
		dokument: a.dokument,
		lage,
		jetzt: j && { schritt: j.schritt, gelaufen_ms: j.beginn === null ? null : Math.max(0, jetzt - j.beginn) },
		nebenbei: nebenbei.map((x) => ({ schritt: x.schritt, gelaufen_ms: Math.max(0, jetzt - x.beginn) })),
		/** Was Rückgängig zurücknimmt. Mit seiner Id sagt das Gerät, dass es genau das meint. */
		zurueck: zurueck && { id: zurueck.handlung, was: zurueck.was },
		vorschlaege: await vorschlaege(a, null, jetzt),
		verben: await verbvorschlaege(a, jetzt),
		titel_vorschlag: titel_vorschlag(a.dokument),
		/** Beim Nachkochen nach dem Beenden: was anders war, und der Stand, zu dem das gehört. */
		abweichungen: v?.abweichungen ?? [],
		abweichungen_stand: v?.stand ?? null
	};
}
export type Aufnahmesicht = NonNullable<Awaited<ReturnType<typeof aufnahme_sicht>>>;

/** Laufzeiten der Schritte in ms, für Waage und Befehle. */
export const laufzeiten = (a: Aufnahme, jetzt = Date.now()) => new Map(laeufe(a.lage).map((x) => [x.schritt, Math.max(0, jetzt - x.beginn)]));

/** Nur für die Tests: als wäre Styr neu gestartet. */
export function aufnahme_vergessen() {
	beendete.clear();
	ketten.clear();
	wissen_vergessen();
}
