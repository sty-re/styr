/**
 * Was ein Kassenbon eingeräumt hat, Zeile für Zeile (2026-12-26,
 * docs/kassenbon.md › Nichts doppelt).
 *
 * Eine Zeile ist eingeräumt, wenn ihre Menge im Vorrat angekommen ist: durch
 * das, was jemand über Liste, Station, Kamera oder von Hand gebucht hat
 * (`bon_deckung`), und durch die eigene Buchung des Bons. Die ist immer genau
 * der Rest, und zwar in jeder Reihenfolge:
 *
 * - Erst die Station, dann der Bon: Er bucht nur, was fehlt.
 * - Erst der Bon, dann Station oder Liste: Die neue Buchung gilt, denn sie
 *   kennt vielleicht das Datum, und die des Bons schrumpft um dasselbe.
 * - Nimmt jemand den Scan zurück, wächst sie wieder.
 *
 * Gerechnet wird an einer Stelle, `verteilen()` in lib/kassenbon.ts, für die
 * Vorschau wie fürs Buchen. `ins_lot()` bringt danach die Buchungen in
 * Ordnung. Bewegt wird dabei nur der Unterschied, nie zurück und neu: Sonst
 * ginge verloren, was inzwischen jemand entnommen hat, denn unter null geht
 * kein Bestand.
 *
 * Aufgerufen von kassenbon.ts, station.ts, einraeumen.ts und aus vorrat.ts.
 * Alle nehmen zuerst `bon_sperren()`.
 */
import { and, asc, desc, eq, exists, gt, gte, inArray, isNull, lte, notExists, or, sql, type SQL } from 'drizzle-orm';
import { bonDeckung, bonZeile, kauf, vorrat, vorratBuchung, type BonZeileRow, type VorratBuchung } from './db/schema';
import { buchen, buchung_setzen, kauf_loslassen, umkehren, zeile_waehlen, type Abfrage } from './vorrat';
import { chargen_lesen } from './chargen';
import { EINRAEUMT, verteilen, VORHER, type Deckung, type Fremd } from '#lib/kassenbon';
import { gleiche_einheit, in_einheit } from '#lib/menge';

const TAG = 86_400_000;
/** Plus und gleich wieder Minus war ein Versehen, kein Einräumen. */
const VERSEHEN_MS = 10 * 60_000;
/** Scans desselben Lebensmittels, zwischen denen nicht mehr Zeit liegt, sind eine Runde. */
const RUNDE_MS = 30 * 60_000;
const runden = (x: number) => Math.round(x * 1000) / 1000;

/** Unter diesem Schlüssel steht die eigene Buchung einer Zeile. Es gibt nie zwei. */
export const bon_schluessel = (beleg: string, nr: number) => `bon:${beleg}:${nr}`;
const schluessel_von = (z: Pick<BonZeileRow, 'beleg' | 'nr'>) => bon_schluessel(z.beleg, z.nr);

/**
 * Eins nach dem anderen: Zwei Bons, Bon und Station oder zwei Tipps zugleich
 * rechneten sonst dieselbe Buchung zweimal an. Immer als Erstes in der
 * Transaktion, vor jeder Zeile, sonst warten zwei aufeinander. Deshalb nimmt
 * sie auch, wer sonst mehrere Vorratszeilen in einem Zug bucht oder eine
 * löscht (verbrauch.ts, bestand.ts). Die Nummer steht für „bon“.
 */
export const bon_sperren = (tx: Abfrage) => tx.execute(sql`select pg_advisory_xact_lock(${0x626f6e})`);

const gilt = isNull(vorratBuchung.zurueckgenommenAm);

/** Die eigenen Buchungen zu Zeilen. Auf 0 geschrumpft gelten sie als zurückgenommen, sind aber noch da. */
async function eigene(q: Abfrage, zeilen: Pick<BonZeileRow, 'beleg' | 'nr'>[]): Promise<Map<string, VorratBuchung>> {
	const l = zeilen.length ? await q.select().from(vorratBuchung).where(inArray(vorratBuchung.schluessel, zeilen.map(schluessel_von))) : [];
	return new Map(l.map((b) => [b.schluessel!, b]));
}

type Kauf = typeof kauf.$inferSelect;
/**
 * Die Käufe, zu denen Buchungen gehören: „Einräumen“ auf der Liste trägt an
 * Buchung und Käufen dieselbe Zeit, und ein Scan nennt seinen. Von sechs
 * Packungen, einzeln gescannt, nennt ihn nur die erste. Er gilt aber für die
 * Runde, bis seine Menge beisammen ist. Hat ihn ein Bon schon von der Liste
 * genommen, nennt ihn keine mehr. Einen Tag lang gilt er trotzdem, sonst hinge
 * es davon ab, ob der Bon oder die Station schneller war.
 */
async function kaeufe_zu(q: Abfrage, buchungen: VorratBuchung[]): Promise<Map<string, Kauf[]>> {
	const ids = buchungen.flatMap((b) => b.kaufId ?? []);
	const liste = buchungen.filter((b) => b.quelle === 'liste');
	const scans = buchungen.filter((b) => b.quelle === 'station' || b.quelle === 'kamera').sort((x, y) => x.zeitpunkt.getTime() - y.zeitpunkt.getTime());
	const von = (x: VorratBuchung[]) => inArray(kauf.lebensmittelId, [...new Set(x.map((b) => b.lebensmittelId))]);
	const gesucht = [
		...(ids.length ? [inArray(kauf.id, ids)] : []),
		...(liste.length ? [and(von(liste), eq(kauf.eingeraeumtDurch, 'liste'), inArray(kauf.eingeraeumtAm, liste.map((b) => b.zeitpunkt)))] : []),
		...(scans.length ? [and(von(scans), eq(kauf.eingeraeumtDurch, 'bon'), eq(kauf.belegAngelegt, false), gte(kauf.gekauftAm, new Date(scans[0].zeitpunkt.getTime() - TAG)))] : [])
	];
	const l = gesucht.length ? await q.select().from(kauf).where(or(...gesucht)).orderBy(desc(kauf.gekauftAm)) : [];
	const gehoert = (k: Kauf, b: VorratBuchung) =>
		b.quelle === 'liste' ? k.eingeraeumtDurch === 'liste' && k.lebensmittelId === b.lebensmittelId && k.eingeraeumtAm?.getTime() === b.zeitpunkt.getTime() : k.id === b.kaufId;
	const aus = new Map(buchungen.map((b) => [b.id, l.filter((k) => gehoert(k, b))]));
	const runden_je = new Map<string, { kauf: Kauf; fehlt: number; bis: number }>();
	for (const b of scans) {
		const wann = b.zeitpunkt.getTime();
		const [k] = aus.get(b.id)!;
		const davor = runden_je.get(b.lebensmittelId);
		const runde = davor && wann <= davor.bis ? davor : null;
		// Steht an dem Posten keine Menge, oder „1 Kasten“, gilt er für alles in dieser Runde.
		const r = k ? { kauf: k, fehlt: (k.menge && in_einheit(k.menge, k.einheit ?? '', b.einheit)) || Infinity } : runde && runde.fehlt > 0 ? runde : null;
		if (r) {
			aus.set(b.id, [r.kauf]);
			runden_je.set(b.lebensmittelId, { kauf: r.kauf, fehlt: runden(r.fehlt - b.menge), bis: wann + RUNDE_MS });
			continue;
		}
		const beim_bon = runde ? undefined : l.find((x) => x.eingeraeumtDurch === 'bon' && x.lebensmittelId === b.lebensmittelId && x.gekauftAm <= b.zeitpunkt && wann - x.gekauftAm.getTime() <= TAG);
		if (beim_bon) aus.set(b.id, [beim_bon]);
	}
	return aus;
}

/**
 * Ein Minus von Hand gleich nach einem Plus an derselben Zeile nimmt es zurück,
 * das jüngste Plus davor zuerst. Dafür muss es dieselbe Packung treffen oder
 * genauso viel sein: Wer neue Eier einträgt und dann die alten wegwirft, hat
 * sich nicht vertan.
 */
function versehen(hand: VorratBuchung[]): Map<string, Fremd['versehen']> {
	const plus = hand.filter((b) => b.menge > 0).reverse();
	const aus = new Map<string, Fremd['versehen']>(plus.map((b) => [b.id, []]));
	const uebrig = new Map(plus.map((b) => [b.id, b.menge]));
	for (const m of hand.filter((b) => b.menge < 0)) {
		let rest = -m.menge;
		for (const p of plus) {
			const her = m.zeitpunkt.getTime() - p.zeitpunkt.getTime();
			const weg = Math.min(rest, uebrig.get(p.id)!);
			if (p.vorratId !== m.vorratId || her < 0 || her > VERSEHEN_MS || weg <= 0) continue;
			if (-m.menge !== p.menge && !(chargen_lesen(m.chargen) ?? []).some((t) => (chargen_lesen(p.chargen) ?? []).some((u) => u.chargeId === t.chargeId))) continue;
			aus.get(p.id)!.push({ am: m.zeitpunkt, menge: weg });
			uebrig.set(p.id, runden(uebrig.get(p.id)! - weg));
			rest = runden(rest - weg);
		}
	}
	return aus;
}

export type Umfeld = {
	/** Was Bons rund um diese Zeit eingeräumt haben. */
	zeilen: BonZeileRow[];
	/** Was andere gebucht haben, ohne das, was schon Zeilen außerhalb davon deckt. */
	fremde: Fremd[];
	deckungen: Deckung<BonZeileRow>[];
};

/**
 * Was zu Lebensmitteln rund um diese Zeiten gebucht ist. Fünf Tage in beide
 * Richtungen genügen, weiter reicht kein Einkauf (`zeiten()`). `deckt`: dazu
 * die Zeilen, die diese Buchung deckt, egal wie alt sie sind.
 */
export async function umfeld(q: Abfrage, lebensmittelIds: string[], um: Date[], deckt?: string): Promise<Umfeld> {
	if (lebensmittelIds.length === 0) return { zeilen: [], fremde: [], deckungen: [] };
	const wann = um.map((d) => d.getTime());
	const [von, bis] = [new Date(Math.min(...wann) - 5 * TAG), new Date(Math.max(...wann) + 5 * TAG)];
	const von_dieser = deckt && exists(q.select({ x: bonDeckung.nr }).from(bonDeckung).where(and(eq(bonDeckung.beleg, bonZeile.beleg), eq(bonDeckung.nr, bonZeile.nr), eq(bonDeckung.buchungId, deckt))));
	const zeilen = await q
		.select()
		.from(bonZeile)
		.where(and(inArray(bonZeile.lebensmittelId, lebensmittelIds), gt(bonZeile.menge, 0), or(and(gte(bonZeile.kasseAm, von), lte(bonZeile.kasseAm, bis)), von_dieser || undefined)))
		.orderBy(asc(bonZeile.kasseAm), asc(bonZeile.beleg), asc(bonZeile.nr));
	const beginn = new Date(Math.min(von.getTime(), ...zeilen.map((z) => z.kasseAm.getTime() - TAG)));
	const buchungen = await q
		.select()
		.from(vorratBuchung)
		.where(and(inArray(vorratBuchung.lebensmittelId, lebensmittelIds), inArray(vorratBuchung.quelle, [...EINRAEUMT, ...VORHER]), gilt, gte(vorratBuchung.zeitpunkt, beginn)))
		.orderBy(asc(vorratBuchung.zeitpunkt));
	const zugaenge = buchungen.filter((b) => b.menge > 0);
	const kaeufe = await kaeufe_zu(q, zugaenge);
	const irrtum = versehen(buchungen.filter((b) => b.quelle === 'hand'));

	const je_zeile = new Map(zeilen.map((z) => [schluessel_von(z), z]));
	const alle = zugaenge.length ? await q.select().from(bonDeckung).where(inArray(bonDeckung.buchungId, zugaenge.map((b) => b.id))) : [];
	const vergeben = new Map<string, number>();
	for (const d of alle) if (!je_zeile.has(schluessel_von(d))) vergeben.set(d.buchungId, (vergeben.get(d.buchungId) ?? 0) + d.menge);
	return {
		zeilen,
		fremde: zugaenge.map((b) => ({
			id: b.id,
			lebensmittelId: b.lebensmittelId,
			quelle: b.quelle,
			menge: runden(b.menge - (vergeben.get(b.id) ?? 0)),
			einheit: b.einheit,
			stueck: b.anzahl,
			zeitpunkt: b.zeitpunkt,
			da: b.vorratId !== null,
			kaeufe: kaeufe.get(b.id)!,
			versehen: irrtum.get(b.id) ?? []
		})),
		deckungen: alle.flatMap((d) => {
			const zeile = je_zeile.get(schluessel_von(d));
			return zeile ? [{ zeile, buchung: d.buchungId, menge: d.menge, zaehlt: d.zaehlt }] : [];
		})
	};
}

type InsLot = {
	benutzerId?: string | null;
	/** Darf eine Vorratszeile entstehen? Nur, wenn gerade jemand einräumt. Hat sie jemand gelöscht, bleibt sie es. */
	anlegen?: boolean;
	/** Diese Buchung hat sich geändert. */
	buchungId?: string;
};

/**
 * Danach stimmt die Rechnung zu einem Lebensmittel rund um diese Zeiten wieder:
 * Jede Zeile ist genau einmal da, und keine Buchung bleibt frei, die eine
 * decken könnte. Gehört hinter jede Änderung an Zeilen und an dem, was sie deckt.
 */
export async function ins_lot(tx: Abfrage, lebensmittelId: string, um: Date[], o: InsLot = {}): Promise<void> {
	const u = await umfeld(tx, [lebensmittelId], um, o.buchungId);
	if (u.zeilen.length === 0) return;
	const { deckungen, rest } = verteilen(u.zeilen, u.fremde, u.deckungen);

	const wie = (d: typeof bonDeckung.$inferSelect) => `${schluessel_von(d)}|${d.buchungId}|${d.menge}|${d.zaehlt}`;
	const ist = await tx.select().from(bonDeckung).where(or(...u.zeilen.map((z) => and(eq(bonDeckung.beleg, z.beleg), eq(bonDeckung.nr, z.nr)))));
	const soll = deckungen.map((d) => ({ beleg: d.zeile.beleg, nr: d.zeile.nr, buchungId: d.buchung, menge: d.menge, zaehlt: d.zaehlt }));
	const [ist_so, soll_so] = [new Set(ist.map(wie)), new Set(soll.map(wie))];
	for (const d of ist.filter((d) => !soll_so.has(wie(d)))) await tx.delete(bonDeckung).where(and(eq(bonDeckung.buchungId, d.buchungId), eq(bonDeckung.beleg, d.beleg), eq(bonDeckung.nr, d.nr)));
	const neu = soll.filter((d) => !ist_so.has(wie(d)));
	if (neu.length) await tx.insert(bonDeckung).values(neu);

	const da = await eigene(tx, u.zeilen);
	for (const z of u.zeilen) {
		const b = da.get(schluessel_von(z));
		if (runden(rest.get(z)! - (b && !b.zurueckgenommenAm ? b.menge : 0)) === 0) continue;
		if (b) {
			await buchung_setzen(tx, b, rest.get(z)!);
			continue;
		}
		const vorratId = (await zeile_des_scans(tx, o.buchungId, z)) ?? (await zeile_waehlen(z.lebensmittelId, z.einheit, 'ein', null, tx));
		if (!vorratId && !o.anlegen) continue;
		await buchen(
			{
				vorratId: vorratId ?? undefined,
				neu: { lebensmittelId: z.lebensmittelId, einheit: z.einheit, ort: z.ort },
				menge: rest.get(z)!,
				quelle: 'bon',
				beleg: z.beleg,
				schluessel: schluessel_von(z),
				// Wann der Bon es einräumte, auch wenn erst ein zurückgenommener Scan die Buchung nötig macht.
				zeitpunkt: z.am,
				benutzerId: o.benutzerId ?? null
			},
			tx
		);
	}
}

/** Springt der Bon für einen Scan ein, den jemand zurücknimmt, dann dort, wo die Ware liegt. */
async function zeile_des_scans(tx: Abfrage, buchungId: string | undefined, z: BonZeileRow): Promise<string | null> {
	if (!buchungId) return null;
	const [v] = await tx.select({ id: vorrat.id, einheit: vorrat.einheit }).from(vorratBuchung).innerJoin(vorrat, eq(vorrat.id, vorratBuchung.vorratId)).where(eq(vorratBuchung.id, buchungId));
	return v && gleiche_einheit(v.einheit, z.einheit) ? v.id : null;
}

/** Eine Buchung, die ein Bon anrechnen kann, ist neu, wurde größer, kleiner oder zurückgenommen. */
export async function verrechnen(tx: Abfrage, buchungId: string): Promise<void> {
	const [b] = await tx.select().from(vorratBuchung).where(eq(vorratBuchung.id, buchungId));
	if (!b || ![...EINRAEUMT, ...VORHER].includes(b.quelle)) return;
	// Über die Liste kommt manches erst Tage später in den Schrank. Welche Einkäufe es waren, sagen dann die Käufe.
	const kaeufe = (await kaeufe_zu(tx, [b])).get(b.id)!;
	await ins_lot(tx, b.lebensmittelId, [b.zeitpunkt, ...kaeufe.map((k) => k.gekauftAm)], { buchungId: b.id });
}

/** Die Zeilen eines Bons, wie sie eingeräumt sind: was andere davon gebucht haben und was er selbst. */
export async function eingeraeumte_zeilen(q: Abfrage, beleg: string): Promise<(BonZeileRow & { gedeckt: number; eigene: VorratBuchung | null })[]> {
	const zeilen = await q.select().from(bonZeile).where(eq(bonZeile.beleg, beleg));
	const da = await eigene(q, zeilen);
	const deckungen = await q.select().from(bonDeckung).where(eq(bonDeckung.beleg, beleg));
	return zeilen.map((z) => {
		const b = da.get(schluessel_von(z));
		return { ...z, gedeckt: runden(deckungen.filter((d) => d.nr === z.nr).reduce((s, d) => s + d.zaehlt, 0)), eigene: b && !b.zurueckgenommenAm ? b : null };
	});
}

/**
 * Nimmt Zeilen eines Bons zurück, ohne `nrs` alle: Bestand, Einkaufsliste und
 * Käufe stehen danach da wie zuvor. Was über Station oder Liste eingeräumt
 * wurde, bleibt und ist wieder frei. `gebucht`: wie viele der Bon selbst
 * gebucht hatte.
 */
export async function zeilen_zuruecknehmen(tx: Abfrage, beleg: string, nrs?: number[]): Promise<{ gebucht: number; liste: boolean }> {
	if (nrs?.length === 0) return { gebucht: 0, liste: false };
	const diese = and(eq(bonZeile.beleg, beleg), nrs ? inArray(bonZeile.nr, nrs) : undefined);
	const zeilen = await tx.select().from(bonZeile).where(diese);
	const da = [...(await eigene(tx, zeilen)).values()];
	await kaeufe_uebergeben(tx, beleg, zeilen);
	for (const b of da) await umkehren(tx, b, { zeile_behalten: true });
	await tx.delete(bonZeile).where(diese);
	// Was diese Zeilen deckte, deckt jetzt vielleicht andere, etwa denselben Bon, noch einmal eingescannt.
	for (const z of new Map(zeilen.map((z) => [z.lebensmittelId, z])).values()) await ins_lot(tx, z.lebensmittelId, [z.kasseAm]);
	for (const id of new Set(da.flatMap((b) => b.vorratId ?? []))) await leere_zeile_entfernen(tx, id);
	return { gebucht: da.filter((b) => !b.zurueckgenommenAm).length, liste: await kaeufe_freigeben(tx, beleg) };
}

/**
 * Hat die Station nach dem Bon gescannt, was auf der Liste abgehakt war, ist es
 * eingeräumt, auch wenn der Bon geht: Der Kauf und sein Posten gehören dann dem
 * Scan, so wie ohne Bon. Sonst läge die Milch wieder im Wagen, und „Einräumen“
 * brächte sie ein zweites Mal. Zwei Posten, zweimal gescannt: Jeder bekommt
 * seinen.
 */
async function kaeufe_uebergeben(tx: Abfrage, beleg: string, zeilen: BonZeileRow[]): Promise<void> {
	for (const z of zeilen) {
		const scans = await tx
			.select({ b: vorratBuchung })
			.from(bonDeckung)
			.innerJoin(vorratBuchung, eq(vorratBuchung.id, bonDeckung.buchungId))
			.where(and(eq(bonDeckung.beleg, z.beleg), eq(bonDeckung.nr, z.nr), inArray(vorratBuchung.quelle, ['station', 'kamera']), isNull(vorratBuchung.kaufId)))
			.orderBy(asc(vorratBuchung.zeitpunkt));
		if (scans.length === 0) continue;
		const diese = and(eq(kauf.beleg, beleg), eq(kauf.lebensmittelId, z.lebensmittelId), eq(kauf.eingeraeumtDurch, 'bon'), eq(kauf.belegAngelegt, false));
		for (const [i, k] of (await tx.select().from(kauf).where(diese).orderBy(asc(kauf.gekauftAm)).limit(scans.length)).entries()) {
			const { b } = scans[i];
			await tx.update(kauf).set({ eingeraeumtAm: b.zeitpunkt, eingeraeumtDurch: b.quelle, beleg: null, postenZurueck: null }).where(eq(kauf.id, k.id));
			await tx.update(vorratBuchung).set({ kaufId: k.id, postenZurueck: k.postenZurueck }).where(eq(vorratBuchung.id, b.id));
		}
	}
}

/**
 * Kam die Vorratszeile mit einem Einkauf, von dem ein Bon weiß, und ist nichts
 * mehr darin und nichts mehr gebucht, geht sie wieder. Mit Mindestmenge oder
 * Notiz bleibt sie: Dann hat sie jemand zu seiner gemacht.
 */
export async function leere_zeile_entfernen(tx: Abfrage, vorratId: string): Promise<void> {
	const buchung = (was: SQL | undefined) => tx.select({ x: vorratBuchung.id }).from(vorratBuchung).where(and(eq(vorratBuchung.vorratId, vorrat.id), was));
	const leer = and(eq(vorrat.menge, 0), isNull(vorrat.mindestmenge), isNull(vorrat.notiz), notExists(buchung(gilt)));
	await tx.delete(vorrat).where(and(eq(vorrat.id, vorratId), leer, exists(buchung(eq(vorratBuchung.quelle, 'bon'))), exists(buchung(eq(vorratBuchung.zeileAngelegt, true)))));
}

/** Käufe und Posten, die der Bon an sich genommen hat und die keine seiner Zeilen mehr braucht. `true`, wenn sich die Liste geändert hat. */
async function kaeufe_freigeben(tx: Abfrage, beleg: string): Promise<boolean> {
	const noch_da = exists(tx.select({ x: bonZeile.nr }).from(bonZeile).where(and(eq(bonZeile.beleg, beleg), eq(bonZeile.lebensmittelId, kauf.lebensmittelId))));
	let liste = false;
	for (const k of await tx.select().from(kauf).where(and(eq(kauf.beleg, beleg), sql`not ${noch_da}`))) if (await kauf_loslassen(k, tx)) liste = true;
	return liste;
}
