/**
 * Buchen auf den Vorrat – an einer Stelle (2026-12-06, styr-intern #63).
 *
 * Bis dahin rechneten Plus und Minus der Vorratsseite, „Eintragen“ und
 * „Einräumen“ von der Liste je für sich: Bestand lesen, neuen Bestand
 * schreiben. Zwei schnelle Scans an der Station hätten sich dabei
 * überschrieben, und Rückgängig ging nur über den Browser, der die alten
 * Zahlen zurückschickte. Die Station hat keinen solchen Zustand.
 *
 * Jetzt geht jede Mengenänderung durch `buchen()`:
 *
 * - in einer Transaktion, die Vorratszeile gesperrt (`for update`),
 * - nie unter null, gerundet auf drei Stellen wie bisher,
 * - mit einer Zeile im Journal `vorrat_buchung`, die die **tatsächlich**
 *   gebuchte Differenz trägt (Bestand 3, Entnahme 5 → −3),
 * - mit einem Schlüssel vom Gerät: derselbe Schlüssel zweimal bucht
 *   einmal und gibt das erste Ergebnis zurück.
 *
 * `zuruecknehmen()` nimmt eine Buchung über ihre Journalzeile zurück,
 * genau einmal. Hat sie die Vorratszeile erst angelegt, geht die Zeile
 * wieder weg – sonst bliebe nach einem Fehlscan eine Zeile mit 0 stehen
 * und zählte bei „brauchen Aufmerksamkeit“ mit.
 *
 * Wer bucht, meldet die Änderung mit `vorrat_geaendert()` – einmal, auch
 * wenn er mehrere Buchungen macht.
 *
 * Seit 2026-12-18 (styr-intern #80, #81) bucht `buchen()` auf **Chargen**
 * (lib/server/chargen.ts): Einräumen mit den Merkmalen aus dem Code,
 * Entnehmen die älteste zuerst. `vorrat.menge` und `vorrat.haltbar_bis`
 * werden aus den Chargen nachgeführt, das Journal trägt die bewegten
 * Chargen in `chargen`.
 */
import { and, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { db } from './db';
import { bon_sperren, leere_zeile_entfernen, verrechnen, zeilen_zuruecknehmen } from './bon_zeilen';
import { Fachfehler } from './fehler';
import {
	einkaufsposten,
	kauf,
	lebensmittel,
	vorrat,
	vorratBuchung,
	type VorratBuchung
} from './db/schema';
import { gleiche_einheit } from '#lib/menge';
import { ohne_nachschub } from '#lib/kategorien';
import { ereignis_melden, liste_geaendert, melden } from './live';
import { lebensmittel_sperren } from './sperre';
import {
	angleichen,
	auf_charge,
	bewegen,
	chargen_lesen,
	entnahme,
	hat_charge,
	nachfuehren,
	OHNE_MERKMALE,
	stand,
	summe,
	zugang,
	zurueck,
	zusammenlegen,
	type ChargenTeil,
	type Merkmale
} from './chargen';

/** `db` oder die laufende Transaktion – bei einer einzigen Verbindung (PGlite) wichtig. */
export type Abfrage = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** `kamera`: Scan mit der iPhone-Kamera auf der Vorratsseite (styr-intern #76); `kochen`: verbrauch.ts; `waage`: gewogen (lib/server/waage.ts); `bon`: vom Kassenbon (lib/server/kassenbon.ts); `umzug`: zwei Lebensmittel zusammengeführt, nichts kam dazu (zusammenfuehren.ts). */
export type Quelle = 'station' | 'hand' | 'liste' | 'kamera' | 'kochen' | 'waage' | 'bon' | 'umzug';

const runden = (x: number) => Math.round(x * 1000) / 1000;

/** In einer laufenden Transaktion bleiben oder eine öffnen. */
function in_transaktion<T>(q: Abfrage | undefined, fn: (tx: Abfrage) => Promise<T>): Promise<T> {
	return q ? fn(q) : db.transaction((tx) => fn(tx));
}

export type BuchenEingabe = {
	/** Auf diese Zeile buchen. */
	vorratId?: string;
	/** Fehlt `vorratId` (oder gibt es die Zeile nicht mehr), wird so eine Zeile angelegt – nur bei Zugang. */
	neu?: { lebensmittelId: string; einheit: string; ort: string | null };
	/** Mit Vorzeichen: + eingeräumt, − entnommen. */
	menge: number;
	quelle: Quelle;
	benutzerId?: string | null;
	station?: string | null;
	produktId?: string | null;
	schluessel?: string | null;
	anzahl?: number | null;
	jeScan?: number | null;
	kaufId?: string | null;
	postenZurueck?: unknown;
	gekochtId?: string | null;
	/** Kennung des Kassenbons (Quelle `bon`). */
	beleg?: string | null;
	zeitpunkt?: Date;
	/** Datum, Art, Los, Seriennummer aus dem Code (styr-intern #81). Ohne: Charge ohne Datum, Entnahme die älteste zuerst. */
	charge?: Merkmale | null;
	/** Genau diese Charge der Zeile (styr-intern #84, Blatt „Vorrat ändern“). Geht vor `charge`. */
	chargeId?: string | null;
};

export type Gebucht =
	| {
			art: 'gebucht';
			buchung: VorratBuchung;
			/** Bestand der Zeile vor und nach der Buchung. */
			vorher: number;
			nachher: number;
			/** Derselbe Schlüssel kam schon einmal – nichts Neues gebucht. */
			doppelt: boolean;
	  }
	/** Nichts zu entnehmen: Laut Styr ist nichts mehr da. Es wurde nichts gebucht. */
	| { art: 'leer'; vorher: number }
	/** Eine Packung mit dieser Seriennummer liegt schon an der Zeile (styr-intern #81). Nichts gebucht. */
	| { art: 'schon_da'; vorher: number };

export class BuchungsFehler extends Fachfehler {}

/** Das Ergebnis einer früheren Buchung mit demselben Schlüssel. */
async function schon_gebucht(q: Abfrage, schluessel: string): Promise<Gebucht | null> {
	const [b] = await q
		.select()
		.from(vorratBuchung)
		.where(eq(vorratBuchung.schluessel, schluessel))
		.limit(1);
	if (!b) return null;
	const [z] = b.vorratId
		? await q.select({ menge: vorrat.menge }).from(vorrat).where(eq(vorrat.id, b.vorratId))
		: [];
	const nachher = z?.menge ?? 0;
	return { art: 'gebucht', buchung: b, vorher: runden(nachher - b.menge), nachher, doppelt: true };
}

/** Bucht eine Menge auf eine Vorratszeile und schreibt das Journal. Siehe Kopf der Datei. */
export async function buchen(e: BuchenEingabe, q?: Abfrage): Promise<Gebucht> {
	if (!Number.isFinite(e.menge)) throw new BuchungsFehler('Keine Zahl.');
	let unter_minimum: {
		lebensmittel_id: string;
		name: string;
		menge: number;
		mindestmenge: number;
		einheit: string;
	} | null = null;

	const ergebnis = await in_transaktion(q, async (tx) => {
		if (e.schluessel) {
			// Kommt derselbe zweimal im selben Moment, wartet der Zweite, bis der Erste gebucht ist, und findet ihn dann.
			await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${e.schluessel}, 0))`);
			const frueher = await schon_gebucht(tx, e.schluessel);
			if (frueher) return frueher;
		}

		const [zeile] = e.vorratId
			? await tx
					.select({
						id: vorrat.id,
						menge: vorrat.menge,
						haltbarBis: vorrat.haltbarBis,
						geaendertAm: vorrat.geaendertAm,
						lebensmittelId: vorrat.lebensmittelId,
						einheit: vorrat.einheit,
						ort: vorrat.ort
					})
					.from(vorrat)
					.where(eq(vorrat.id, e.vorratId))
					.for('update')
			: [];

		let vorratId: string;
		let lebensmittelId: string;
		let einheit: string;
		let ort: string | null;
		let vorher: number;
		let nachher: number;
		let zeileAngelegt = false;
		let teile: ChargenTeil[];
		const merkmale = e.charge ?? OHNE_MERKMALE;
		const menge = runden(e.menge);

		if (zeile) {
			vorratId = zeile.id;
			lebensmittelId = zeile.lebensmittelId;
			einheit = zeile.einheit;
			ort = zeile.ort;
			vorher = zeile.menge;
			if (menge === 0) return { art: 'leer', vorher } as const;
			await angleichen(tx, zeile);
			if (e.chargeId) {
				teile = await auf_charge(tx, vorratId, e.chargeId, menge);
			} else if (menge > 0) {
				const z = await zugang(tx, vorratId, menge, merkmale, e.zeitpunkt);
				if (z === 'schon_da') return { art: 'schon_da', vorher } as const;
				teile = z;
			} else {
				teile = await entnahme(tx, vorratId, -menge, e.charge);
			}
			if (summe(teile) === 0) return { art: 'leer', vorher } as const;
		} else {
			if (!e.neu) throw new BuchungsFehler('Diese Vorratszeile gibt es nicht mehr.');
			if (!(menge > 0)) return { art: 'leer', vorher: 0 } as const;
			({ lebensmittelId, einheit, ort } = e.neu);
			vorher = 0;
			const [angelegt] = await tx
				.insert(vorrat)
				.values({ lebensmittelId, einheit, ort, menge: 0, geaendertVon: e.benutzerId ?? null })
				.returning({ id: vorrat.id });
			vorratId = angelegt.id;
			zeileAngelegt = true;
			const z = await zugang(tx, vorratId, menge, merkmale, e.zeitpunkt);
			teile = z === 'schon_da' ? [] : z;
		}
		({ menge: nachher } = await nachfuehren(tx, vorratId, {
			geaendertAm: new Date(),
			geaendertVon: e.benutzerId ?? null
		}));

		const diff = runden(nachher - vorher);
		const [buchung] = await tx
			.insert(vorratBuchung)
			.values({
				vorratId,
				lebensmittelId,
				menge: diff,
				einheit,
				ort,
				produktId: e.produktId ?? null,
				quelle: e.quelle,
				benutzerId: e.benutzerId ?? null,
				station: e.station ?? null,
				schluessel: e.schluessel ?? null,
				anzahl: e.anzahl ?? null,
				jeScan: e.jeScan ?? null,
				kaufId: e.kaufId ?? null,
				postenZurueck: e.postenZurueck ?? null,
				gekochtId: e.gekochtId ?? null,
				beleg: e.beleg ?? null,
				chargen: teile,
				zeileAngelegt,
				...(e.zeitpunkt ? { zeitpunkt: e.zeitpunkt } : {})
			})
			.returning();

		// Fällt der Gesamtbestand dieser Einheit durch diese Entnahme unter
		// die Mindestmenge, merken für das Ereignis `bestand_unter_minimum`.
		if (diff < 0) {
			const gesamt = await bestand_gesamt(lebensmittelId, einheit, tx);
			if (gesamt.mindestmenge !== null) {
				const vorher_gesamt = runden(gesamt.menge - diff);
				if (vorher_gesamt >= gesamt.mindestmenge && gesamt.menge < gesamt.mindestmenge) {
					const [lm] = await tx
						.select({ name: lebensmittel.name })
						.from(lebensmittel)
						.where(eq(lebensmittel.id, lebensmittelId))
						.limit(1);
					unter_minimum = {
						lebensmittel_id: lebensmittelId,
						name: lm?.name ?? '?',
						menge: gesamt.menge,
						mindestmenge: gesamt.mindestmenge,
						einheit
					};
				}
			}
		}

		return { art: 'gebucht', buchung, vorher, nachher, doppelt: false } as const;
	});

	if (unter_minimum) {
		ereignis_melden({ art: 'bestand_unter_minimum', daten: unter_minimum });
	}
	return ergebnis;
}

/** Liest einen gespeicherten Einkaufsposten zurück (JSON kennt kein Datum). */
function posten_aus_json(roh: unknown): typeof einkaufsposten.$inferInsert | null {
	if (!roh || typeof roh !== 'object' || typeof (roh as { id?: unknown }).id !== 'string') return null;
	const p = roh as Record<string, unknown>;
	const datum = (w: unknown) => (typeof w === 'string' ? new Date(w) : w instanceof Date ? w : null);
	return {
		id: p.id as string,
		lebensmittelId: (p.lebensmittelId as string | null) ?? null,
		freitext: (p.freitext as string | null) ?? null,
		menge: (p.menge as number | null) ?? null,
		einheit: (p.einheit as string | null) ?? null,
		notiz: (p.notiz as string | null) ?? null,
		erledigt: Boolean(p.erledigt),
		erledigtAm: datum(p.erledigtAm),
		erledigtVon: (p.erledigtVon as string | null) ?? null,
		hinzugefuegtVon: (p.hinzugefuegtVon as string | null) ?? null,
		hinzugefuegtAm: datum(p.hinzugefuegtAm) ?? new Date(),
		haUid: null
	};
}

/** Legt einen von der Liste genommenen Posten zurück. `true`, wenn es einen gab. */
export async function posten_zuruecklegen(roh: unknown, tx: Abfrage): Promise<boolean> {
	const posten = posten_aus_json(roh);
	if (posten) await tx.insert(einkaufsposten).values(posten).onConflictDoNothing();
	return posten !== null;
}

/**
 * Der Kauf gehört nicht mehr zu seinem Kassenbon: Sein Posten kommt zurück
 * auf die Liste, und was nur auf dem Bon stand, gilt nicht mehr als gekauft.
 * Hat ihn inzwischen jemand an der Station eingeräumt, ist er gekauft, und
 * der Posten bleibt weg. `true`, wenn sich die Liste geändert hat.
 */
export async function kauf_loslassen(k: typeof kauf.$inferSelect, tx: Abfrage): Promise<boolean> {
	const los = { beleg: null, belegAngelegt: false, postenZurueck: null };
	if (k.eingeraeumtDurch !== null && k.eingeraeumtDurch !== 'bon') {
		await tx.update(kauf).set(los).where(eq(kauf.id, k.id));
		return false;
	}
	if (k.belegAngelegt) await tx.delete(kauf).where(eq(kauf.id, k.id));
	else await tx.update(kauf).set({ ...los, eingeraeumtAm: null, eingeraeumtDurch: null }).where(eq(kauf.id, k.id));
	return posten_zuruecklegen(k.postenZurueck, tx);
}

export type Zurueckgenommen = {
	art: 'zurueck' | 'schon' | 'fehlt';
	buchung?: VorratBuchung;
	/** Die Liste hat sich geändert (Posten zurück in den Wagen, Nachkauf wieder weg). */
	liste: boolean;
};

/**
 * Nimmt eine Buchung zurück, genau einmal. Hat sie die Zeile angelegt
 * und steht die danach auf 0, geht die Zeile weg. Ein Posten, den die
 * Station dabei aus dem Wagen genommen hat, kommt zurück; einer, den
 * sie wegen der Mindestmenge auf die Liste gesetzt hat, geht wieder,
 * solange er noch offen ist.
 */
export async function zuruecknehmen(buchungId: string, q?: Abfrage): Promise<Zurueckgenommen> {
	return in_transaktion(q, async (tx) => {
		// Vielleicht rechnet gerade ein Kassenbon mit dieser Buchung (bon_zeilen.ts). Die Sperre dafür zuerst, vor jeder Zeile.
		const [vorab] = await tx.select({ quelle: vorratBuchung.quelle }).from(vorratBuchung).where(eq(vorratBuchung.id, buchungId));
		const mit_bon = vorab !== undefined && vorab.quelle !== 'kochen';
		if (mit_bon) await bon_sperren(tx);
		const [b] = await tx
			.select()
			.from(vorratBuchung)
			.where(eq(vorratBuchung.id, buchungId))
			.for('update');
		if (!b) return { art: 'fehlt', liste: false };
		if (b.zurueckgenommenAm) return { art: 'schon', buchung: b, liste: false };

		// Vom Kassenbon gebucht: Damit ist diese Zeile des Bons wieder nicht eingeräumt.
		const nr = b.quelle === 'bon' && b.beleg ? Number(b.schluessel?.split(':').at(-1)) : NaN;
		if (b.beleg && Number.isInteger(nr)) {
			const { liste } = await zeilen_zuruecknehmen(tx, b.beleg, [nr]);
			const [neu] = await tx.select().from(vorratBuchung).where(eq(vorratBuchung.id, b.id));
			return { art: 'zurueck', buchung: neu, liste };
		}
		if (mit_bon) {
			// Erst zählt sie nicht mehr, und ein Bon, den sie deckte, bucht wieder selbst. Dann geht der Bestand zurück. Andersherum
			// ginge verloren, was schon verbraucht ist.
			await tx.update(vorratBuchung).set({ zurueckgenommenAm: new Date() }).where(eq(vorratBuchung.id, b.id));
			await verrechnen(tx, b.id);
		}
		const neu = await umkehren(tx, b);

		let liste = await posten_zuruecklegen(b.postenZurueck, tx);
		if (b.kaufId) {
			await tx
				.update(kauf)
				.set({ eingeraeumtAm: null, eingeraeumtDurch: null })
				.where(eq(kauf.id, b.kaufId));
		}
		if (b.postenAngelegt) {
			const weg = await tx
				.delete(einkaufsposten)
				.where(and(eq(einkaufsposten.id, b.postenAngelegt), eq(einkaufsposten.erledigt, false)))
				.returning({ id: einkaufsposten.id });
			if (weg.length > 0) liste = true;
		}
		if (b.vorratId) await leere_zeile_entfernen(tx, b.vorratId);
		return { art: 'zurueck', buchung: neu, liste };
	});
}

/**
 * Nimmt den Bestand einer Buchung zurück und vermerkt es im Journal, mehr
 * nicht. Der Schlüssel eines Kassenbons ist danach wieder frei, der eines
 * Scans nicht: Den schickt ein Gerät vielleicht noch einmal.
 */
export async function umkehren(tx: Abfrage, b: VorratBuchung, { zeile_behalten = false } = {}): Promise<VorratBuchung> {
	// Eine Buchung vom Bon, die auf 0 geschrumpft ist, hat nichts mehr im Bestand.
	const z = b.vorratId && !(b.quelle === 'bon' && b.zurueckgenommenAm) ? await zeile_sperren(tx, b.vorratId) : null;
	if (z) {
		// Mit Chargen im Journal genau diese zurück, sonst (Buchung von vor styr-intern #80) die Menge.
		const teile = chargen_lesen(b.chargen);
		if (teile) await zurueck(tx, z.id, teile);
		else await bewegen(tx, z.id, -b.menge);
		const { menge } = await nachfuehren(tx, z.id, { geaendertAm: new Date() });
		if (b.zeileAngelegt && menge === 0 && !zeile_behalten && !(await bon_darauf(tx, z.id))) await tx.delete(vorrat).where(eq(vorrat.id, z.id));
	}
	const [neu] = await tx
		.update(vorratBuchung)
		.set({ zurueckgenommenAm: new Date(), ...(b.quelle === 'bon' ? { schluessel: null } : {}) })
		.where(eq(vorratBuchung.id, b.id))
		.returning();
	return neu;
}

/** Sperrt eine Vorratszeile und gleicht ihre Chargen an. `null`: Es gibt sie nicht mehr. */
async function zeile_sperren(tx: Abfrage, vorratId: string): Promise<{ id: string; menge: number } | null> {
	const [z] = await tx
		.select({ id: vorrat.id, menge: vorrat.menge, haltbarBis: vorrat.haltbarBis, geaendertAm: vorrat.geaendertAm })
		.from(vorrat)
		.where(eq(vorrat.id, vorratId))
		.for('update');
	if (z) await angleichen(tx, z);
	return z ?? null;
}

const bon_darauf = async (tx: Abfrage, vorratId: string) =>
	(await tx.$count(vorratBuchung, and(eq(vorratBuchung.vorratId, vorratId), eq(vorratBuchung.quelle, 'bon'), isNull(vorratBuchung.zurueckgenommenAm)))) > 0;

/** Bewegt den Bestand einer Buchung um `diff` und gibt ihre Chargen danach zurück. `vorzeichen`: Zugang oder Entnahme. */
async function nachbuchen(tx: Abfrage, vorratId: string, teile: ChargenTeil[], vorzeichen: number, diff: number): Promise<ChargenTeil[]> {
	if (diff === 0) return teile;
	if (Math.sign(diff) === vorzeichen) {
		// Mehr derselben Art: Zugang in dieselbe Charge (ohne Seriennummer –
		// die gehört der einen Packung), Entnahme die älteste zuerst.
		const erste = teile[0];
		const m: Merkmale | null = erste
			? {
					haltbarBis: erste.haltbarBis ? new Date(erste.haltbarBis) : null,
					datumArt: erste.datumArt,
					nurMonat: erste.nurMonat,
					los: erste.los,
					serie: null
				}
			: null;
		return zusammenlegen([...teile, ...(await bewegen(tx, vorratId, diff, m))]);
	}
	// Weniger: von hinten aus den bewegten Chargen zurücknehmen. Was dabei schon einmal aus einer anderen Packung kam, weil die eigene
	// leer war, steht mit umgekehrtem Vorzeichen darin und ist keine, aus der sich noch etwas nehmen ließe.
	let rest = Math.abs(diff);
	const rueck: ChargenTeil[] = [];
	for (const t of teile.filter((t) => Math.sign(t.menge) === vorzeichen).reverse()) {
		if (rest <= 0) break;
		const n = Math.min(Math.abs(t.menge), rest);
		rueck.unshift({ ...t, menge: Math.sign(t.menge) * n });
		rest = runden(rest - n);
	}
	const zurueckbewegt = await zurueck(tx, vorratId, rueck);
	// Buchung von vor styr-intern #80 ohne Teile: die Menge wie bisher.
	const sonst = rest > 0 ? await bewegen(tx, vorratId, Math.sign(diff) * rest) : [];
	return zusammenlegen([...teile, ...zurueckbewegt, ...sonst]);
}

/**
 * Stepper an der Station: Die letzte Buchung soll `anzahl` Scans zählen
 * statt bisher. Gebucht wird nur die Differenz, nie unter null.
 */
export async function anzahl_aendern(
	buchungId: string,
	anzahl: number,
	q?: Abfrage
): Promise<{ buchung: VorratBuchung; nachher: number } | null> {
	if (!(anzahl >= 1) || anzahl > 999) return null;
	return in_transaktion(q, async (tx) => {
		await bon_sperren(tx);
		const [b] = await tx
			.select()
			.from(vorratBuchung)
			.where(eq(vorratBuchung.id, buchungId))
			.for('update');
		if (!b || b.zurueckgenommenAm || !b.vorratId || !b.jeScan || b.menge === 0) return null;
		const z = await zeile_sperren(tx, b.vorratId);
		if (!z) return null;
		const diff = runden(Math.sign(b.menge) * anzahl * b.jeScan - b.menge);
		const chargen = await nachbuchen(tx, z.id, chargen_lesen(b.chargen) ?? [], Math.sign(b.menge), diff);
		const { menge: nachher } = await nachfuehren(tx, z.id, { geaendertAm: new Date() });
		const [neu] = await tx
			.update(vorratBuchung)
			.set({ menge: runden(b.menge + (nachher - z.menge)), anzahl, chargen })
			.where(eq(vorratBuchung.id, b.id))
			.returning();
		// Steht dieselbe Ware auf einem Kassenbon, ändert sich dessen Buchung mit.
		await verrechnen(tx, b.id);
		return { buchung: neu, nachher: (await stand(tx, z.id)).menge };
	});
}

/**
 * Bringt die eigene Buchung eines Kassenbons auf `soll` (bon_zeilen.ts).
 * Bewegt wird nur der Unterschied: Was inzwischen jemand entnommen hat, bleibt
 * entnommen, und ein Datum, das jemand an die Packung schrieb, bleibt daran.
 * Bei 0 gilt sie als zurückgenommen, bis sie wieder wächst.
 */
export async function buchung_setzen(tx: Abfrage, b: VorratBuchung, soll: number): Promise<void> {
	const gilt = b.zurueckgenommenAm === null;
	let teile = gilt ? (chargen_lesen(b.chargen) ?? []) : [];
	// Hat jemand die Vorratszeile gelöscht, ändert sich nur das Journal.
	const z = b.vorratId ? await zeile_sperren(tx, b.vorratId) : null;
	if (z) {
		teile = await nachbuchen(tx, z.id, teile, 1, runden(soll - (gilt ? b.menge : 0)));
		await nachfuehren(tx, z.id, { geaendertAm: new Date() });
	}
	// War nichts mehr da, was sie hätte zurückgeben können, trägt sie trotzdem nicht mehr als ihre Menge.
	let zuviel = runden(summe(teile) - soll);
	const chargen = teile
		.reverse()
		.map((t) => {
			const weg = Math.min(t.menge, Math.max(0, zuviel));
			zuviel = runden(zuviel - weg);
			return { ...t, menge: runden(t.menge - weg) };
		})
		.filter((t) => t.menge > 0)
		.reverse();
	await tx
		.update(vorratBuchung)
		.set(soll > 0 ? { menge: soll, chargen, zurueckgenommenAm: null } : { zurueckgenommenAm: new Date() })
		.where(eq(vorratBuchung.id, b.id));
}

/**
 * Bestand eines Lebensmittels über alle Zeilen derselben Einheit (Issue
 * styr-intern #59, Punkt 4): Nudeln im HWR 6, in der Küche 1 mit Mindestmenge 2 –
 * das ist nicht knapp. Die Mindestmenge ist die Summe der Mindestmengen,
 * die an diesen Zeilen stehen; steht an keiner eine, gibt es keine.
 */
export async function bestand_gesamt(
	lebensmittelId: string,
	einheit: string,
	q: Abfrage = db
): Promise<{ menge: number; mindestmenge: number | null }> {
	const zeilen = await q
		.select({ menge: vorrat.menge, einheit: vorrat.einheit, mindestmenge: vorrat.mindestmenge })
		.from(vorrat)
		.where(eq(vorrat.lebensmittelId, lebensmittelId));
	let menge = 0;
	let mindest: number | null = null;
	for (const z of zeilen) {
		if (!gleiche_einheit(z.einheit, einheit)) continue;
		menge += z.menge;
		if (z.mindestmenge !== null && z.mindestmenge > 0) mindest = (mindest ?? 0) + z.mindestmenge;
	}
	return { menge: runden(menge), mindestmenge: mindest };
}

/**
 * Was bis zur doppelten Mindestmenge fehlt – der Stand, den Styr als
 * „voll“ ansieht. Ohne Mindestmenge offen lassen, ebenso, wenn nichts
 * fehlt: Wer volle 1000 g ersetzt, weil sie ablaufen, braucht nicht „1 g“.
 */
export function nachkauf_menge(menge: number, mindestmenge: number | null): number | null {
	if (!mindestmenge) return null;
	const fehlt = Math.round((mindestmenge * 2 - menge) * 100) / 100;
	return fehlt > 0 ? Math.max(1, fehlt) : null;
}

/**
 * Steht das Lebensmittel schon auf der Liste? Offen oder abgehakt im
 * Wagen – im zweiten Fall ist der Nachschub schon in der Tasche.
 */
async function auf_der_liste(q: Abfrage, lebensmittelId: string, auch_im_wagen: boolean) {
	const [p] = await q
		.select({ id: einkaufsposten.id })
		.from(einkaufsposten)
		.where(
			auch_im_wagen
				? eq(einkaufsposten.lebensmittelId, lebensmittelId)
				: and(eq(einkaufsposten.lebensmittelId, lebensmittelId), eq(einkaufsposten.erledigt, false))
		)
		.limit(1);
	return Boolean(p);
}

/**
 * „Auf die Liste“ an einer Vorratszeile (aus der Seitenaktion
 * herausgezogen, damit Seite und Station dieselbe Regel nutzen): nichts
 * tun, wenn es schon offen auf der Liste steht, sonst die Menge bis zur
 * doppelten Mindestmenge. Gibt die Id des neuen Postens zurück.
 */
export async function nachkaufen(
	vorratId: string,
	benutzerId: string | null | undefined,
	laufend?: Abfrage
): Promise<{ postenId: string | null } | null> {
	return in_transaktion(laufend, async (q) => {
		const lesen = async () =>
			(
				await q
					.select({
						lebensmittelId: vorrat.lebensmittelId,
						einheit: vorrat.einheit,
						mindestmenge: vorrat.mindestmenge,
						menge: vorrat.menge
					})
					.from(vorrat)
					.where(eq(vorrat.id, vorratId))
					.limit(1)
			)[0];
		let z = await lesen();
		if (!z) return null;
		if (!(await lebensmittel_sperren(q, [z.lebensmittelId])).has(z.lebensmittelId)) {
			// Eben mit einem anderen zusammengelegt: Dorthin ging auch diese Zeile.
			z = await lesen();
			if (!z || !(await lebensmittel_sperren(q, [z.lebensmittelId])).has(z.lebensmittelId)) return null;
		}
		if (await auf_der_liste(q, z.lebensmittelId, false)) return { postenId: null };
		const [p] = await q
			.insert(einkaufsposten)
			.values({
				lebensmittelId: z.lebensmittelId,
				menge: nachkauf_menge(z.menge, z.mindestmenge),
				einheit: z.einheit,
				hinzugefuegtVon: benutzerId ?? null
			})
			.returning({ id: einkaufsposten.id });
		return { postenId: p.id };
	});
}

/**
 * Station beim Entnehmen (styr-intern #70): Fällt der Bestand – über alle
 * Zeilen derselben Einheit – durch diese Buchung unter die Mindestmenge,
 * kommt das Lebensmittel auf die Liste. Nur beim Unterschreiten, sonst
 * trüge jeder weitere Scan neu ein, auch wenn jemand den Posten bewusst
 * gelöscht hat. Nichts, wenn es offen auf der Liste steht oder abgehakt
 * im Wagen liegt, und nie bei Süßigkeiten (`ohne_nachschub()`). Der
 * Posten hat keine Person.
 */
export async function nachkauf_pruefen(
	b: VorratBuchung,
	q: Abfrage
): Promise<string | null> {
	if (b.menge >= 0) return null;
	const { menge, mindestmenge } = await bestand_gesamt(b.lebensmittelId, b.einheit, q);
	if (mindestmenge === null) return null;
	const vorher = runden(menge - b.menge);
	if (!(vorher >= mindestmenge && menge < mindestmenge)) return null;
	const [l] = await q
		.select({ kategorie: lebensmittel.kategorie })
		.from(lebensmittel)
		.where(eq(lebensmittel.id, b.lebensmittelId));
	if (l && ohne_nachschub(l.kategorie)) return null;
	if (await auf_der_liste(q, b.lebensmittelId, true)) return null;
	const [p] = await q
		.insert(einkaufsposten)
		.values({
			lebensmittelId: b.lebensmittelId,
			menge: nachkauf_menge(menge, mindestmenge),
			einheit: b.einheit,
			hinzugefuegtVon: null
		})
		.returning({ id: einkaufsposten.id });
	await q.update(vorratBuchung).set({ postenAngelegt: p.id }).where(eq(vorratBuchung.id, b.id));
	return p.id;
}

/**
 * Welche Zeile ein Scan trifft (styr-intern #59, Entscheidung vom 2026-12-06):
 *
 * - Zugang: die zuletzt geänderte Zeile **derselben Einheit**, sonst keine
 *   (dann legt der Aufrufer eine neue an – auch neben einer Zeile in
 *   anderer Einheit; Styr rechnet nicht um). Hat ein Kassenbon das eben
 *   irgendwo eingeräumt, geht die vor (`eben_vom_bon()`).
 * - Entnahme: nur Zeilen derselben Einheit mit Bestand, die am Ort der
 *   Station zuerst, dann die zuletzt geänderte.
 */
export async function zeile_waehlen(
	lebensmittelId: string,
	einheit: string,
	richtung: 'ein' | 'aus',
	/** Beim Entnehmen bevorzugt; null (Kamera): die zuletzt geänderte Zeile mit Bestand. */
	ort_station: string | null,
	q: Abfrage = db,
	/** Beim Entnehmen (styr-intern #81): eine Zeile, die genau diese Charge hat, geht vor. */
	charge?: Merkmale | null
): Promise<string | null> {
	const zeilen = await q
		.select({ id: vorrat.id, einheit: vorrat.einheit, menge: vorrat.menge, ort: vorrat.ort })
		.from(vorrat)
		.where(eq(vorrat.lebensmittelId, lebensmittelId))
		.orderBy(desc(vorrat.geaendertAm));
	const passend = zeilen.filter((z) => gleiche_einheit(z.einheit, einheit));
	if (richtung === 'ein') {
		const vom_bon = passend.length > 1 ? await eben_vom_bon([lebensmittelId], q) : [];
		return (passend.find((z) => vom_bon.includes(z.id)) ?? passend[0])?.id ?? null;
	}
	const mit_bestand = passend.filter((z) => z.menge > 0);
	if (charge && (charge.haltbarBis || charge.los || charge.serie) && mit_bestand.length > 1) {
		const nach_ort = [...mit_bestand.filter((z) => z.ort === ort_station), ...mit_bestand.filter((z) => z.ort !== ort_station)];
		for (const z of nach_ort) if (await hat_charge(q, z.id, charge)) return z.id;
	}
	return (mit_bestand.find((z) => z.ort === ort_station) ?? mit_bestand[0])?.id ?? null;
}

/**
 * In welche Vorratszeilen Kassenbons in den letzten beiden Tagen etwas
 * eingeräumt haben, die jüngsten zuerst. Kommt dieselbe Ware danach über
 * Station oder Liste, gehört sie dorthin: Der Bon nimmt seine Menge in dieser
 * Zeile zurück, und in einer anderen läge sie sonst doppelt.
 */
export async function eben_vom_bon(lebensmittelIds: string[], q: Abfrage = db): Promise<string[]> {
	const l = await q
		.select({ id: vorratBuchung.vorratId })
		.from(vorratBuchung)
		.where(and(inArray(vorratBuchung.lebensmittelId, lebensmittelIds), eq(vorratBuchung.quelle, 'bon'), isNull(vorratBuchung.zurueckgenommenAm), gte(vorratBuchung.zeitpunkt, new Date(Date.now() - 2 * 86_400_000))))
		.orderBy(desc(vorratBuchung.zeitpunkt));
	return l.flatMap((b) => b.id ?? []);
}

/** Ein frischer Kauf dieses Lebensmittels seit `seit`, der noch nicht eingeräumt ist (älteste zuerst). */
export async function offener_kauf(lebensmittelId: string, seit: Date, q: Abfrage = db) {
	const [k] = await q
		.select()
		.from(kauf)
		.where(
			and(eq(kauf.lebensmittelId, lebensmittelId), gte(kauf.gekauftAm, seit), isNull(kauf.eingeraeumtAm))
		)
		.orderBy(kauf.gekauftAm)
		.limit(1);
	return k ?? null;
}

/** Ein frischer Kauf seit `seit`, den „Einräumen“ auf der Liste oder ein Kassenbon schon gebucht hat. */
export async function schon_gebuchter_kauf(lebensmittelId: string, seit: Date, q: Abfrage = db) {
	const [k] = await q
		.select({ id: kauf.id })
		.from(kauf)
		.where(
			and(
				eq(kauf.lebensmittelId, lebensmittelId),
				gte(kauf.gekauftAm, seit),
				inArray(kauf.eingeraeumtDurch, ['liste', 'bon'])
			)
		)
		.limit(1);
	return Boolean(k);
}

/** Meldet allen offenen Vorratsseiten und der Station, dass sich etwas geändert hat. */
export function vorrat_geaendert(liste = false): void {
	melden('vorrat');
	if (liste) liste_geaendert();
}

/** Die letzten Buchungen für „Zuletzt“ an der Station. */
export async function zuletzt_gebucht(anzahl = 8, q: Abfrage = db) {
	return q
		.select({
			id: vorratBuchung.id,
			lebensmittelId: vorratBuchung.lebensmittelId,
			produktId: vorratBuchung.produktId,
			menge: vorratBuchung.menge,
			einheit: vorratBuchung.einheit,
			quelle: vorratBuchung.quelle,
			zeitpunkt: vorratBuchung.zeitpunkt,
			name: sql<string>`(select name from lebensmittel where id = ${vorratBuchung.lebensmittelId})`
		})
		.from(vorratBuchung)
		.where(isNull(vorratBuchung.zurueckgenommenAm))
		.orderBy(desc(vorratBuchung.zeitpunkt))
		.limit(anzahl);
}
