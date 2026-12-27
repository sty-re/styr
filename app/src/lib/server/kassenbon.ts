/**
 * Kassenbon → Vorrat (2026-12-26, docs/kassenbon.md).
 *
 * Eine andere App liest den Bon, etwa Kvit, oder ein Assistent über MCP. Beide
 * rufen `kassenbon.…` auf (befehle/kassenbon.ts). Styr weiß, was die Zeilen
 * bei uns sind, und bucht:
 *
 * - **Abgleichen** ändert nichts und sagt zu jeder Zeile, was geschähe.
 *   Gemerkte Namen (`bon_name`) sind sicher, alles andere ist vermutet: der
 *   Vorschlag des Absenders oder ein Lebensmittel, das genauso heißt.
 * - **Einräumen** bucht, was der Vorrat schon führt. Das ist die Regel von
 *   „Einräumen“ auf der Liste (einraeumen.ts): Brötchen bekommen keine
 *   Vorratszeile, nur weil sie jemand gekauft hat. Wer etwas neu aufnehmen
 *   will, sagt es einmal (`bon_merken()`). Was ein Mensch so eingeräumt hat,
 *   gilt danach als bestätigt.
 * - **Nichts doppelt.** Was rund um den Einkauf über Liste, Station, Kamera
 *   oder von Hand eingeräumt wurde, zählt mit, gebucht wird nur der Rest. Die
 *   Rechnung dazu steht in lib/kassenbon.ts und bon_zeilen.ts und stimmt auch,
 *   wenn die Station erst nach dem Bon kommt.
 * - **Die Liste** räumt sich mit auf: Was auf dem Bon steht, ist gekauft.
 *
 * Gebucht wird nur über `buchen()`, zurück geht es über das Journal.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from './db';
import { benutzer, bonMenge, bonName, bonZeile, einkaufsposten, kauf, lebensmittel, vorrat, vorratBuchung } from './db/schema';
import { bon_schluessel, bon_sperren, eingeraeumte_zeilen, ins_lot, umfeld, zeilen_zuruecknehmen } from './bon_zeilen';
import { lebensmittel_sperren } from './sperre';
import { Fachfehler } from './fehler';
import { lagerorte_lesen, ort_gueltig } from './lagerorte';
import { lebensmittel_finden } from './lebensmittel';
import { vorrat_geaendert, type Abfrage } from './vorrat';
import { waise_entfernen } from './zusammenfuehren';
import { menge_zerlegen, name_aufraeumen } from '#lib/eingabe';
import { bon_kennung, fraglich, gekauft_am, kasse_von, laden_kennung, menge_deuten, menge_merken, menge_vorschlagen, verteilen, VORHER, zeiten, type BonZeile, type Deckbar, type Gemerkt } from '#lib/kassenbon';
import { kategorie_raten } from '#lib/kategorie-raten';
import { namensvarianten } from '#lib/mehrzahl';
import { einheit_grundform, gleiche_einheit, in_einheit } from '#lib/menge';
import { ort_raten } from '#lib/orte';

export type Bon = {
	/** Kennung beim Absender. Derselbe Bon hat immer dieselbe. */
	beleg: string;
	laden: string | null;
	/** Tag des Einkaufs, JJJJ-MM-TT. */
	tag: string;
	/** HH:MM, wenn sie zu lesen war. */
	uhrzeit: string | null;
	zeilen: BonZeile[];
};

/**
 * - `bereit`: kommt beim Einräumen in den Vorrat.
 * - `menge_fehlt`: Was es ist, steht fest, aber nicht, wie viel: 1,2 kg Bananen, und der Vorrat zählt Stück.
 * - `neu`: steht nicht im Vorrat. Bleibt liegen, bis es jemand aufnimmt.
 * - `ohne`: kommt nie in den Vorrat, das hat jemand so gesagt.
 * - `eingeraeumt`: lag schon im Vorrat, ehe der Bon kam.
 * - `gebucht`: von diesem Bon eingeräumt.
 */
export type Bonstand = 'bereit' | 'menge_fehlt' | 'neu' | 'ohne' | 'eingeraeumt' | 'gebucht';

export type Abgleich = {
	nr: number;
	stand: Bonstand;
	/** Hat ein Mensch bestätigt. Sonst ist es vermutet. */
	sicher: boolean;
	lebensmittel: { id: string; name: string } | null;
	/** Was dazukommt, beim Gebuchten, was dazukam. Bei `neu` ein Vorschlag, was es sein könnte. */
	menge: number | null;
	einheit: string | null;
	ort: string | null;
	/** Wie viel davon vorher schon eingeräumt war. */
	schon: number;
	/** Geht beim Einräumen von der Einkaufsliste, auch wenn der Vorrat es nicht führt. */
	auf_der_liste: boolean;
};

/** Mit dem, was nur das Einräumen braucht. */
type Geplant = Abgleich & {
	zeile: BonZeile;
	/** Was die Zeile im Ganzen ausmacht, in `einheit`. */
	ganz: number;
	/** Was bisher gemerkt ist, je Stück und in `einheit`. */
	bisher: number | null;
	/** Geht von der Einkaufsliste, auch wenn der Vorrat es nicht führt. */
	listeId: string | null;
	/** Von diesem Bon schon eingeräumt. */
	drin: boolean;
};

const runden = (x: number) => Math.round(x * 1000) / 1000;

async function planen(b: Bon, q: Abfrage): Promise<Geplant[]> {
	if (b.zeilen.length === 0) return [];
	const laden = laden_kennung(b.laden);
	const kennung = new Map(b.zeilen.map((z) => [z.nr, bon_kennung(z.text)]));
	const gemerkt = await q
		.select()
		.from(bonName)
		.where(inArray(bonName.kennung, [...new Set(kennung.values())]))
		.orderBy(desc(bonName.zuletztAm));
	const alle = await q
		.select({ id: lebensmittel.id, name: lebensmittel.name, einheit: lebensmittel.standardEinheit, kategorie: lebensmittel.kategorie })
		.from(lebensmittel)
		.orderBy(asc(lebensmittel.angelegtAm));
	const nach_id = new Map(alle.map((l) => [l.id, l]));
	const nach_name = new Map([...alle].reverse().map((l) => [bon_kennung(l.name), l]));
	nach_name.delete('');
	const heisst = (name: string | null) =>
		name ? (nach_name.get(bon_kennung(name)) ?? namensvarianten(name).map((v) => nach_name.get(bon_kennung(v))).find(Boolean)) : undefined;

	const orte = await lagerorte_lesen(q);
	const zeilen = await q
		.select({ lebensmittelId: vorrat.lebensmittelId, einheit: vorrat.einheit, ort: vorrat.ort })
		.from(vorrat)
		// Steht Mehl in Keller und Küche, wird aufgefüllt, womit zuletzt jemand gearbeitet hat (wie einraeumen.ts).
		.orderBy(desc(vorrat.geaendertAm));
	const drin = new Map((await eingeraeumte_zeilen(q, b.beleg)).map((z) => [z.nr, z]));
	const gesagt = new Map((await q.select().from(bonMenge).where(eq(bonMenge.beleg, b.beleg))).map((m) => [`${m.nr}|${m.kennung}`, m]));
	const auf_der_liste = new Set((await q.select({ id: einkaufsposten.lebensmittelId }).from(einkaufsposten).where(lte(einkaufsposten.hinzugefuegtAm, zeiten(kasse_von(b)).notiert_bis))).map((p) => p.id));

	const plan = b.zeilen.map((zeile): Geplant => {
		const k = kennung.get(zeile.nr)!;
		const hier = gemerkt.find((g) => g.kennung === k && g.laden === laden);
		// In einem anderen Laden hieß es genauso. Wahrscheinlich dasselbe, aber das soll jemand ansehen.
		const g = hier ?? gemerkt.find((x) => x.kennung === k);
		const leer = { nr: zeile.nr, zeile, ganz: 0, bisher: null, schon: 0, auf_der_liste: false, sicher: hier !== undefined, listeId: null, drin: false };
		const f = drin.get(zeile.nr);
		if (f && f.menge > 0) {
			const l = nach_id.get(f.lebensmittelId)!;
			return { ...leer, drin: true, sicher: true, stand: f.eigene ? 'gebucht' : 'eingeraeumt', lebensmittel: { id: l.id, name: l.name }, ganz: f.menge, menge: f.eigene?.menge ?? f.menge, einheit: f.einheit, ort: f.ort, schon: f.eigene ? f.gedeckt : f.menge };
		}
		const rat = heisst(zeile.vorschlag) ?? heisst(zeile.name);
		if (g && !g.lebensmittelId) {
			// Von der Liste geht es trotzdem. War es zugeordnet, ehe jemand „nie“ sagte, gilt das und nicht der Name.
			const v = g.vorher as Vorher | null;
			const war = v && 'name' in v ? nach_id.get(v.name?.lebensmittelId ?? '') : undefined;
			const listeId = (war ?? rat)?.id ?? null;
			return { ...leer, stand: 'ohne', lebensmittel: null, menge: null, einheit: null, ort: null, listeId, auf_der_liste: listeId !== null && auf_der_liste.has(listeId) };
		}
		const l = g?.lebensmittelId ? nach_id.get(g.lebensmittelId) : rat;
		if (!l) {
			const ort = ort_raten(orte, kategorie_raten(zeile.name ?? zeile.text));
			return { ...leer, sicher: false, stand: 'neu', lebensmittel: null, ...menge_vorschlagen(zeile, null), ort };
		}
		const mit = { ...leer, lebensmittel: { id: l.id, name: l.name }, auf_der_liste: auf_der_liste.has(l.id), listeId: l.id };
		const da = zeilen.filter((v) => v.lebensmittelId === l.id);
		const lose = l.kategorie === 'obst-gemuese';
		const ziel = (gedeutet: number | null, einheit: string, ort: string | null, sicher: boolean): Geplant => {
			// Hat jemand gesagt, wie viel es auf diesem Bon ist, gilt das.
			const m = gesagt.get(`${zeile.nr}|${k}`);
			const menge = (m && in_einheit(m.menge, m.einheit, einheit)) ?? gedeutet;
			const bisher = g && !g.jeKilo && g.einheit && gleiche_einheit(g.einheit, einheit) ? g.menge : null;
			return { ...mit, sicher, stand: menge === null ? 'menge_fehlt' : 'bereit', ganz: menge ?? 0, bisher, menge, einheit, ort };
		};

		const wie_gemerkt = g?.einheit ? da.find((v) => gleiche_einheit(v.einheit, g.einheit)) : undefined;
		if (wie_gemerkt) return ziel(menge_deuten(zeile, wie_gemerkt.einheit, g), wie_gemerkt.einheit, wie_gemerkt.ort, mit.sicher);
		if (g?.anlegen && g.einheit) return ziel(menge_deuten(zeile, g.einheit, g), g.einheit, g.ort ?? ort_raten(orte, l.kategorie), mit.sicher);
		if (da.length > 0) {
			const v = da.find((v) => menge_deuten(zeile, v.einheit, null, lose) !== null) ?? da[0];
			return ziel(menge_deuten(zeile, v.einheit, null, lose), v.einheit, v.ort, false);
		}
		return { ...mit, sicher: false, stand: 'neu', ...menge_vorschlagen(zeile, g?.einheit ?? l.einheit), ort: g?.ort ?? ort_raten(orte, l.kategorie) };
	});
	await anrechnen(b, plan, q);
	return plan;
}

/** Was die Zeile mitbringt, um zu rechnen: Wie viele Stück es sind, sagt die Menge, denn die hat vielleicht jemand berichtigt. */
const stueck = (z: BonZeile, ganz: number, g: Gemerkt) => (g.menge && !g.jeKilo ? runden(ganz / g.menge) : z.anzahl);

/**
 * Seit wann der Bon ein Lebensmittel einräumt: seit jetzt. Was jemand davor von
 * Hand eingetragen hat, rechnet er an, was danach kommt, nicht. Räumt er es
 * nach dem Zurücknehmen noch einmal ein, gilt der Zeitpunkt von damals: Wer
 * dazwischen auf + getippt hat, sah seine Menge im Bestand und meinte eine
 * mehr. Außer jemand hat danach von Hand eingetragen, was damit fehlte.
 *
 * Für jedes Lebensmittel einzeln, denn ein Bon kommt oft in zwei Schritten: Die
 * App räumt das Bestätigte ein, und bis jemand den Rest ansieht, steht der
 * vielleicht schon von Hand da.
 */
async function seit(q: Abfrage, beleg: string): Promise<(lebensmittelId: string) => Date> {
	const jetzt = new Date();
	// Zurückgenommen hat die Buchung keinen Schlüssel mehr. Nur auf 0 geschrumpft behält sie ihn, und die Zeile ist noch drin.
	const damals = await q
		.select({ id: vorratBuchung.lebensmittelId, am: vorratBuchung.zeitpunkt, weg: vorratBuchung.zurueckgenommenAm })
		.from(vorratBuchung)
		.where(and(eq(vorratBuchung.beleg, beleg), eq(vorratBuchung.quelle, 'bon'), isNull(vorratBuchung.schluessel), isNotNull(vorratBuchung.zurueckgenommenAm)))
		.orderBy(asc(vorratBuchung.zurueckgenommenAm), asc(vorratBuchung.zeitpunkt));
	if (damals.length === 0) return () => jetzt;
	const zuletzt = new Map(damals.map((b) => [b.id, b]));
	const von_hand = await q
		.select({ id: vorratBuchung.lebensmittelId, am: vorratBuchung.zeitpunkt })
		.from(vorratBuchung)
		.where(and(inArray(vorratBuchung.lebensmittelId, [...zuletzt.keys()]), inArray(vorratBuchung.quelle, VORHER), isNull(vorratBuchung.zurueckgenommenAm), gt(vorratBuchung.menge, 0), gte(vorratBuchung.zeitpunkt, damals[0].weg!)));
	return (id) => {
		const b = zuletzt.get(id);
		return b && !von_hand.some((h) => h.id === id && h.am >= b.weg!) ? b.am : jetzt;
	};
}

/** Zieht ab, was rund um den Einkauf schon eingeräumt wurde und noch kein Bon angerechnet hat. Dieselbe Rechnung wie beim Einräumen (bon_zeilen.ts › ins_lot). */
async function anrechnen(b: Bon, plan: Geplant[], q: Abfrage): Promise<void> {
	const offen = plan.filter((p) => p.stand === 'bereit');
	const kasse = kasse_von(b);
	const u = await umfeld(q, [...new Set(offen.map((p) => p.lebensmittel!.id))], [kasse.kasseAm]);
	if (u.fremde.length === 0) return;
	const seit_wann = await seit(q, b.beleg);
	const neue = new Map(offen.map((p) => [p, { ...kasse, am: seit_wann(p.lebensmittel!.id), lebensmittelId: p.lebensmittel!.id, menge: p.ganz, einheit: p.einheit!, anzahl: stueck(p.zeile, p.ganz, menge_merken(p.zeile, p.ganz, p.einheit!, p.bisher)) }]));
	const { deckungen, frei, rest } = verteilen<Deckbar>([...u.zeilen, ...neue.values()], u.fremde, u.deckungen);
	for (const [p, z] of neue) {
		p.menge = rest.get(z)!;
		p.schon = p.menge === 0 ? p.ganz : runden(deckungen.filter((d) => d.zeile === z).reduce((s, d) => s + d.zaehlt, 0));
		if (p.menge === 0) Object.assign(p, { stand: 'eingeraeumt', menge: p.ganz });
		// 500 g über die Liste und „1 Packung“ auf dem Bon, oder von Hand eingetragen, und der Bon nennt keine Uhrzeit: Das soll jemand ansehen.
		else if (u.fremde.some((f) => frei.get(f.id)! > 0 && fraglich(f, z))) p.sicher = false;
	}
}

const zeigen = ({ zeile: _z, ganz: _g, bisher: _b, listeId: _l, drin: _dr, ...a }: Geplant): Abgleich => a;

/** Was geschähe, wenn man diesen Bon jetzt einräumt. Ändert nichts. */
export const bon_abgleichen = async (b: Bon): Promise<Abgleich[]> => (await planen(b, db)).map(zeigen);

/** Hat dieser Bon schon etwas eingeräumt? Ging dem Absender eine Antwort verloren, erfährt er es hier. */
export const bon_eingeraeumt = async (beleg: string): Promise<boolean> => (await db.$count(bonZeile, eq(bonZeile.beleg, beleg))) > 0;

/** Wer es war, nach dem Benutzernamen der anderen App. Unbekannt oder nicht mehr im Haushalt: niemand. */
export async function person_nach_namen(name: string | null | undefined): Promise<string | null> {
	if (!name?.trim()) return null;
	const [p] = await db
		.select({ id: benutzer.id })
		.from(benutzer)
		.where(and(sql`lower(${benutzer.benutzername}) = ${name.trim().toLowerCase()}`, isNull(benutzer.entferntAm)))
		.limit(1);
	return p?.id ?? null;
}

export type Einraeumen = {
	/** Nur, was ein Mensch schon einmal bestätigt hat. Für Absender, die von selbst buchen. */
	nur_sichere?: boolean;
	/** Auch offene Posten von der Einkaufsliste nehmen, nicht nur abgehakte. Vorgabe ja. */
	liste?: boolean;
	benutzerId?: string | null;
};

/**
 * Käufe und Posten zu einem Lebensmittel auf dem Bon. Alles Abgehakte aus
 * diesem Einkauf ist damit eingeräumt, auch zwei Posten Milch. Hat niemand
 * etwas abgehakt, weiß Styr es erst durch den Bon und legt den Kauf an, damit
 * „Bald wieder dran“ auch lernt, was niemand auf die Liste schreibt. Der Kauf
 * merkt sich den Posten für Rückgängig (`kauf_loslassen()`).
 *
 * Was erst nach der Kasse auf die Liste kam, bleibt stehen, auch abgehakt: Das
 * war ein anderer Einkauf.
 *
 * `p` fehlt bei dem, was der Vorrat nicht führt: Dann zählt nur, was auf der
 * Liste steht, und eingeräumt ist der Kauf damit nicht. `etwas`: Es war etwas
 * zu vermerken.
 */
async function kaeufe_vermerken(tx: Abfrage, b: Bon, lebensmittelId: string, p: Geplant | null, o: Einraeumen): Promise<{ etwas: boolean; liste: boolean }> {
	const kasse = kasse_von(b);
	const wann = zeiten(kasse);
	const jetzt = new Date();
	const dieses = eq(kauf.lebensmittelId, lebensmittelId);
	const drin = p ? { eingeraeumtAm: jetzt, eingeraeumtDurch: 'bon' } : {};
	const von_hier = and(dieses, eq(kauf.beleg, b.beleg));
	// Das hat eine andere Zeile dieses Bons schon mitgenommen, oder dieselbe, als der Vorrat es noch nicht führte.
	if (await tx.$count(kauf, von_hier)) {
		if (p) await tx.update(kauf).set(drin).where(and(von_hier, isNull(kauf.eingeraeumtAm)));
		return { etwas: p !== null, liste: false };
	}
	const einkauf = await tx
		.select()
		.from(kauf)
		.where(and(dieses, gte(kauf.gekauftAm, wann.haken_ab), lte(kauf.gekauftAm, wann.haken_bis), or(isNull(kauf.notiertAm), lte(kauf.notiertAm, wann.notiert_bis))));
	let etwas = false;
	let liste = false;
	// Hat ihn schon ein anderer Bon, etwa Brot, das der Vorrat nicht führt, bleibt er dessen.
	for (const k of einkauf.filter((k) => !k.eingeraeumtAm && !k.beleg)) {
		const [weg] = k.postenId
			? await tx.delete(einkaufsposten).where(and(eq(einkaufsposten.id, k.postenId), eq(einkaufsposten.erledigt, true))).returning()
			: [];
		await tx.update(kauf).set({ ...drin, beleg: b.beleg, postenZurueck: weg ?? null }).where(eq(kauf.id, k.id));
		etwas = true;
		liste ||= weg !== undefined;
	}
	const offen =
		o.liste === false
			? []
			: await tx
					.delete(einkaufsposten)
					.where(and(eq(einkaufsposten.lebensmittelId, lebensmittelId), eq(einkaufsposten.erledigt, false), lte(einkaufsposten.hinzugefuegtAm, wann.notiert_bis)))
					.returning();
	for (const x of offen.length || !p || einkauf.length ? offen : [null]) {
		await tx.insert(kauf).values({
			lebensmittelId,
			postenId: x?.id ?? null,
			menge: p?.ganz ?? x?.menge ?? null,
			einheit: p?.einheit ?? x?.einheit ?? null,
			gekauftAm: gekauft_am(kasse, jetzt),
			gekauftVon: o.benutzerId ?? null,
			notiertAm: x?.hinzugefuegtAm ?? null,
			...drin,
			beleg: b.beleg,
			belegAngelegt: true,
			postenZurueck: x
		});
		etwas = true;
		liste ||= x !== null;
	}
	return { etwas, liste };
}

/** Alle Lebensmittel, die das Einräumen anfassen könnte. */
const waren_von = (plan: Geplant[]) => plan.flatMap((p) => [p.lebensmittel?.id, p.listeId]).filter((id) => typeof id === 'string');

/** `zeilen`: was dieser Aufruf eingeräumt hat, dafür gibt es „Rückgängig“. `gebucht`: wie viele davon der Bon selbst bucht. */
async function einraeumen(tx: Abfrage, b: Bon, o: Einraeumen, nur?: number): Promise<{ gebucht: number; zeilen: number[]; liste: boolean }> {
	const kasse = kasse_von(b);
	const seit_wann = await seit(tx, b.beleg);
	const zeilen: number[] = [];
	const neu = new Set<string>();
	let liste = false;
	const plan = await planen(b, tx);
	// Trägt jemand dieselbe Ware im selben Moment von Hand ein, stünde sie sonst zweimal da. Hier und nicht erst beim Buchen: Dann wären schon Vorratszeilen fest.
	await lebensmittel_sperren(tx, waren_von(plan));
	for (const p of plan) {
		if (p.drin || (nur !== undefined && p.nr !== nur) || (o.nur_sichere && !p.sicher)) continue;
		const hinein = p.stand === 'bereit' || p.stand === 'eingeraeumt';
		// Brot führt der Vorrat nicht, von der Liste geht es trotzdem. Dass es Brot ist, sagt nur der Name, also nicht von selbst.
		if (!hinein && (p.stand === 'menge_fehlt' || o.nur_sichere || !p.listeId)) continue;
		const lebensmittelId = hinein ? p.lebensmittel!.id : p.listeId!;
		const k = await kaeufe_vermerken(tx, b, lebensmittelId, hinein ? p : null, o);
		liste ||= k.liste;
		if (!hinein && !k.etwas) continue;

		const g = menge_merken(p.zeile, p.ganz, p.einheit ?? '', p.bisher);
		// Eingeräumt heißt bestätigt: Beim nächsten Bon ist es sicher.
		const werte = { lebensmittelId, einheit: p.einheit, ...g, ort: p.ort };
		if (hinein && bon_kennung(p.zeile.text)) await merken(tx, b, p.zeile, p.sicher ? {} : werte, werte);
		const zeile = { lebensmittelId, menge: hinein ? p.ganz : 0, einheit: hinein ? p.einheit! : '', anzahl: hinein ? stueck(p.zeile, p.ganz, g) : p.zeile.anzahl, ort: p.ort, ...kasse, am: seit_wann(lebensmittelId) };
		await tx
			.insert(bonZeile)
			.values({ beleg: b.beleg, nr: p.nr, ...zeile })
			.onConflictDoUpdate({ target: [bonZeile.beleg, bonZeile.nr], set: zeile });
		if (hinein) neu.add(lebensmittelId);
		zeilen.push(p.nr);
	}
	for (const id of neu) await ins_lot(tx, id, [kasse.kasseAm], { benutzerId: o.benutzerId, anlegen: true });
	const selbst = and(inArray(vorratBuchung.schluessel, zeilen.map((nr) => bon_schluessel(b.beleg, nr))), isNull(vorratBuchung.zurueckgenommenAm));
	return { gebucht: zeilen.length ? await tx.$count(vorratBuchung, selbst) : 0, zeilen, liste };
}

type Name = Pick<typeof bonName.$inferSelect, 'lebensmittelId' | 'menge' | 'einheit' | 'jeKilo' | 'ort' | 'anlegen' | 'lebensmittelNeu'>;
type Diesmal = { menge: number; einheit: string };
/** Was galt, ehe es zuletzt jemand sagte. `name: null`: noch nichts. `fertig`: Es ist schon zurückgenommen, ein zweites Mal ändert nichts. */
type Vorher = { name: Name | null; diesmal: Diesmal | null } | { fertig: true };

const nur_name = (n: Name): Name => ({ lebensmittelId: n.lebensmittelId, menge: n.menge, einheit: n.einheit, jeKilo: n.jeKilo, ort: n.ort, anlegen: n.anlegen, lebensmittelNeu: n.lebensmittelNeu });
const dieser_name = (b: Bon, z: BonZeile) => and(eq(bonName.laden, laden_kennung(b.laden)), eq(bonName.kennung, bon_kennung(z.text)));
/** Legt den Namen an (`neu`) oder ändert ihn (`aendern`). */
async function merken(tx: Abfrage, b: Bon, z: BonZeile, aendern: Partial<Name> & { vorher?: Vorher | null }, neu: Partial<Name> & { vorher?: Vorher | null } = aendern): Promise<void> {
	const jetzt = new Date();
	await tx
		.insert(bonName)
		.values({ laden: laden_kennung(b.laden), kennung: bon_kennung(z.text), text: z.text, ...neu, zuletztAm: jetzt })
		.onConflictDoUpdate({ target: [bonName.laden, bonName.kennung], set: { ...aendern, text: z.text, zuletztAm: jetzt } });
}

/** Wie viel es auf diesem Bon ist, wenn es jemand gesagt hat. */
async function diesmal_lesen(q: Abfrage, b: Bon, z: BonZeile): Promise<Diesmal | null> {
	const [m] = await q.select().from(bonMenge).where(and(eq(bonMenge.beleg, b.beleg), eq(bonMenge.nr, z.nr), eq(bonMenge.kennung, bon_kennung(z.text))));
	return m ? { menge: m.menge, einheit: m.einheit } : null;
}
async function diesmal_setzen(tx: Abfrage, b: Bon, z: BonZeile, d: Diesmal | null): Promise<void> {
	if (!d) return void (await tx.delete(bonMenge).where(and(eq(bonMenge.beleg, b.beleg), eq(bonMenge.nr, z.nr))));
	const werte = { kennung: bon_kennung(z.text), ...d };
	await tx.insert(bonMenge).values({ beleg: b.beleg, nr: z.nr, ...werte }).onConflictDoUpdate({ target: [bonMenge.beleg, bonMenge.nr], set: werte });
}

/** Räumt ein, was `bereit` ist. Noch einmal aufgerufen, bucht es nur, was dazugekommen ist. */
export async function bon_einraeumen(b: Bon, o: Einraeumen = {}): Promise<{ gebucht: number; zeilen: number[]; posten: Abgleich[] }> {
	const { liste, ...r } = await db.transaction(async (tx) => {
		await bon_sperren(tx);
		const r = await einraeumen(tx, b, o);
		return { ...r, posten: (await planen(b, tx)).map(zeigen) };
	});
	if (r.gebucht > 0 || liste) vorrat_geaendert(liste);
	return r;
}

export type Wahl = {
	/** Name des Lebensmittels, neu oder bekannt. `null`: kommt nie in den Vorrat. */
	lebensmittel: string | null;
	/** Was diese Zeile zusammen ausmacht: „1000 g“, „2 Packungen“. */
	menge?: string | null;
	ort?: string | null;
};

const zeile_nr = (b: Bon, nr: number): BonZeile => {
	const z = b.zeilen.find((x) => x.nr === nr);
	if (!z || !bon_kennung(z.text)) throw new Fachfehler('Diese Zeile gibt es auf dem Bon nicht.', 404);
	return z;
};

/**
 * Was eine Zeile bei uns ist, von einem Menschen gesagt. Gilt für diesen Bon
 * und jeden weiteren aus demselben Laden. War die Zeile schon eingeräumt,
 * nimmt Styr das zurück und bucht richtig.
 */
export async function bon_merken(b: Bon, nr: number, w: Wahl, o: Omit<Einraeumen, 'nur_sichere'> = {}): Promise<Abgleich[]> {
	const z = zeile_nr(b, nr);
	let l: { id: string; neu?: boolean } | null = null;
	const gesagt = menge_zerlegen(w.menge ?? '');
	const einheit = einheit_grundform(gesagt.einheit?.trim() ?? '');
	if (w.lebensmittel !== null) {
		const name = name_aufraeumen(w.lebensmittel.trim());
		if (!name) throw new Fachfehler('Bitte ein Lebensmittel angeben.');
		if (name.length > 120) throw new Fachfehler('Der Name ist zu lang.');
		if (!gesagt.menge || !(gesagt.menge > 0) || gesagt.menge > 100_000 || !einheit || einheit.length > 30) throw new Fachfehler('Bitte Menge und Einheit angeben, etwa „500 g“ oder „2 Packungen“.');
		// Vor der Transaktion: Das legt selbst an und nimmt dafür eine eigene Verbindung.
		l = await lebensmittel_finden(name, einheit);
	}
	const ort = (await ort_gueltig(w.ort)) ? w.ort! : null;
	const { posten, alt, drin, liste } = await db.transaction(async (tx) => {
		await bon_sperren(tx);
		const [alt] = await tx.select().from(bonName).where(dieser_name(b, z));
		const [f] = await tx.select().from(bonZeile).where(and(eq(bonZeile.beleg, b.beleg), eq(bonZeile.nr, nr)));
		const drin = f !== undefined && f.menge > 0;
		// Vor dem Zurücknehmen, denn das hält schon Vorratszeilen fest. Wer von Hand einträgt, nimmt erst die Ware und dann die Zeile.
		const da = await lebensmittel_sperren(tx, [...(f ? [f.lebensmittelId] : []), ...(l ? [l.id] : []), ...waren_von(await planen(b, tx))]);
		if (l && !da.has(l.id)) throw new Fachfehler('Das ging gerade nicht. Bitte noch einmal versuchen.', 409);
		// Dasselbe Lebensmittel, nur eine andere Menge: Dann ändert sich die Zeile, und was schon gegessen ist, bleibt gegessen.
		const nur_menge = drin && l !== null && f.lebensmittelId === l.id && in_einheit(1, einheit, f.einheit) !== null;
		const zurueck = nur_menge ? { liste: false } : await zeilen_zuruecknehmen(tx, b.beleg, [nr]);

		let name: Name = { lebensmittelId: null, menge: null, einheit: null, jeKilo: false, ort: null, anlegen: false, lebensmittelNeu: false };
		let diesmal = await diesmal_lesen(tx, b, z);
		const vorher: Vorher = { name: alt ? nur_name(alt) : null, diesmal };
		if (l) {
			// Erst hier: Das Zurücknehmen eben hat vielleicht die Vorratszeile gelöscht, die der Bon angelegt hatte.
			const da = await tx.select({ einheit: vorrat.einheit }).from(vorrat).where(eq(vorrat.lebensmittelId, l.id));
			// „1 kg“ Mehl, und der Vorrat führt es in g: dieselbe Zeile, sonst stünde es zweimal da.
			const in_ihr = nur_menge ? f.einheit : ((da.find((v) => gleiche_einheit(v.einheit, einheit)) ?? da.find((v) => in_einheit(1, einheit, v.einheit) !== null))?.einheit ?? einheit);
			diesmal = { menge: in_einheit(gesagt.menge!, einheit, in_ihr)!, einheit: in_ihr };
			const bisher = alt && !alt.jeKilo && alt.lebensmittelId === l.id && alt.einheit && gleiche_einheit(alt.einheit, in_ihr) ? alt.menge : null;
			name = { lebensmittelId: l.id, einheit: in_ihr, ...menge_merken(z, diesmal.menge, in_ihr, bisher), ort, anlegen: true, lebensmittelNeu: l.neu === true || (alt?.lebensmittelId === l.id && alt.lebensmittelNeu) };
		}
		// Zweimal dasselbe gesagt ist einmal gesagt: „Vergessen“ stellt dann immer noch her, was davor war.
		const nichts_neues = alt !== undefined && JSON.stringify([vorher.name, vorher.diesmal]) === JSON.stringify([nur_name(name), diesmal]);
		await merken(tx, b, z, { ...name, vorher: nichts_neues ? (alt.vorher as Vorher | null) : vorher });
		await diesmal_setzen(tx, b, z, diesmal);

		let r = { liste: false };
		if (nur_menge) {
			// Sind es mehr, als der Bon buchte, zählt mit, was inzwischen von Hand dazukam: Es war dieselbe Berichtigung, nur in Styr.
			const mehr = diesmal!.menge > f.menge ? { am: new Date() } : {};
			await tx.update(bonZeile).set({ menge: diesmal!.menge, anzahl: stueck(z, diesmal!.menge, name), ...mehr }).where(and(eq(bonZeile.beleg, b.beleg), eq(bonZeile.nr, nr)));
			await ins_lot(tx, l!.id, [f.kasseAm], { benutzerId: o.benutzerId, anlegen: true });
			// Auch hier ging davor schon alles von der Liste: Was jetzt nie in den Vorrat soll, bleibt trotzdem gekauft.
		} else if (f) r = await einraeumen(tx, b, o, nr);
		return { posten: (await planen(b, tx)).map(zeigen), alt, drin, liste: r.liste !== zurueck.liste };
	});
	// Falsch angelegt und jetzt ohne Bezug: Es soll nicht in den Vorschlägen bleiben. Was es vorher schon gab, bleibt.
	if (alt?.lebensmittelNeu && alt.lebensmittelId !== l?.id) await waise_entfernen(alt.lebensmittelId);
	if (drin || liste) vorrat_geaendert(liste);
	return posten;
}

/** Das Rückgängig zu `bon_merken()`: Es gilt wieder, was davor gemerkt war, auch wenn das nichts war. Was schon eingeräumt ist, bleibt. */
export async function bon_vergessen(b: Bon, nr: number): Promise<Abgleich[]> {
	const z = zeile_nr(b, nr);
	const weg = await db.transaction(async (tx) => {
		await bon_sperren(tx);
		const [n] = await tx.select().from(bonName).where(dieser_name(b, z));
		const vorher = (n?.vorher ?? { name: null, diesmal: null }) as Vorher;
		if (!n || 'fertig' in vorher) return null;
		const davor = vorher.name;
		const gibt_es = davor && (!davor.lebensmittelId || (await tx.$count(lebensmittel, eq(lebensmittel.id, davor.lebensmittelId))) > 0);
		if (gibt_es) await tx.update(bonName).set({ ...davor, ort: (await ort_gueltig(davor.ort, tx)) ? davor.ort : null, vorher: { fertig: true } satisfies Vorher }).where(eq(bonName.id, n.id));
		else await tx.delete(bonName).where(eq(bonName.id, n.id));
		await diesmal_setzen(tx, b, z, vorher.diesmal);
		return n.lebensmittelNeu && n.lebensmittelId !== davor?.lebensmittelId ? n.lebensmittelId : null;
	});
	await waise_entfernen(weg);
	return bon_abgleichen(b);
}

/** „Rückgängig“: Vorrat, Liste und Käufe wie davor, für den ganzen Bon oder nur für `nrs`. Die gemerkten Namen bleiben. */
export async function bon_zuruecknehmen(beleg: string, nrs?: number[]): Promise<{ zurueckgenommen: number }> {
	const { gebucht, liste } = await db.transaction(async (tx) => {
		await bon_sperren(tx);
		return zeilen_zuruecknehmen(tx, beleg, nrs);
	});
	if (gebucht > 0 || liste) vorrat_geaendert(liste);
	return { zurueckgenommen: gebucht };
}

/** Was der Absender wissen muss, um gute Vorschläge zu machen und eine Auswahl zu zeigen. */
export async function bon_wissen() {
	const l = await db.select({ name: lebensmittel.name, einheit: lebensmittel.standardEinheit }).from(lebensmittel).orderBy(asc(lebensmittel.name));
	return { lebensmittel: l, orte: (await lagerorte_lesen()).map(({ schluessel, name }) => ({ schluessel, name })) };
}
