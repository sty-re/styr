/**
 * Was der Haushalt über seine Lebensmittel weiß, für „Was ist das?“ und
 * „Und jetzt?“ beim Aufnehmen: Mengen und Verben aus den Rezepten, der
 * Vorrat, was zuletzt gekauft oder angebrochen wurde. Geraten wird damit
 * in lib/namensvorschlag.ts.
 *
 * „Angebrochen“ heißt: davon wurde etwas aus dem Vorrat genommen. Einen
 * eigenen Vermerk dafür gibt es in Styr nicht.
 */
import { and, eq, gt, isNull, lt, max, sum } from 'drizzle-orm';
import { falten } from '#lib/eingabe';
import { gramm, ohne_namen } from '#lib/aufnahme';
import type { Kandidat } from '#lib/namensvorschlag';
import { alle_zutaten } from '#lib/rezept_dokument';
import { kurz_verb, verb_finden } from '#lib/verben';
import { db } from './db';
import { kauf, lebensmittel, vorrat, vorratBuchung } from './db/schema';
import { dokumente_lesen } from './rezept_dokument';

const TAG_MS = 86_400_000;
const FRISCH_TAGE = 30;
/** So lange gilt, was einmal gelesen ist: Beim Einfüllen fragt die Waage mehrmals in der Sekunde. */
const MERKEN_MS = 60_000;

export type Wissen = {
	kandidaten: Kandidat[];
	/** Name (gefaltet) → Verb → wie oft. */
	verben: Map<string, Map<string, number>>;
};

let gemerkt: { wann: number; wissen: Promise<Wissen> } | null = null;

async function lesen(jetzt: number): Promise<Wissen> {
	const seit = new Date(jetzt - FRISCH_TAGE * TAG_MS);
	const namen = await db.select({ id: lebensmittel.id, name: lebensmittel.name }).from(lebensmittel);
	const je_id = new Map(
		namen.map((l): [string, Kandidat] => [l.id, { name: l.name, mengen_g: [], rezepte: [], vorrat_g: null, tage_her: null }])
	);
	for (const v of await db
		.select({ id: vorrat.lebensmittelId, einheit: vorrat.einheit, menge: sum(vorrat.menge).mapWith(Number) })
		.from(vorrat)
		.groupBy(vorrat.lebensmittelId, vorrat.einheit)) {
		const k = je_id.get(v.id);
		const g = gramm(v.menge, v.einheit);
		if (k && g !== null && g > 0) k.vorrat_g = (k.vorrat_g ?? 0) + g;
	}
	const gekauft = await db.select({ id: kauf.lebensmittelId, wann: max(kauf.gekauftAm) }).from(kauf).where(gt(kauf.gekauftAm, seit)).groupBy(kauf.lebensmittelId);
	const genommen = await db
		.select({ id: vorratBuchung.lebensmittelId, wann: max(vorratBuchung.zeitpunkt) })
		.from(vorratBuchung)
		.where(and(lt(vorratBuchung.menge, 0), isNull(vorratBuchung.zurueckgenommenAm), gt(vorratBuchung.zeitpunkt, seit)))
		.groupBy(vorratBuchung.lebensmittelId);
	for (const x of [...gekauft, ...genommen]) {
		const k = je_id.get(x.id);
		if (!k || !x.wann) continue;
		const tage = Math.max(0, (jetzt - x.wann.getTime()) / TAG_MS);
		k.tage_her = Math.min(k.tage_her ?? Infinity, tage);
	}

	const verben: Wissen['verben'] = new Map();
	for (const r of await dokumente_lesen(null)) {
		if (r.entwurf) continue;
		for (const z of alle_zutaten(r.dokument)) {
			const k = z.lebensmittelId ? je_id.get(z.lebensmittelId) : undefined;
			if (!k) continue;
			if (!k.rezepte.includes(r.id)) k.rezepte.push(r.id);
			const g = gramm(z.menge, z.einheit);
			if (g !== null && g > 0) k.mengen_g.push(g);
		}
		for (const s of r.dokument.schritte) {
			const v = verb_finden(kurz_verb(s.text));
			if (!v) continue;
			for (const z of s.zutaten) {
				const n = falten(z.name);
				const zahl = verben.get(n) ?? new Map<string, number>();
				zahl.set(v.name, (zahl.get(v.name) ?? 0) + 1);
				verben.set(n, zahl);
			}
		}
	}
	return { kandidaten: [...je_id.values()].filter((k) => !ohne_namen(k.name)), verben };
}

export function wissen(jetzt = Date.now()): Promise<Wissen> {
	if (!gemerkt || jetzt - gemerkt.wann > MERKEN_MS) {
		const neu = { wann: jetzt, wissen: lesen(jetzt) };
		gemerkt = neu;
		// Ein gescheiterter Versuch soll nicht eine Minute lang gelten.
		neu.wissen.catch(() => {
			if (gemerkt === neu) gemerkt = null;
		});
	}
	return gemerkt.wissen;
}

/** Ein neuer Name, umbenannte oder zusammengeführte Lebensmittel: beim nächsten Mal neu lesen. */
export const wissen_vergessen = () => {
	gemerkt = null;
};
