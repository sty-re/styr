/**
 * Nach dem Kochen abbuchen, was verbraucht ist (2026-12-14).
 *
 * Styr bucht beim Kochen nichts **von selbst** ab (docs/architektur.md):
 * „Fertig“ nach dem letzten Schritt merkt nur, dass gekocht wurde. Was
 * davon verbraucht ist, bestätigt jemand im Blatt „Verbraucht“, gleich
 * vom Schlussbild aus oder später über die Kachel unter Heute.
 *
 * Gebucht wird über `buchen()`, jede Zeile mit `gekocht_id`. Daran hängt
 * das gemeinsame Rückgängig. Je Kochen geht es genau einmal: Die Zeile in
 * `gekocht` ist dabei gesperrt, und wer zu spät kommt, erfährt, wer es
 * schon gemacht hat.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNull } from 'drizzle-orm';
import { bon_sperren } from './bon_zeilen';
import { db } from './db';
import {
	benutzer,
	benutzerBild,
	gekocht,
	rezept,
	vorrat,
	vorratBuchung,
	type Benutzer
} from './db/schema';
import { bild_adresse } from './benutzerbild';
import { laufende_sitzung, nachricht, ordnung_lesen, portionen_lesen, type Antwort } from './kochen';
import { fuers_log } from './log';
import { einheit_grundform, gleiche_einheit } from '#lib/menge';
import { lagerorte_lesen } from './lagerorte';
import { ort_name } from '#lib/orte';
import { verteilen, type Verbrauch } from '#lib/verbrauch';
import { buchen, vorrat_geaendert, zuruecknehmen, type Abfrage } from './vorrat';
import { melden } from './live';
import { rezept_entfalten } from './rezept_entfalten';

const STUNDE = 3_600_000;
/** So lange fragt Heute nach. Danach weiß es ohnehin niemand mehr genau. */
const FRAGEN_MS = 48 * STUNDE;
/** Innerhalb dieser Zeit gehört ein „Fertig“ oder ein Tipp auf dem Schlussbild zu dem Kochen, das schon erledigt ist. */
const DASSELBE_MS = 3 * STUNDE;

/** Ohne Datum kommt zuletzt dran. */
const SPAET = Number.MAX_SAFE_INTEGER;

const offen = (jetzt: number) => and(isNull(gekocht.erledigtAm), gt(gekocht.gekochtAm, new Date(jetzt - FRAGEN_MS)));

async function offenes(rezeptId: string, jetzt: number, q: Abfrage) {
	const [g] = await q
		.select({ id: gekocht.id, portionen: gekocht.portionen })
		.from(gekocht)
		.where(and(eq(gekocht.rezeptId, rezeptId), offen(jetzt)))
		.orderBy(desc(gekocht.gekochtAm))
		.limit(1);
	return g ?? null;
}

/** Sperrt das Rezept, damit zwei Geräte zugleich nicht zwei Zeilen anlegen. */
const sperren = (rezeptId: string, q: Abfrage) =>
	q.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, rezeptId)).for('update');

/**
 * „Fertig“ nach dem letzten Schritt. Ist noch eine Frage zum selben Rezept
 * offen, gilt sie weiter. Ist eben erst abgebucht, kommt keine neue: Wer
 * danach noch einmal in den Kochmodus sieht und „Fertig“ tippt, hat nicht noch
 * einmal gekocht, und der Vorrat ginge zweimal weg. Nach „Nichts abbuchen“
 * fragt Styr wieder: Vielleicht hat vorher nur jemand durchgeblättert.
 */
export async function gekocht_merken(
	rezeptId: string,
	benutzerId: string | null,
	jetzt = Date.now(),
	portionen: number | null = null
): Promise<void> {
	await db.transaction(async (tx) => {
		if ((await sperren(rezeptId, tx)).length === 0) return;
		const g = await offenes(rezeptId, jetzt, tx);
		if (g) await tx.update(gekocht).set({ gekochtAm: new Date(jetzt), portionen }).where(eq(gekocht.id, g.id));
		else if (!(await abgebucht_seit(rezeptId, new Date(jetzt - DASSELBE_MS), tx))) await tx.insert(gekocht).values({ rezeptId, gekochtVon: benutzerId, portionen, gekochtAm: new Date(jetzt) });
	});
	melden('kochen');
}

/**
 * Eine Nachricht eines Geräts im Kochmodus (`nachricht()` in kochen.ts),
 * mit allem, was die Plakette der Person braucht. Fertig gekocht: Heute
 * fragt danach, was verbraucht ist. War jemand schneller, steht es schon
 * da. Scheitert es, endet das Kochen trotzdem.
 */
export async function kochnachricht(rezeptId: string, b: Benutzer, n: Record<string, unknown>): Promise<Antwort | null> {
	const [bild] = await db
		.select({ geholtAm: benutzerBild.geholtAm })
		.from(benutzerBild)
		.where(eq(benutzerBild.benutzerId, b.id));
	const wer = { id: b.id, name: b.anzeigename, farbe: b.farbe, bildUrl: bild_adresse(b.id, bild?.geholtAm) };
	const ordnung = await ordnung_lesen(rezeptId);
	// Kennt der Server die Sitzung nicht mehr, weiß das Gerät noch, für wie viele es war.
	const portionen = laufende_sitzung(rezeptId)?.portionen ?? portionen_lesen(n.portionen);
	const antwort = nachricht(rezeptId, wer, n, Date.now(), ordnung);
	if (n.art === 'beenden' && antwort && antwort.beendet === undefined) {
		await gekocht_merken(rezeptId, b.id, Date.now(), portionen).catch((e) => console.error('[verbrauch]', fuers_log(e)));
	}
	return antwort;
}

/** Die Vorratszeilen zu den Zutaten: Vorauswahl (Küche) zuerst, dann die übrigen Orte, dort das zuerst Ablaufende. */
async function lager_von(ids: string[], q: Abfrage) {
	if (ids.length === 0) return [];
	const zeilen = await q
		.select({
			id: vorrat.id,
			lebensmittelId: vorrat.lebensmittelId,
			einheit: vorrat.einheit,
			menge: vorrat.menge,
			ort: vorrat.ort,
			haltbarBis: vorrat.haltbarBis
		})
		.from(vorrat)
		.where(and(inArray(vorrat.lebensmittelId, ids), gt(vorrat.menge, 0)))
		.orderBy(asc(vorrat.id));
	// Beim Kochen zuerst der Ort der Vorauswahl (meist die Küche), dann
	// die übrigen in ihrer Reihenfolge.
	const orte = await lagerorte_lesen(q);
	const rang = (ort: string | null) => {
		const i = orte.findIndex((o) => o.schluessel === ort);
		if (i !== -1 && orte[i].vorauswahl) return -1;
		return i === -1 ? orte.length : i;
	};
	return zeilen
		.sort((a, b) => rang(a.ort) - rang(b.ort) || (a.haltbarBis?.getTime() ?? SPAET) - (b.haltbarBis?.getTime() ?? SPAET))
		.map((z) => ({ ...z, wo: ort_name(orte, z.ort) }));
}

/** Was sich für ein Rezept abbuchen lässt, in der Reihenfolge der Zutaten, für so viele, wie gekocht wurde. */
async function vorschlag(rezeptId: string, portionen: number | null, q: Abfrage = db) {
	const zutaten = ((await rezept_entfalten(rezeptId, portionen, q))?.zutaten ?? []).flatMap((z) =>
		z.lebensmittelId ? [{ lebensmittelId: z.lebensmittelId, name: z.bezeichnung, menge: z.menge, einheit: z.einheit }] : []
	);
	const lager = await lager_von([...new Set(zutaten.map((z) => z.lebensmittelId))], q);

	type Posten = { lebensmittelId: string; name: string; einheit: string; rezept: number; lager: typeof lager };
	const posten: Posten[] = [];
	const unklar: Verbrauch['unklar'] = [];
	for (const z of zutaten) {
		const da = lager.filter((l) => l.lebensmittelId === z.lebensmittelId);
		if (da.length === 0) continue;
		const passend = da.filter((l) => gleiche_einheit(l.einheit, z.einheit));
		if (z.menge === null || z.menge <= 0 || passend.length === 0) {
			if (!unklar.some((u) => u.lebensmittelId === z.lebensmittelId))
				unklar.push({ lebensmittelId: z.lebensmittelId, name: z.name });
			continue;
		}
		// Zweimal dieselbe Zutat („Butter für die Form“) ist eine Zeile.
		const schon = posten.find((p) => p.lebensmittelId === z.lebensmittelId && gleiche_einheit(p.einheit, z.einheit));
		if (schon) schon.rezept = Math.round((schon.rezept + z.menge) * 1000) / 1000;
		else
			posten.push({
				lebensmittelId: z.lebensmittelId,
				name: z.name,
				einheit: einheit_grundform(passend[0].einheit),
				rezept: z.menge,
				lager: passend
			});
	}
	return {
		posten,
		// „100 g Zucker“ und „1 EL Zucker“: Die Zeile oben reicht.
		unklar: unklar.filter((u) => !posten.some((p) => p.lebensmittelId === u.lebensmittelId))
	};
}

/** Wonach Heute fragt: gekocht, noch nicht bestätigt und etwas davon im Vorrat. */
export async function offene_fragen(jetzt = Date.now()) {
	const zeilen = await db
		.select({
			id: gekocht.id,
			rezeptId: gekocht.rezeptId,
			titel: rezept.titel,
			portionen: gekocht.portionen,
			gekochtAm: gekocht.gekochtAm,
			bildId: rezept.bildId
		})
		.from(gekocht)
		.innerJoin(rezept, eq(rezept.id, gekocht.rezeptId))
		.where(offen(jetzt))
		.orderBy(desc(gekocht.gekochtAm));
	const fragen = [];
	for (const { bildId, portionen, ...z } of zeilen) {
		const v = await vorschlag(z.rezeptId, portionen);
		if (v.posten.length + v.unklar.length > 0) fragen.push({ ...z, hatBild: bildId !== null });
	}
	return fragen;
}

export type Geoeffnet =
	| { art: 'offen'; verbrauch: Verbrauch }
	/** Jemand war schneller; `name` fehlt, wenn es die Person nicht mehr gibt. */
	| { art: 'schon'; name: string | null }
	/** Nichts davon steht (noch) im Vorrat, oder es gibt nichts zu fragen. */
	| { art: 'nichts' };

async function erledigt_von(rezeptId: string, seit: Date, q: Abfrage) {
	const [g] = await q
		.select({ name: benutzer.anzeigename })
		.from(gekocht)
		.leftJoin(benutzer, eq(benutzer.id, gekocht.erledigtVon))
		.where(and(eq(gekocht.rezeptId, rezeptId), gte(gekocht.erledigtAm, seit)))
		.orderBy(desc(gekocht.erledigtAm))
		.limit(1);
	return g ?? null;
}

/** Ging seitdem für dieses Rezept wirklich etwas aus dem Vorrat? */
async function abgebucht_seit(rezeptId: string, seit: Date, q: Abfrage): Promise<boolean> {
	const [b] = await q
		.select({ id: vorratBuchung.id })
		.from(gekocht)
		.innerJoin(vorratBuchung, and(eq(vorratBuchung.gekochtId, gekocht.id), isNull(vorratBuchung.zurueckgenommenAm)))
		.where(and(eq(gekocht.rezeptId, rezeptId), gte(gekocht.erledigtAm, seit)))
		.limit(1);
	return b !== undefined;
}

/**
 * Das Blatt öffnen. `neu` kommt vom Schlussbild: Dort kann der Tipp
 * schneller sein als das „Fertig“, oder dieses ging ohne Netz verloren.
 * Dann entsteht die Zeile hier. `kocht_seit_ms`: so lange war der Kochmodus
 * dort offen. Was in dieser Zeit jemand entschieden hat, gilt auch hier.
 */
export async function verbrauch_oeffnen(
	rezeptId: string,
	benutzerId: string | null,
	neu: boolean,
	jetzt = Date.now(),
	portionen: number | null = null,
	kocht_seit_ms: number | null = null
): Promise<Geoeffnet> {
	return db.transaction(async (tx) => {
		const [r] = await tx.select({ titel: rezept.titel, entwurf: rezept.entwurf }).from(rezept).where(eq(rezept.id, rezeptId)).for('update');
		// Einen Entwurf kocht man nicht, also gibt es auch nichts abzubuchen.
		if (!r || r.entwurf) return { art: 'nichts' };
		let g = await offenes(rezeptId, jetzt, tx);
		if (!g) {
			const vor = (ms: number) => new Date(jetzt - ms);
			// Vom Schlussbild aus: „Nichts abbuchen“ von vorhin gilt dem Kochen davor, wie in `gekocht_merken()`.
			const seit = !neu ? vor(FRAGEN_MS) : (await abgebucht_seit(rezeptId, vor(DASSELBE_MS), tx)) ? vor(DASSELBE_MS) : kocht_seit_ms === null ? null : vor(kocht_seit_ms);
			const schon = seit && (await erledigt_von(rezeptId, seit, tx));
			if (schon) return { art: 'schon', name: schon.name };
			if (!neu) return { art: 'nichts' };
			[g] = await tx
				.insert(gekocht)
				.values({ rezeptId, gekochtVon: benutzerId, portionen, gekochtAm: new Date(jetzt) })
				.returning({ id: gekocht.id, portionen: gekocht.portionen });
		}
		const v = await vorschlag(rezeptId, g.portionen, tx);
		if (v.posten.length + v.unklar.length === 0) return { art: 'nichts' };
		return {
			art: 'offen',
			verbrauch: {
				id: g.id,
				titel: r.titel,
				unklar: v.unklar,
				posten: v.posten.map((p) => ({ ...p, lager: p.lager.map(({ ort, menge }) => ({ ort, menge })) }))
			}
		};
	});
}

export type Abgebucht = { art: 'gebucht'; sachen: number } | { art: 'schon'; name: string | null } | { art: 'fehlt' };

/**
 * Bucht ab, was bestätigt ist: `posten` mit Menge, `leer` ganz. Was nicht
 * zum Rezept gehört, wird übergangen. Beides leer heißt „Nichts abbuchen“.
 */
export async function verbrauch_abbuchen(
	rezeptId: string,
	gekochtId: string,
	benutzerId: string | null,
	posten: { lebensmittelId: string; einheit: string; menge: number }[],
	leer: string[]
): Promise<Abgebucht> {
	const ergebnis = await db.transaction(async (tx): Promise<Abgebucht> => {
		// Mehrere Vorratszeilen in einem Zug: Räumt zugleich ein Kassenbon ein, warteten sonst beide aufeinander.
		await bon_sperren(tx);
		const [g] = await tx
			.select()
			.from(gekocht)
			.where(and(eq(gekocht.id, gekochtId), eq(gekocht.rezeptId, rezeptId)))
			.for('update');
		if (!g) return { art: 'fehlt' };
		if (g.erledigtAm) {
			const [b] = g.erledigtVon
				? await tx.select({ name: benutzer.anzeigename }).from(benutzer).where(eq(benutzer.id, g.erledigtVon))
				: [];
			return { art: 'schon', name: b?.name ?? null };
		}

		const v = await vorschlag(rezeptId, g.portionen, tx);
		const sachen = new Set<string>();
		const nehmen = async (vorratId: string, menge: number, lebensmittelId: string) => {
			const b = await buchen({ vorratId, menge: -menge, quelle: 'kochen', benutzerId, gekochtId }, tx);
			if (b.art === 'gebucht') sachen.add(lebensmittelId);
		};
		for (const p of v.posten) {
			const w = posten.find((x) => x.lebensmittelId === p.lebensmittelId && gleiche_einheit(x.einheit, p.einheit));
			if (!w || !(w.menge > 0)) continue;
			for (const t of verteilen(p.lager, w.menge)) await nehmen(t.aus.id, t.menge, p.lebensmittelId);
		}
		const ganz = v.unklar.filter((u) => leer.includes(u.lebensmittelId)).map((u) => u.lebensmittelId);
		for (const l of await lager_von(ganz, tx)) await nehmen(l.id, l.menge, l.lebensmittelId);

		await tx
			.update(gekocht)
			.set({ erledigtAm: new Date(), erledigtVon: benutzerId })
			.where(eq(gekocht.id, gekochtId));
		return { art: 'gebucht', sachen: sachen.size };
	});
	if (ergebnis.art === 'gebucht') {
		if (ergebnis.sachen > 0) vorrat_geaendert();
		melden('kochen');
	}
	return ergebnis;
}

/** Alles auf einmal zurück; danach ist die Frage wieder offen. */
export async function verbrauch_zurueck(rezeptId: string, gekochtId: string): Promise<boolean> {
	const ging = await db.transaction(async (tx) => {
		await bon_sperren(tx);
		const [g] = await tx
			.select({ id: gekocht.id })
			.from(gekocht)
			.where(and(eq(gekocht.id, gekochtId), eq(gekocht.rezeptId, rezeptId)))
			.for('update');
		if (!g) return false;
		const buchungen = await tx
			.select({ id: vorratBuchung.id })
			.from(vorratBuchung)
			.where(and(eq(vorratBuchung.gekochtId, gekochtId), isNull(vorratBuchung.zurueckgenommenAm)));
		for (const b of buchungen) await zuruecknehmen(b.id, tx);
		await tx.update(gekocht).set({ erledigtAm: null, erledigtVon: null }).where(eq(gekocht.id, gekochtId));
		return true;
	});
	if (ging) {
		vorrat_geaendert();
		melden('kochen');
	}
	return ging;
}
