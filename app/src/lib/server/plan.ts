/**
 * Einträge im Essensplan lesen und ändern – für die Seiten „Essen“ und
 * Rezept, `/api/v1/essensplan` und die Befehle. Der Abgleich mit dem
 * Vorrat steht in essensplan.ts.
 *
 * Alles hier meldet die Änderung selbst.
 */
import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from './db';
import { essensplan, rezept } from './db/schema';
import { auf_die_liste, bedarf_fuer, bedarf_fuer_rezept, fehlendes, fehlt_noch, type Bedarf } from './essensplan';
import { Fachfehler } from './fehler';
import { liste_geaendert, melden } from './live';
import { zeilen_anlegen } from './rueckgaengig';
import { ab_heute, heute_als_text, tag_gueltig, tag_verschieben } from '#lib/termine';
import { name_aufraeumen } from '#lib/eingabe';
import { ist_uuid } from '#lib/uuid';

const MAX_TAGE = 90;
const REZEPT_FEHLT = 'Dieses Rezept gibt es nicht.';
const REZEPT_ENTWURF = 'Dieses Rezept ist noch ein Entwurf. Planen und einkaufen lässt es sich, wenn es fertig ist.';
const EINTRAG_FEHLT = 'Diesen Eintrag gibt es nicht.';

/** Die Tage von `von` bis `bis`, Standard heute und sechs weitere. */
function zeitraum(von_roh?: string | null, bis_roh?: string | null) {
	const von = von_roh ?? heute_als_text();
	const bis = bis_roh ?? (tag_gueltig(von) ? tag_verschieben(von, 6) : '');
	if (!tag_gueltig(von) || !tag_gueltig(bis)) {
		throw new Fachfehler('„von“ und „bis“ müssen gültige Tage im Format JJJJ-MM-TT sein.');
	}
	if (bis < von) throw new Fachfehler('„bis“ darf nicht vor „von“ liegen.');
	const tage: string[] = [];
	for (let tag = von; tag <= bis && tage.length <= MAX_TAGE; tag = tag_verschieben(tag, 1)) tage.push(tag);
	if (tage.length > MAX_TAGE) throw new Fachfehler(`Zeitraum darf höchstens ${MAX_TAGE} Tage umfassen.`);
	return { von, bis, tage };
}

/** Eine Zahl, oder null für „wie im Rezept“. */
function portionen_pruefen(x: unknown): number | null {
	if (x === undefined || x === null) return null;
	if (typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 99) return x;
	throw new Fachfehler('„portionen“ muss eine ganze Zahl von 1 bis 99 sein.');
}

type Zeile = {
	id: string;
	datum: string;
	position: number;
	rezeptId: string | null;
	freitext: string | null;
	portionen: number | null;
	titel: string | null | undefined;
	hatBild: boolean | null | undefined;
};
const eintrag_zeigen = (e: Zeile) => ({
	id: e.id,
	datum: e.datum,
	position: e.position,
	rezept_id: e.rezeptId,
	freitext: e.freitext,
	portionen: e.portionen,
	name: e.titel ?? e.freitext ?? 'Ohne Namen',
	hat_bild: Boolean(e.hatBild),
	bild_url: e.rezeptId && e.hatBild ? `/api/v1/rezepte/${e.rezeptId}/bild` : null
});

/** Einträge und Bedarf eines Zeitraums, gerechnet ab heute. */
export async function plan_lesen(von_roh?: string | null, bis_roh?: string | null) {
	const { von, bis, tage } = zeitraum(von_roh, bis_roh);
	const [eintraege, bedarf] = await Promise.all([
		db
			.select({
				id: essensplan.id,
				datum: essensplan.datum,
				position: essensplan.position,
				rezeptId: essensplan.rezeptId,
				freitext: essensplan.freitext,
				portionen: essensplan.portionen,
				titel: rezept.titel,
				hatBild: sql<boolean>`${rezept.bildId} is not null`
			})
			.from(essensplan)
			.leftJoin(rezept, eq(rezept.id, essensplan.rezeptId))
			.where(and(gte(essensplan.datum, von), lte(essensplan.datum, bis)))
			.orderBy(asc(essensplan.datum), asc(essensplan.position), asc(essensplan.angelegtAm)),
		bedarf_fuer(ab_heute(tage, heute_als_text()))
	]);
	return {
		von,
		bis,
		eintraege: eintraege.map(eintrag_zeigen),
		bedarf: bedarf.map((b) => ({
			lebensmittel_id: b.lebensmittelId,
			name: b.name,
			menge: b.menge,
			einheit: b.einheit,
			vorhanden: b.vorhanden,
			zustand: b.zustand,
			steht_auf_der_liste: b.stehtAufDerListe,
			fehlt_noch: fehlt_noch(b),
			rezepte: b.rezepte
		})),
		fehlt_anzahl: fehlendes(bedarf).length
	};
}

/** Name und Bild. Ein Entwurf zählt nur, wo er schon steht (`auch_entwurf`). */
async function rezept_info(id: string, auch_entwurf = false) {
	const [r] = await db
		.select({ titel: rezept.titel, entwurf: rezept.entwurf, hatBild: sql<boolean>`${rezept.bildId} is not null` })
		.from(rezept)
		.where(eq(rezept.id, id))
		.limit(1);
	if (!r) throw new Fachfehler(REZEPT_FEHLT, 404);
	if (r.entwurf && !auch_entwurf) throw new Fachfehler(REZEPT_ENTWURF, 404);
	return r;
}

/** Die nächste freie Stelle an einem Tag. */
async function naechste_position(datum: string): Promise<number> {
	const [letzter] = await db
		.select({ hoechste: sql<number>`coalesce(max(${essensplan.position}), -1)` })
		.from(essensplan)
		.where(eq(essensplan.datum, datum));
	return (letzter?.hoechste ?? -1) + 1;
}

/** Plant ein Rezept oder Freitext. Ist beides da, gilt das Rezept. `portionen` ohne Angabe: wie im Rezept. */
export async function essen_planen(
	e: { datum: string; rezept_id?: string | null; freitext?: string | null; portionen?: unknown; /** Vom Gerät: Mit derselben Id steht es nur einmal im Plan, auch wenn die erste Antwort verloren ging. */ id?: string | null },
	benutzerId: string | undefined
) {
	const { datum } = e;
	if (!tag_gueltig(datum)) throw new Fachfehler('Kein gültiger Tag (JJJJ-MM-TT).');
	const rezeptId = e.rezept_id?.trim() || null;
	const freitext = name_aufraeumen((e.freitext ?? '').trim());
	const portionen = portionen_pruefen(e.portionen);
	if (!rezeptId && !freitext) throw new Fachfehler('Bitte ein Rezept wählen oder etwas eintragen.');
	if (freitext.length > 120) throw new Fachfehler('Der Text ist zu lang.');
	if (rezeptId && !ist_uuid(rezeptId)) throw new Fachfehler('Ungültige rezept_id.');
	const info = rezeptId ? await rezept_info(rezeptId) : null;

	const [neu] = await db
		.insert(essensplan)
		.values({
			id: e.id && ist_uuid(e.id) ? e.id : undefined,
			datum,
			rezeptId,
			freitext: rezeptId ? null : freitext,
			portionen: rezeptId ? portionen : null,
			position: await naechste_position(datum),
			angelegtVon: benutzerId ?? null
		})
		.onConflictDoNothing()
		.returning();
	const angelegt = neu ?? (await db.select().from(essensplan).where(eq(essensplan.id, e.id!)))[0];
	if (!angelegt) throw new Fachfehler('Das ging gerade nicht. Bitte noch einmal versuchen.', 409);
	melden('essensplan');
	return eintrag_zeigen({ ...angelegt, titel: info?.titel, hatBild: info?.hatBild });
}

/** Ändert Tag, Rezept, Freitext oder Portionen eines Eintrags; was in `d` fehlt, bleibt. */
export async function essen_aendern(id: string, d: Record<string, unknown>) {
	const hatDatum = 'datum' in d;
	const hatRezept = 'rezept_id' in d;
	const hatFreitext = 'freitext' in d;
	const hatPortionen = 'portionen' in d;
	if (!hatDatum && !hatRezept && !hatFreitext && !hatPortionen) {
		throw new Fachfehler('Bitte mindestens „datum“, „rezept_id“, „freitext“ oder „portionen“ angeben.');
	}
	const portionen = portionen_pruefen(d.portionen);

	let neuesDatum: string | undefined;
	if (hatDatum) {
		if (typeof d.datum !== 'string' || !tag_gueltig(d.datum.trim())) {
			throw new Fachfehler('Kein gültiger Tag (JJJJ-MM-TT).');
		}
		neuesDatum = d.datum.trim();
	}

	let neueRezeptId: string | null | undefined;
	if (hatRezept) {
		if (d.rezept_id === null || d.rezept_id === '') neueRezeptId = null;
		else if (typeof d.rezept_id === 'string' && ist_uuid(d.rezept_id.trim())) neueRezeptId = d.rezept_id.trim();
		else throw new Fachfehler('Ungültige rezept_id.');
	}

	let neuerFreitext: string | null | undefined;
	if (hatFreitext) {
		if (d.freitext === null) neuerFreitext = null;
		else if (typeof d.freitext === 'string') {
			const sauber = name_aufraeumen(d.freitext.trim());
			if (sauber.length > 120) throw new Fachfehler('Der Text ist zu lang.');
			neuerFreitext = sauber || null;
		} else throw new Fachfehler('„freitext“ muss Text oder null sein.');
	}
	if (neueRezeptId && neuerFreitext) {
		throw new Fachfehler('Bitte entweder „rezept_id“ oder „freitext“ angeben, nicht beides.');
	}

	const [vorhanden] = await db.select().from(essensplan).where(eq(essensplan.id, id)).limit(1);
	if (!vorhanden) throw new Fachfehler(EINTRAG_FEHLT, 404);

	// Zielzustand für Rezept vs. Freitext bestimmen (entweder Rezept oder Freitext, nie leer).
	let zielRezeptId: string | null = vorhanden.rezeptId;
	let zielFreitext: string | null = vorhanden.freitext;
	if (neueRezeptId) {
		zielRezeptId = neueRezeptId;
		zielFreitext = null;
	} else if (neuerFreitext) {
		zielRezeptId = null;
		zielFreitext = neuerFreitext;
	} else {
		if (hatRezept) zielRezeptId = null;
		if (hatFreitext) zielFreitext = null;
	}
	if (!zielRezeptId && !zielFreitext) {
		throw new Fachfehler('Ein Eintrag braucht entweder „rezept_id“ oder „freitext“.');
	}
	// Ein schon geplantes Rezept bleibt; neu gewählt werden kann nur ein fertiges.
	const info = zielRezeptId ? await rezept_info(zielRezeptId, !neueRezeptId) : null;

	const aenderungen: Partial<typeof essensplan.$inferInsert> = { rezeptId: zielRezeptId, freitext: zielFreitext };
	// Ein anderes Rezept fängt wieder mit seinen eigenen Portionen an.
	if (hatPortionen || zielRezeptId !== vorhanden.rezeptId) aenderungen.portionen = zielRezeptId ? portionen : null;
	if (neuesDatum && neuesDatum !== vorhanden.datum) {
		aenderungen.datum = neuesDatum;
		aenderungen.position = await naechste_position(neuesDatum);
	}
	const [aktualisiert] = await db.update(essensplan).set(aenderungen).where(eq(essensplan.id, id)).returning();
	melden('essensplan');
	return eintrag_zeigen({ ...aktualisiert, titel: info?.titel, hatBild: info?.hatBild });
}

/** Ein Tag früher oder später. In einem Zug: Tippen zwei zugleich, gelten beide. */
export async function essen_verschieben(id: string, um: number) {
	const [e] = ist_uuid(id)
		? await db.update(essensplan).set({ datum: sql`${essensplan.datum} + ${um}::int` }).where(eq(essensplan.id, id)).returning({ id: essensplan.id })
		: [];
	if (!e) throw new Fachfehler(EINTRAG_FEHLT, 404);
	melden('essensplan');
}

/** Gibt zurück, was herausgenommen wurde, für „Rückgängig“. null: Den Eintrag gibt es nicht. */
export async function essen_entfernen(id: string): Promise<typeof essensplan.$inferSelect | null> {
	const [weg] = ist_uuid(id) ? await db.delete(essensplan).where(eq(essensplan.id, id)).returning() : [];
	if (weg) melden('essensplan');
	return weg ?? null;
}

/** Legt herausgenommene Einträge wieder an ihre Stelle, `zeilen` aus `zeilen_pruefen()`. */
export async function essen_zuruecklegen(zeilen: Record<string, unknown>[]): Promise<number> {
	try {
		const n = await zeilen_anlegen(essensplan, zeilen);
		if (n > 0) melden('essensplan');
		return n;
	} catch {
		// Das Rezept ist inzwischen gelöscht, oder die Zeilen sind keine von uns.
		throw new Fachfehler('Das lässt sich nicht zurückholen.');
	}
}

/** Trägt ein, was fehlt, und meldet es. Gibt zurück, wie viele Posten es waren. */
export async function fehlendes_eintragen(bedarf: Bedarf[], benutzerId: string | undefined): Promise<number> {
	const n = await auf_die_liste(bedarf, benutzerId);
	if (n > 0) liste_geaendert();
	return n;
}

/** Fehlendes für ein Rezept auf die Liste, für `portionen` oder wie es dasteht. */
export async function rezept_einkaufen(rezeptId: string, benutzerId: string | undefined, portionen?: number | null): Promise<number> {
	await rezept_info(rezeptId);
	return fehlendes_eintragen(await bedarf_fuer_rezept(rezeptId, portionen), benutzerId);
}

/** Fehlendes für einen Zeitraum ab heute auf die Liste. */
export async function zeitraum_einkaufen(von: string | null, bis: string | null, benutzerId: string | undefined) {
	const { tage } = zeitraum(von, bis);
	return fehlendes_eintragen(await bedarf_fuer(ab_heute(tage, heute_als_text())), benutzerId);
}
