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
	OHNE_INHALT,
	schritt_id,
	titel_vorschlag,
	zutat_id,
	type Aufnahme,
	type Handlung
} from '#lib/aufnahme';
import { abweichungen_uebernehmen, gemessenes_einsetzen, vergleichen, type Abweichung, type Vorlage } from '#lib/aufnahme_vergleich';
import { falten, name_aufraeumen } from '#lib/eingabe';
import { namen_vorschlagen, verben_vorschlagen } from '#lib/namensvorschlag';
import { text_umrechnen, zutat_umrechnen } from '#lib/portionen';
import { gleich, zusammenfuehren } from '#lib/rezept_abgleich';
import { alle_fotos, alle_zutaten, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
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
	fassung_lesen,
	kopie_anlegen,
	leeren_entwurf_loeschen,
	rezept_anlegen,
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
	wie: (a: Stand) => Promise<{ neu: Aufnahme; dazu: (tx: Abfrage) => Promise<void> } | null>
): Promise<Stand> {
	return nacheinander(rezeptId, async () => {
		for (let i = 0; i < VERSUCHE; i++) {
			const a = await aufnahme_lesen(rezeptId);
			if (!a) throw WEG();
			const e = await wie(a);
			if (!e) return a;
			const g = await dokument_sichern(rezeptId, e.neu.dokument, a.version, a.begonnenVon, 'aufnahme', {
				jetzt,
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
 * weiter. Wird das Rezept schon aufgenommen, steigt man dort ein. Gibt die
 * Id des Entwurfs zurück.
 */
export async function aufnahme_beginnen(
	o: { id: string; rezept?: string; portionen?: number | null },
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
			if (original.entwurf) return im_entwurf(original.id, wer, jetzt, zeile);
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
				schritte: d.schritte.map((s) => ({ ...s, text: text_umrechnen(s.text, faktor), dauer_gemessen_s: null, zutaten: s.zutaten.map(umrechnen) }))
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
			const g = await dokument_sichern(rezeptId, dokument, s.version, wer, 'aufnahme', {
				jetzt,
				dazu: async (tx) => void (await tx.insert(aufnahme).values(zeile(rezeptId, { dokument, lage: neue_lage('neu') })))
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
	return aendern(rezeptId, jetzt, async (a) => {
		const [schon] = await db
			.select({ nr: aufnahmeHandlung.nr })
			.from(aufnahmeHandlung)
			.where(and(eq(aufnahmeHandlung.rezeptId, a.rezeptId), eq(aufnahmeHandlung.handlung, id)));
		if (schon) return null;
		let e: ReturnType<typeof anwenden>;
		try {
			e = anwenden(a, h, id, jetzt);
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
		return {
			neu,
			dazu: async (tx) => {
				const { dokument: nachher } = (await dokument_lesen(rezeptId, tx))!;
				await tx.insert(aufnahmeHandlung).values({
					rezeptId: a.rezeptId,
					handlung: id,
					was,
					gewogen: h.art === 'wiegen' ? h.g : null,
					vorher: { dokument: a.dokument, lage: a.lage },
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
		if (!h || (ziel && h.handlung !== ziel)) return null;
		was = h.was;
		const { vorher } = h;
		// Der Zähler läuft weiter, sonst übersähe die Waage die nächste Zutat. Ihre Null geht um genau dieses Gewicht zurück.
		const tara = h.gewogen === null ? a.lage.tara : { nr: a.lage.tara.nr + 1, g: -h.gewogen };
		return {
			neu: { dokument: h.dokument, lage: { ...vorher.lage, tara } },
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
			const d = abschluss(stand.vorlage ? gemessenes_einsetzen(a.dokument, stand.vorlage.dokument) : a.dokument);
			if (d.schritte.length === 0 && alle_zutaten(d).length === 0) throw new Fachfehler('In dieser Aufnahme steht noch nichts.', 409);
			d.titel = o.titel?.trim() || (stand.original ? `${d.titel.slice(0, 109)} (Variante)` : d.titel) || titel_vorschlag(d);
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

/** Was beim Nachkochen anders war. Leer auch, wenn es das Rezept nicht mehr gibt. */
export async function abweichungen(a: Stand): Promise<Abweichung[]> {
	const original = a.original ? await dokument_lesen(a.original) : null;
	return original && a.vorlage ? vergleichen(original.dokument, a, a.vorlage) : [];
}

class Ueberholt extends Error {}
/** Hält den Entwurf fest. Wirft `Ueberholt`, wenn er nicht mehr der ist, mit dem gerechnet wurde. */
async function entwurf_sperren(tx: Abfrage, a: Pick<Stand, 'id' | 'rezeptId' | 'version'>) {
	const [r] = await tx.select({ version: rezept.version }).from(rezept).where(eq(rezept.id, a.rezeptId)).for('update');
	const [z] = await tx.select({ id: aufnahme.id }).from(aufnahme).where(eq(aufnahme.id, a.id));
	if (!z || r?.version !== a.version) throw new Ueberholt();
}

/** Die Abweichungen kommen ins nachgekochte Rezept, ohne die in `ohne`. Der Stand davor bleibt als Fassung. Gibt die Id des Rezepts zurück. */
export function aufnahme_uebernehmen(rezeptId: string, ohne: readonly string[], wer: string | null, jetzt = Date.now()): Promise<string | null> {
	return nacheinander(rezeptId, async () => {
		for (let i = 0; i < VERSUCHE; i++) {
			const a = await aufnahme_lesen(rezeptId);
			if (!a) return schon_beendet(rezeptId);
			const original = a.original ? await dokument_lesen(a.original) : null;
			if (!original || !a.vorlage) throw new Fachfehler('Das nachgekochte Rezept gibt es nicht mehr. Die Aufnahme lässt sich als eigenes Rezept sichern.', 409);
			const beendet = a.lage.phase === 'laeuft' ? anwenden(a, { art: 'beenden' }, crypto.randomUUID(), jetzt) : a;
			// Neue Fotos gehören noch der Aufnahme. Das Rezept bekommt eigene; bricht es hier ab, räumt Styr sie nach einem Tag weg.
			const alle = alle_fotos(beendet.dokument);
			const fotos = new Map<string, string>(alle.flatMap((b) => (a.lage.herkunft[b] ? [] : [[b, crypto.randomUUID()] as const])));
			for (const [alt, neu] of fotos)
				await db.execute(sql`insert into rezept_schritt_bild (id, rezept_id, daten, typ, groesse)
					select ${neu}::uuid, ${original.id}::uuid, daten, typ, groesse from rezept_schritt_bild where id = ${alt}::uuid`);
			for (const b of alle) if (a.lage.herkunft[b]) fotos.set(b, a.lage.herkunft[b]);
			const d = abweichungen_uebernehmen(original.dokument, beendet, a.vorlage, new Set(ohne), fotos);
			const ids = await gezaehlte(rezeptId);
			try {
				const g = await dokument_sichern(original.id, d, original.version, wer, 'aufnahme', {
					jetzt,
					// Rezept und Entwurf zusammen: Sonst käme beim zweiten Versuch alles noch einmal dazu.
					dazu: async (tx) => {
						await entwurf_sperren(tx, a);
						await zeilen_loeschen(tx, rezeptId);
					}
				});
				if (g.art === 'veraltet') continue;
				if (g.art === 'fehlt') throw WEG();
			} catch (f) {
				// Am Entwurf hat gerade noch jemand etwas geändert. Das soll mit.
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
 * war. Mit `nur_leer` nur, wenn wirklich nichts darin steht: Vielleicht hat
 * gerade jemand etwas eingetragen. Dann kommt undefined, und sie läuft weiter.
 */
export function aufnahme_verwerfen(rezeptId: string, { jetzt = Date.now(), nur_leer = false } = {}): Promise<string | null | undefined> {
	return nacheinander(rezeptId, async () => {
		const a = await aufnahme_lesen(rezeptId);
		if (!a) return schon_beendet(rezeptId);
		const ids = await gezaehlte(rezeptId);
		if (nur_leer) {
			if (!(await leeren_entwurf_loeschen(rezeptId, true))) return undefined;
		} else {
			// Hat sie inzwischen jemand fertiggestellt, ist es ein Rezept und bleibt.
			const weg = await db.transaction(async (tx) => {
				await tx.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, rezeptId)).for('update');
				const [z] = await tx.select({ id: aufnahme.id }).from(aufnahme).where(eq(aufnahme.id, a.id));
				if (z) await zeilen_loeschen(tx, rezeptId);
				return !!z;
			});
			if (!weg) return schon_beendet(rezeptId);
			melden('rezepte');
		}
		beendet_merken(rezeptId, a.original, jetzt, ids);
		melden('aufnahme');
		return a.original;
	});
}

/* --- Nachzügler ------------------------------------------------------- */

const NICHT_UEBERNOMMEN = 'Nicht übernommen';

/**
 * Eine Handlung kam erst nach dem Ende an, weil ihr Gerät kein Netz hatte.
 * Das fertige Rezept ändert sich davon nicht mehr. Sie liegt als Fassung
 * daran, wie ein nicht übernommener Stand aus dem Editor, eine je
 * Bearbeitung (`von`). Hat jemand aus einer gelöschten Aufnahme wieder
 * einen Entwurf gemacht, kommt sie dort hinein. Gibt zurück, wo das Rezept
 * steht, und ob sie nur als Fassung daliegt. null: Das Rezept ist weg, das
 * Gerät behält sie.
 */
export function aufnahme_nachtragen(rezeptId: string, h: Handlung, id: string, von: string, wer: string, jetzt: number): Promise<{ ziel: string | null; spaet: boolean } | null> {
	return nacheinander(rezeptId, async () => {
		const stand = await dokument_lesen(rezeptId);
		const vorbei = beendete.get(rezeptId);
		if (vorbei?.ids.has(id)) return { ziel: vorbei.ziel, spaet: false };
		// Verworfen, oder die Werte sind in ein anderes Rezept übernommen: Dort passt sie nicht mehr hin.
		if (!stand) return OHNE_INHALT.includes(h.art) && vorbei ? { ziel: vorbei.ziel, spaet: false } : null;
		const ziel = rezeptId;
		if (OHNE_INHALT.includes(h.art)) return { ziel, spaet: false };
		const [schon] = await db
			.select({ was: aufnahmeHandlung.was })
			.from(aufnahmeHandlung)
			.where(and(eq(aufnahmeHandlung.rezeptId, rezeptId), eq(aufnahmeHandlung.handlung, id)));
		if (schon) return { ziel, spaet: schon.was === NICHT_UEBERNOMMEN };
		const basis = (!stand.entwurf && (await fassung_lesen(rezeptId, von))) || stand.dokument;
		let neu: Rezeptdokument;
		try {
			neu = anwenden({ dokument: basis, lage: { ...neue_lage('neu'), phase: 'durchsehen' } }, h, id, jetzt).dokument;
		} catch (f) {
			if (f instanceof AufnahmeFehler) throw new Fachfehler(f.message, 409);
			throw f;
		}
		if (gleich(neu, basis)) return { ziel, spaet: false };
		if (stand.entwurf) {
			const g = await dokument_sichern(rezeptId, abschluss(neu), stand.version, wer, 'aufnahme', {
				jetzt,
				dazu: async (tx) => void (await tx.insert(aufnahmeHandlung).values({ rezeptId, handlung: id, was: h.art }))
			});
			if (g.art !== 'gesichert') throw new Fachfehler('Das Rezept ändert gerade jemand anderes. Bitte gleich noch einmal versuchen.', 503);
			return { ziel, spaet: false };
		}
		await fassung_behalten(rezeptId, von, abschluss(neu), wer, NICHT_UEBERNOMMEN);
		await db.insert(aufnahmeHandlung).values({ rezeptId, handlung: id, was: NICHT_UEBERNOMMEN });
		return { ziel, spaet: true };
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
		abweichungen: a.lage.phase === 'durchsehen' ? await abweichungen(a) : []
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
