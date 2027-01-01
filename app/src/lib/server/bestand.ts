/**
 * Der Vorrat, wie ihn Seite, `/api/v1/vorrat` und die Befehle benutzen:
 * lesen, eintragen, ändern, löschen, zurücknehmen. Jede Menge geht über
 * `buchen()` in vorrat.ts, jedes Merkmal einer Packung über chargen.ts.
 *
 * Alles hier meldet die Änderung selbst.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from './db';
import { bonName, einkaufsposten, lebensmittel, produkt, vorrat, vorratBuchung, vorratCharge } from './db/schema';
import { bon_sperren } from './bon_zeilen';
import { bewegen, datum_setzen, entnahme_reihenfolge, merkmale_setzen, nachfuehren, OHNE_MERKMALE } from './chargen';
import { hauscode_anlegen } from './codes';
import { Fachfehler } from './fehler';
import { lagerorte_lesen } from './lagerorte';
import { eingabe_deuten, lebensmittel_finden } from './lebensmittel';
import { liste_geaendert, melden } from './live';
import { VERSUCHE, naechster_schluessel } from './schon_da';
import { lebensmittel_sperren, mit_lebensmittel } from './sperre';
import { doppelte_zeilen_zusammenlegen } from './zusammenfuehren';
import { zeilen_anlegen, zeilen_pruefen } from './rueckgaengig';
import { RUECKGAENGIG_MS } from './station';
import { buchen, nachkaufen, vorrat_geaendert, zeile_waehlen, zuruecknehmen, type Abfrage } from './vorrat';
import { einheit_waehlen, name_aufraeumen } from '#lib/eingabe';
import type { DatumArt } from '#lib/haltbarkeit';
import { kategorien } from '#lib/kategorien';
import { einheit_grundform, menge_zeigen } from '#lib/menge';
import { abschnitt_von, braucht_nachschub, ort_name, ort_vorauswahl, zustand_bestimmen } from '#lib/orte';
import { tag_gueltig, tage_bis } from '#lib/termine';
import { ist_uuid } from '#lib/uuid';

const MASSEINHEITEN = new Set(['g', 'kg', 'ml', 'l']);
const ZEILE_FEHLT = 'Diese Vorratszeile gibt es nicht.';
const PACKUNG_FEHLT = 'Diese Packung gibt es nicht mehr.';
const auf_tausendstel = (x: number) => Math.round(x * 1000) / 1000;

/** Die Zeile dieser Ware an diesem Ort in dieser Einheit. Styr rechnet nicht um: „1 l“ und „500 ml“ sind zwei. */
async function zeile_suchen(tx: Abfrage, lebensmittelId: string, ort: string | null, einheit: string): Promise<string | undefined> {
	const [da] = await tx
		.select({ id: vorrat.id })
		.from(vorrat)
		.where(and(eq(vorrat.lebensmittelId, lebensmittelId), ort === null ? isNull(vorrat.ort) : eq(vorrat.ort, ort), eq(vorrat.einheit, einheit)))
		.limit(1);
	return da?.id;
}

/** Alle Vorratszeilen mit Zustand, oder nur, was Nachschub braucht. */
export async function bestand_lesen({ nur_nachschub = false }: { nur_nachschub?: boolean } = {}) {
	const orte = await lagerorte_lesen();
	const [zeilen, aufDerListe] = await Promise.all([
		db
			.select({
				id: vorrat.id,
				lebensmittelId: vorrat.lebensmittelId,
				name: lebensmittel.name,
				kategorie: lebensmittel.kategorie,
				menge: vorrat.menge,
				einheit: vorrat.einheit,
				mindestmenge: vorrat.mindestmenge,
				haltbarBis: vorrat.haltbarBis,
				ort: vorrat.ort,
				notiz: vorrat.notiz,
				geaendertAm: vorrat.geaendertAm
			})
			.from(vorrat)
			.innerJoin(lebensmittel, eq(vorrat.lebensmittelId, lebensmittel.id))
			.orderBy(asc(lebensmittel.name)),
		db
			.select({ lebensmittelId: einkaufsposten.lebensmittelId })
			.from(einkaufsposten)
			.where(eq(einkaufsposten.erledigt, false))
	]);

	const listenIds = new Set(aufDerListe.map((p) => p.lebensmittelId).filter(Boolean));
	const alle = zeilen.map((z) => {
		const { zustand } = zustand_bestimmen(z.menge, z.mindestmenge);
		const tage = tage_bis(z.haltbarBis);
		const nachschub = braucht_nachschub(zustand, tage, z.kategorie);
		return {
			id: z.id,
			lebensmittel_id: z.lebensmittelId,
			name: z.name,
			kategorie: z.kategorie,
			menge: z.menge,
			einheit: z.einheit,
			mindestmenge: z.mindestmenge,
			ort: z.ort,
			ort_name: ort_name(orte, z.ort),
			haltbar_bis: z.haltbarBis ? z.haltbarBis.toISOString().slice(0, 10) : null,
			tage_bis: tage,
			zustand,
			braucht_nachschub: nachschub,
			steht_auf_der_liste: listenIds.has(z.lebensmittelId),
			notiz: z.notiz,
			geaendert_am: z.geaendertAm.toISOString()
		};
	});

	const nachschub = alle.filter((b) => b.braucht_nachschub);
	return { bestand: nur_nachschub ? nachschub : alle, nachschub_anzahl: nachschub.length };
}

/** Eine Charge für Blatt und Schnittstelle (styr-intern #84). Zeiten als ISO-Text, JSON kennt kein Datum. */
export function charge_zeigen(c: typeof vorratCharge.$inferSelect) {
	return {
		id: c.id,
		menge: c.menge,
		haltbarBis: c.haltbarBis ? c.haltbarBis.toISOString() : null,
		datumArt: (c.datumArt === 'mhd' || c.datumArt === 'verbrauch' ? c.datumArt : null) as DatumArt | null,
		nurMonat: c.nurMonat,
		los: c.los,
		serie: c.serie
	};
}

/** Die Packungen mit Bestand je Zeile (styr-intern #84), in Entnahme-Reihenfolge. */
export async function packungen_je_zeile(vorratIds: string[]) {
	const je_zeile = new Map<string, ReturnType<typeof charge_zeigen>[]>();
	if (vorratIds.length === 0) return je_zeile;
	const alle = await db
		.select()
		.from(vorratCharge)
		.where(and(inArray(vorratCharge.vorratId, vorratIds), sql`${vorratCharge.menge} > 0`));
	const roh = new Map<string, typeof alle>();
	for (const c of alle) roh.set(c.vorratId, [...(roh.get(c.vorratId) ?? []), c]);
	for (const [id, cs] of roh) je_zeile.set(id, entnahme_reihenfolge(cs).map(charge_zeigen));
	return je_zeile;
}

type Bestandsbuchung = {
	ergebnis: 'gebucht';
	buchung_id: string;
	vorrat_id: string | null;
	lebensmittel_id: string;
	menge_gebucht: number;
	vorher: number;
	nachher: number;
	einheit: string;
	doppelt: boolean;
};

/**
 * Räumt ein oder entnimmt: auf eine Zeile (`vorrat_id`) oder nach
 * Lebensmittel (`lebensmittel_id`, `name`). Derselbe `schluessel` zweimal
 * bucht einmal.
 */
export async function bestand_buchen(d: Record<string, unknown>, benutzerId: string | undefined, versuch = 0): Promise<Bestandsbuchung> {
	if (typeof d.menge !== 'number' || !Number.isFinite(d.menge) || d.menge === 0) {
		throw new Fachfehler('Bitte eine Zahl ungleich 0 in „menge“ angeben.');
	}
	let menge = d.menge;
	if ('aktion' in d && d.aktion !== undefined) {
		if (d.aktion === 'einraeumen') menge = Math.abs(menge);
		else if (d.aktion === 'entnehmen') menge = -Math.abs(menge);
		else throw new Fachfehler('„aktion“ muss „einraeumen“ oder „entnehmen“ sein.');
	}

	const schluessel = typeof d.schluessel === 'string' && d.schluessel.trim() ? d.schluessel.trim().slice(0, 120) : null;

	let charge = null;
	if (typeof d.haltbar_bis === 'string' && d.haltbar_bis.trim()) {
		const datum = d.haltbar_bis.trim();
		if (!tag_gueltig(datum)) throw new Fachfehler('„haltbar_bis“ ist kein gültiges Datum (JJJJ-MM-TT).');
		charge = { ...OHNE_MERKMALE, haltbarBis: new Date(`${datum}T00:00:00.000Z`) };
	}

	let vorratId: string | undefined;
	let neu: { lebensmittelId: string; einheit: string; ort: string | null } | undefined;

	if ('vorrat_id' in d && d.vorrat_id !== undefined && d.vorrat_id !== null) {
		if (typeof d.vorrat_id !== 'string' || !ist_uuid(d.vorrat_id.trim())) {
			throw new Fachfehler('Ungültige vorrat_id.');
		}
		const [da] = await db.select({ id: vorrat.id }).from(vorrat).where(eq(vorrat.id, d.vorrat_id.trim())).limit(1);
		if (!da) throw new Fachfehler('Diese Vorratszeile gibt es nicht.', 404);
		vorratId = da.id;
	} else {
		let lm: { id: string; standardEinheit: string } | undefined;
		if ('lebensmittel_id' in d && d.lebensmittel_id !== undefined && d.lebensmittel_id !== null) {
			if (typeof d.lebensmittel_id !== 'string' || !ist_uuid(d.lebensmittel_id.trim())) {
				throw new Fachfehler('Ungültige lebensmittel_id.');
			}
			const [gefunden] = await db
				.select({ id: lebensmittel.id, standardEinheit: lebensmittel.standardEinheit })
				.from(lebensmittel)
				.where(eq(lebensmittel.id, d.lebensmittel_id.trim()))
				.limit(1);
			if (!gefunden) throw new Fachfehler('Dieses Lebensmittel gibt es nicht.', 404);
			lm = gefunden;
		} else if (typeof d.name === 'string' && d.name.trim()) {
			const sauber = name_aufraeumen(d.name.trim());
			if (!sauber || sauber.length > 120) throw new Fachfehler('Ungültiger Name.');
			const einheit_wunsch = typeof d.einheit === 'string' && d.einheit.trim() ? d.einheit.trim() : null;
			lm = await lebensmittel_finden(sauber, einheit_wunsch);
		} else {
			throw new Fachfehler('Bitte „vorrat_id“, „lebensmittel_id“ oder „name“ angeben.');
		}

		const einheit = einheit_grundform(
			typeof d.einheit === 'string' && d.einheit.trim() ? d.einheit.trim() : lm.standardEinheit || 'Stück'
		);
		const ort_roh = typeof d.ort === 'string' ? d.ort.trim() : '';
		const orte = await lagerorte_lesen();
		if (ort_roh && !orte.some((o) => o.schluessel === ort_roh)) {
			throw new Fachfehler('Unbekannter Lagerort.');
		}
		const ort = ort_roh || ort_vorauswahl(orte);

		if (menge > 0) {
			neu = { lebensmittelId: lm.id, einheit, ort };
		} else {
			const gewaehlt = await zeile_waehlen(lm.id, einheit, 'aus', ort_roh || null, db, charge);
			if (!gewaehlt) {
				// Liegt es nur in einer anderen Einheit da, klänge „nichts“, als wäre es alle.
				const da = await db.select({ menge: vorrat.menge, einheit: vorrat.einheit }).from(vorrat).where(and(eq(vorrat.lebensmittelId, lm.id), gt(vorrat.menge, 0)));
				const anders = da.length > 0 && da.every((v) => v.einheit !== einheit);
				throw new Fachfehler(
					anders ? `Im Vorrat steht davon: ${da.map((v) => menge_zeigen(v.menge, v.einheit)).join(' und ')}. In der Einheit „${einheit}“ ist nichts da.` : 'Laut Styr ist davon nichts im Vorrat.',
					409,
					{ ergebnis: 'leer' }
				);
			}
			vorratId = gewaehlt;
		}
	}

	const r = await db.transaction(async (tx) => {
		if (neu) {
			// Eben mit einem anderen zusammengelegt: Dann gibt es dieses nicht mehr.
			if (!(await lebensmittel_sperren(tx, [neu.lebensmittelId])).has(neu.lebensmittelId)) return null;
			vorratId = await zeile_suchen(tx, neu.lebensmittelId, neu.ort, neu.einheit);
		}
		return buchen({ vorratId, neu, menge, quelle: 'hand', benutzerId: benutzerId ?? null, schluessel, charge }, tx);
	});
	if (!r) {
		if (versuch >= 5) throw new Fachfehler('Dieses Lebensmittel gibt es nicht.', 404);
		return bestand_buchen(d, benutzerId, versuch + 1);
	}
	if (r.art === 'leer') {
		throw new Fachfehler('Laut Styr ist nichts mehr da.', 409, { ergebnis: 'leer', vorher: r.vorher });
	}
	if (r.art === 'schon_da') {
		throw new Fachfehler('Diese Packung liegt schon im Vorrat.', 409, { ergebnis: 'schon_da', vorher: r.vorher });
	}
	if (!r.doppelt) vorrat_geaendert();
	return {
		ergebnis: 'gebucht',
		buchung_id: r.buchung.id,
		vorrat_id: r.buchung.vorratId,
		lebensmittel_id: r.buchung.lebensmittelId,
		menge_gebucht: r.buchung.menge,
		vorher: r.vorher,
		nachher: r.nachher,
		einheit: r.buchung.einheit,
		doppelt: r.doppelt
	};
}

/** Nimmt eine Buchung zurück; ohne Id die jüngste offene der letzten zehn Minuten. */
export async function buchung_zuruecknehmen(buchungId: string | null, { liste_aendern = true } = {}) {
	let id = buchungId;
	if (!id) {
		const [letzte] = await db
			.select({ id: vorratBuchung.id })
			.from(vorratBuchung)
			.where(
				and(
					isNull(vorratBuchung.zurueckgenommenAm),
					gte(vorratBuchung.zeitpunkt, new Date(Date.now() - RUECKGAENGIG_MS))
				)
			)
			.orderBy(desc(vorratBuchung.zeitpunkt))
			.limit(1);
		if (!letzte) throw new Fachfehler('Keine aktuelle Buchung zum Zurücknehmen gefunden.', 404);
		id = letzte.id;
	}
	const r = await db.transaction(async (tx) => {
		const ergebnis = await zuruecknehmen(id, tx);
		if (!liste_aendern && (ergebnis.liste || (ergebnis.art === 'zurueck' && ergebnis.buchung?.kaufId))) {
			throw new Fachfehler('Diese Buchung ändert auch die Einkaufsliste. Gib dafür „Einkaufsliste ändern“ in Styr frei.', 403);
		}
		return ergebnis;
	});
	if (r.art === 'fehlt') throw new Fachfehler('Diese Buchung gibt es nicht.', 404);
	if (r.art === 'schon') throw new Fachfehler('Diese Buchung wurde schon zurückgenommen.', 409);
	vorrat_geaendert(r.liste);
	return {
		zurueckgenommen: true,
		buchung_id: r.buchung!.id,
		vorrat_id: r.buchung!.vorratId,
		lebensmittel_id: r.buchung!.lebensmittelId,
		menge: r.buchung!.menge,
		einheit: r.buchung!.einheit
	};
}

/** „500 g Mehl“ in den Vorrat, aufaddiert, wenn es am selben Ort in derselben Einheit schon steht. */
export async function vorrat_eintragen(
	{ eingabe, ort: ort_wunsch, mit_hauscode = false, schluessel = null }: { eingabe: string; ort?: string | null; mit_hauscode?: boolean; /** Vom Gerät: Derselbe trägt es nur einmal ein, auch wenn die erste Antwort verloren ging. */ schluessel?: string | null },
	benutzerId: string | undefined
) {
	if (!eingabe.trim()) throw new Fachfehler('Bitte etwas eintragen.');
	if (eingabe.length > 200) throw new Fachfehler('Das ist zu lang.');

	const zerlegt = await eingabe_deuten(eingabe);
	const name = name_aufraeumen(zerlegt.name);
	if (!name) throw new Fachfehler('Bitte etwas eintragen.');
	// „0 Eier“ und „0,0004 kg Salz“ meldeten Erfolg und trugen nichts ein, „-2 Eier“ legte ein Lebensmittel dieses Namens an.
	if ((zerlegt.menge !== null && !(auf_tausendstel(zerlegt.menge) > 0)) || /^[-−–]\s?\d/.test(name)) throw new Fachfehler('Wie viel? Bitte eine Zahl über null eintragen.');

	const orte = await lagerorte_lesen();
	const ort = orte.some((o) => o.schluessel === ort_wunsch) ? ort_wunsch! : ort_vorauswahl(orte);
	// Gibt es das Lebensmittel am selben Ort **in derselben Einheit**
	// schon, wird aufaddiert statt eine zweite Zeile anzulegen – zwei
	// Zeilen "Milch" im Kühlschrank wären der Anfang vom Datenmüll.
	// Die Einheit gehört zum Vergleich: "1 l" und "500 ml" zu 501
	// zusammenzuzaehlen, wie es bis zum 2026-11-17 geschah, war falsch
	// (aufgefallen im Test). Styr rechnet nicht um, also bleiben es
	// zwei Zeilen.
	//
	// Seit 2026-12-06 über die gemeinsame Buchung (lib/server/vorrat.ts):
	// Journal, und zwei schnelle Einträge überschreiben sich nicht.
	const { gebucht, eintrag, einheit } = await mit_lebensmittel(name, zerlegt.einheit, async (eintrag, tx) => {
		const einheit = einheit_grundform(einheit_waehlen(zerlegt.menge, zerlegt.einheit, eintrag.standardEinheit) ?? 'Stück');
		// "Butter" allein hieße "1 g Butter" (styr-intern #18). Gezählt wird ohne
		// Zahl nur, was man zählen kann; das Einräumen von der Liste lehnt
		// denselben Fall ab.
		if (zerlegt.menge === null && MASSEINHEITEN.has(einheit)) {
			const beispiel = { g: '500 g', kg: '1 kg', ml: '250 ml', l: '1 l' }[einheit];
			throw new Fachfehler(`Wie viel? Etwa „${beispiel} ${name}“.`);
		}
		const vorratId = await zeile_suchen(tx, eintrag.id, ort, einheit);
		const eintragen = (schluessel: string | null) => buchen({ vorratId, neu: { lebensmittelId: eintrag.id, einheit, ort }, menge: zerlegt.menge ?? 1, quelle: 'hand', benutzerId, schluessel }, tx);
		// Was inzwischen jemand entfernt oder zurückgenommen hat, ist noch einmal gemeint.
		const vorbei = (g: Awaited<ReturnType<typeof eintragen>>) => g.art === 'gebucht' && g.doppelt === true && (!g.buchung.vorratId || g.buchung.zurueckgenommenAm !== null);
		let nr = schluessel;
		let gebucht = await eintragen(nr);
		for (let n = 1; nr && vorbei(gebucht); n++) {
			nr = n < VERSUCHE ? naechster_schluessel(nr) : null;
			gebucht = await eintragen(nr);
		}
		return { gebucht, eintrag, einheit };
	});

	// Aus dem Blatt „Ohne Code“ mit „Hauscode anlegen“
	// (2026-12-07): Ein Scan zählt, was gerade eingetragen wurde
	// („6 Eier“ → 6 Stück je Scan). Gibt es schon einen Hauscode mit
	// derselben Menge, bleibt es bei dem; eine andere Packungsgröße
	// (12 statt 6 Eier) bekommt einen eigenen.
	let haus: string | null = null;
	if (mit_hauscode) {
		const je_scan = zerlegt.menge ?? 1;
		const [da] = await db
			.select({ code: produkt.code })
			.from(produkt)
			.where(
				sql`${produkt.lebensmittelId} = ${eintrag.id} and ${produkt.code} like 'STRH%' and ${produkt.menge} = ${je_scan} and ${produkt.einheit} = ${einheit}`
			)
			.limit(1);
		haus = da?.code ?? (await hauscode_anlegen({ lebensmittelId: eintrag.id, menge: je_scan, einheit, ort })).code;
	}
	vorrat_geaendert();
	// In welchem Abschnitt es steht, damit die Seite ihn aufklappt.
	const [l] = await db
		.select({ kategorie: lebensmittel.kategorie })
		.from(lebensmittel)
		.where(eq(lebensmittel.id, eintrag.id));
	return { vorrat_id: gebucht.art === 'gebucht' ? gebucht.buchung.vorratId : null, name, menge: zerlegt.menge ?? 1, einheit, ort, hauscode: haus, abschnitt: abschnitt_von(ort, l?.kategorie ?? 'sonstiges') };
}

/**
 * Ändert Mindestmenge, Ort und Kategorie einer Zeile; was fehlt, bleibt.
 * Die Kategorie gehört dem Lebensmittel, nicht der Zeile: Sie gilt an
 * jedem Ort und auf der Liste, die danach umsortiert. Liegt am neuen Ort
 * schon dieselbe Ware, wird es eine Zeile.
 */
export async function zeile_bearbeiten(
	id: string,
	a: { mindestmenge?: number | null; ort?: string | null; kategorie?: string; haltbarBis?: Date | null },
	benutzerId: string | undefined
) {
	const zeile = await db.transaction(async (tx) => {
		// Zwei Zeilen werden vielleicht eine: Dann soll niemand gerade daraus abbuchen.
		if (a.ort !== undefined) await bon_sperren(tx);
		// Nicht still auf „Sonstiges“: Den Ort hat inzwischen jemand entfernt.
		if (a.ort && !(await lagerorte_lesen(tx)).some((o) => o.schluessel === a.ort)) throw new Fachfehler('Diesen Lagerort gibt es nicht mehr.');
		const ort = a.ort === undefined ? {} : { ort: a.ort || null };
		if (a.ort !== undefined) {
			const [l] = await tx.select({ id: vorrat.lebensmittelId }).from(vorrat).where(eq(vorrat.id, id));
			if (l) await lebensmittel_sperren(tx, [l.id]);
		}
		const [z] = await tx
			.update(vorrat)
			.set({
				...(a.mindestmenge === undefined ? {} : { mindestmenge: a.mindestmenge }),
				...ort,
				geaendertAm: new Date(),
				geaendertVon: benutzerId
			})
			.where(eq(vorrat.id, id))
			.returning({ lebensmittelId: vorrat.lebensmittelId, haltbarBis: vorrat.haltbarBis });
		// Das Datum gehört seit styr-intern #80 den Chargen: gesetzt wird es an der, die
		// als nächste drankommt (chargen.ts). Unverändert bleibt alles, wie es ist.
		if (a.haltbarBis !== undefined && z && (z.haltbarBis?.getTime() ?? null) !== (a.haltbarBis?.getTime() ?? null)) {
			await datum_setzen(tx, id, a.haltbarBis);
		}
		if (z && a.ort !== undefined) await doppelte_zeilen_zusammenlegen(tx, id, benutzerId ?? null);
		return z;
	});
	if (!zeile) throw new Fachfehler(ZEILE_FEHLT, 404);

	if (kategorien.some((k) => k.schluessel === a.kategorie)) {
		const geaendert = await db
			.update(lebensmittel)
			.set({ kategorie: a.kategorie })
			.where(and(eq(lebensmittel.id, zeile.lebensmittelId), ne(lebensmittel.kategorie, a.kategorie!)))
			.returning({ id: lebensmittel.id });
		if (geaendert.length > 0) melden('liste');
	}
	vorrat_geaendert();
}

async function packung_lesen(vorratId: string, id: string, q: Abfrage = db) {
	const [c] = await q
		.select()
		.from(vorratCharge)
		.where(and(eq(vorratCharge.id, id), eq(vorratCharge.vorratId, vorratId)));
	if (!c) throw new Fachfehler(PACKUNG_FEHLT, 404);
	return c;
}

/**
 * Eine Packung ändern (styr-intern #84): Datum, Art, „nur der Monat“ und Menge; was
 * fehlt, bleibt. Die Menge geht über `buchen()` auf genau diese Charge,
 * also mit Journal; das Datum ist keine Mengenänderung.
 *
 * `menge_vorher` ist die Menge, die jemand vor sich hatte. Stimmt sie nicht
 * mehr, wird nichts geändert: Sonst käme zurück, was inzwischen jemand
 * herausgenommen hat (2026-12-27).
 */
export async function packung_aendern(
	vorratId: string,
	id: string,
	a: { menge?: number; menge_vorher?: number; haltbarBis?: Date | null; datumArt?: DatumArt | null; nurMonat?: boolean },
	benutzerId: string | undefined
) {
	await db.transaction(async (tx) => {
		// Erst die Zeile, dann die Packung, wie `buchen()`. Gerechnet wird mit dem, was dann dasteht: Zwei gleiche Anfragen zugleich ergeben eine.
		const [zeile] = await tx.select({ einheit: vorrat.einheit }).from(vorrat).where(eq(vorrat.id, vorratId)).for('update');
		const c = await packung_lesen(vorratId, id, tx);
		const menge = a.menge === undefined ? c.menge : auf_tausendstel(a.menge);
		if (menge !== c.menge) {
			if (a.menge_vorher !== undefined && auf_tausendstel(a.menge_vorher) !== c.menge) {
				throw new Fachfehler(`Inzwischen sind es ${menge_zeigen(c.menge, zeile.einheit)}. Stimmt deine Zahl noch, noch einmal sichern.`, 409, { menge: c.menge });
			}
			await buchen({ vorratId, chargeId: id, menge: menge - c.menge, quelle: 'hand', benutzerId }, tx);
		}
		if (menge === 0) return;
		await merkmale_setzen(tx, vorratId, id, {
			haltbarBis: a.haltbarBis === undefined ? c.haltbarBis : a.haltbarBis,
			datumArt: a.datumArt === undefined ? (c.datumArt as DatumArt | null) : a.datumArt,
			nurMonat: a.nurMonat ?? c.nurMonat
		});
	});
	vorrat_geaendert();
}

/** Eine Packung löschen (styr-intern #84): eine Entnahme genau dieser Charge. Gibt die Buchung für Rückgängig zurück. */
export async function packung_loeschen(vorratId: string, id: string, benutzerId: string | undefined): Promise<string | null> {
	const c = await packung_lesen(vorratId, id);
	const r = await buchen({ vorratId, chargeId: id, menge: -c.menge, quelle: 'hand', benutzerId });
	vorrat_geaendert();
	return r.art === 'gebucht' ? r.buchung.id : null;
}

/** So viele Buchungen einer gelöschten Zeile gehen mit und kommen mit Rückgängig wieder. Ältere nimmt niemand mehr zurück. */
const HOECHSTENS_BUCHUNGEN = 200;
type AlteBuchung = { id: string; menge: number };
const gilt_mit = (b: { menge: number; zurueckgenommenAm: Date | null }) => (b.zurueckgenommenAm ? 0 : b.menge);

/**
 * Löscht eine Zeile. Die Chargen gehen mit (cascade) und kommen mit Rückgängig
 * wieder, ebenso die Verbindung zum Journal: Ohne sie ließe sich danach nichts
 * mehr zurücknehmen, was vor dem Löschen gebucht war. `menge` dabei sagt, was
 * sich bis zum Rückgängig noch geändert hat.
 */
export async function zeile_loeschen(id: string) {
	const geloescht = await db.transaction(async (tx) => {
		await bon_sperren(tx);
		const chargen = await tx.select().from(vorratCharge).where(eq(vorratCharge.vorratId, id));
		const buchungen: AlteBuchung[] = (await tx.select().from(vorratBuchung).where(eq(vorratBuchung.vorratId, id)).orderBy(desc(vorratBuchung.zeitpunkt)).limit(HOECHSTENS_BUCHUNGEN)).map((b) => ({ id: b.id, menge: gilt_mit(b) }));
		const zeilen = await tx.delete(vorrat).where(eq(vorrat.id, id)).returning();
		// Wer es aus dem Vorrat nimmt, will es dort nicht: Der nächste Kassenbon legt es nicht wieder an.
		for (const z of zeilen) await tx.update(bonName).set({ anlegen: false }).where(eq(bonName.lebensmittelId, z.lebensmittelId));
		return zeilen.map((z) => ({ ...z, chargen, buchungen }));
	});
	vorrat_geaendert();
	return geloescht;
}

/**
 * Legt gelöschte Zeilen samt Chargen wieder an. Fehlen die Chargen, legt
 * die nächste Buchung eine mit dem Datum der Zeile an. Steht dieselbe Ware
 * inzwischen neu da, kommt beides in eine Zeile.
 */
export async function zeilen_wiederherstellen(roh: unknown): Promise<number> {
	const n = await zeilen_anlegen(vorrat, zeilen_pruefen(vorrat, roh));
	if (n === 0) return 0;
	const chargen = (roh as { chargen?: unknown }[]).flatMap((z) => (Array.isArray(z?.chargen) ? z.chargen : []));
	await zeilen_anlegen(vorratCharge, zeilen_pruefen(vorratCharge, chargen));
	for (const z of roh as { id: string; lebensmittelId: string; buchungen?: unknown }[]) {
		const alte = Array.isArray(z?.buchungen) ? z.buchungen.filter((x): x is AlteBuchung => ist_uuid(x?.id ?? '') && Number.isFinite(x.menge)).slice(0, HOECHSTENS_BUCHUNGEN) : [];
		if (alte.length > 0) await journal_anhaengen(z, alte);
		if (ist_uuid(z.id) && ist_uuid(z.lebensmittelId ?? '')) {
			await db.transaction(async (tx) => {
				await bon_sperren(tx);
				await lebensmittel_sperren(tx, [z.lebensmittelId]);
				await doppelte_zeilen_zusammenlegen(tx, z.id, null);
			});
		}
	}
	vorrat_geaendert();
	return n;
}

/**
 * Das Journal gehört wieder zur Zeile. Hat inzwischen jemand einen Scan
 * zurückgenommen, oder ist die Buchung eines Kassenbons geschrumpft, weil die
 * Ware neu gescannt wurde, steht das nur dort: Die Zeile kam ja zurück, wie sie war.
 */
const journal_anhaengen = (z: { id: string; lebensmittelId: string }, alte: AlteBuchung[]) =>
	db.transaction(async (tx) => {
		await bon_sperren(tx);
		const davor = new Map(alte.map((b) => [b.id, b.menge]));
		const jetzt = await tx
			.update(vorratBuchung)
			.set({ vorratId: z.id })
			.where(and(inArray(vorratBuchung.id, [...davor.keys()]), isNull(vorratBuchung.vorratId), eq(vorratBuchung.lebensmittelId, z.lebensmittelId)))
			.returning();
		const anders = jetzt.reduce((s, b) => s + gilt_mit(b) - davor.get(b.id)!, 0);
		if (Math.abs(anders) < 0.0005) return;
		await bewegen(tx, z.id, anders);
		await nachfuehren(tx, z.id);
	});

/** Mehrere Zeilen auf die Einkaufsliste (`nachkaufen()`). Gelöschte und schon Eingetragene zählen nicht. */
export async function mehrere_nachkaufen(ids: string[], benutzerId: string | undefined): Promise<number> {
	const eingetragen = await db.transaction(async (q) => {
		const waren = await q.select({ id: vorrat.lebensmittelId }).from(vorrat).where(inArray(vorrat.id, ids));
		await lebensmittel_sperren(q, waren.map((w) => w.id));
		let n = 0;
		for (const id of new Set(ids)) if ((await nachkaufen(id, benutzerId, q))?.postenId) n++;
		return n;
	});
	if (eingetragen > 0) liste_geaendert();
	return eingetragen;
}
