/**
 * Einen Posten auf die Einkaufsliste setzen – an einer Stelle, für die
 * Seite und für die Schnittstelle `/api/liste` (2026-12-04).
 */
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { einkaufsposten, kauf, lebensmittel } from './db/schema';
import { eingabe_zerlegen, einheit_waehlen, name_aufraeumen } from '#lib/eingabe';
import { lebensmittel_finden } from './lebensmittel';
import { laden_abtrennen, type Laden } from '#lib/laeden';
import { liste_geaendert } from './live';

/** `laden`: in der Eingabe genannt und dem Lebensmittel zugeordnet („Milch von ALDI“). */
export type Eingetragen = { name: string; schon_drauf: boolean; laden: Laden['schluessel'] | null };
export type EingetragenMitId = Eingetragen & { id: string };

/**
 * Wie `posten_eintragen()`, gibt zusätzlich die stabile Posten-ID zurück
 * (für `/api/v1/liste`).
 */
export async function posten_eintragen_mit_id(
	eingabe: string,
	benutzerId: string | undefined,
	{ doppelt = true }: { doppelt?: boolean } = {}
): Promise<EingetragenMitId | null> {
	const { rest, laden } = laden_abtrennen(eingabe.trim());
	const zerlegt = eingabe_zerlegen(rest);
	const name = name_aufraeumen(zerlegt.name);
	if (!name) return null;

	const eintrag = await lebensmittel_finden(name, zerlegt.einheit);
	// Wie im Menü: Der Laden gilt für das Lebensmittel, nicht nur für
	// diese Zeile. Auch wenn es schon auf der Liste steht.
	if (laden) await db.update(lebensmittel).set({ laden }).where(eq(lebensmittel.id, eintrag.id));

	if (!doppelt) {
		const [offen] = await db
			.select({ id: einkaufsposten.id, name: lebensmittel.name })
			.from(einkaufsposten)
			.innerJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
			.where(and(eq(einkaufsposten.lebensmittelId, eintrag.id), eq(einkaufsposten.erledigt, false)))
			.limit(1);
		if (offen) return { id: offen.id, name: offen.name, schon_drauf: true, laden };
	}

	const [angelegt] = await db
		.insert(einkaufsposten)
		.values({
			lebensmittelId: eintrag.id,
			menge: zerlegt.menge,
			einheit: einheit_waehlen(zerlegt.menge, zerlegt.einheit, eintrag.standardEinheit),
			hinzugefuegtVon: benutzerId
		})
		.returning({ id: einkaufsposten.id });
	const [l] = await db
		.select({ name: lebensmittel.name })
		.from(lebensmittel)
		.where(eq(lebensmittel.id, eintrag.id));
	return { id: angelegt.id, name: l?.name ?? name, schon_drauf: false, laden };
}

/**
 * "2 l Milch" → Posten an Lebensmittel "Milch". Mit `doppelt: false`
 * kommt nichts dazu, wenn dasselbe Lebensmittel schon offen auf der
 * Liste steht (für Siri: Zweimal „Milch“ gesagt ist einmal Milch). Die
 * Seite lässt das zu und zeigt stattdessen einen Hinweis.
 *
 * Meldet die Änderung nicht selbst – das macht der Aufrufer einmal mit
 * `liste_geaendert()`, auch wenn er mehrere Posten einträgt.
 */
export async function posten_eintragen(
	eingabe: string,
	benutzerId: string | undefined,
	optionen?: { doppelt?: boolean }
): Promise<Eingetragen | null> {
	const r = await posten_eintragen_mit_id(eingabe, benutzerId, optionen);
	if (!r) return null;
	return { name: r.name, schon_drauf: r.schon_drauf, laden: r.laden };
}

/**
 * Hakt einen Einkaufsposten ab oder nimmt den Haken zurück – gemeinsam für
 * die Seite (`/liste?/umschalten`) und die Schnittstelle (`/api/v1/liste`).
 *
 * Schreibt beim Abhaken eine Zeile in `kauf` (Grundlage für „Bald wieder
 * dran“), löscht sie beim Zurücknehmen und ruft `liste_geaendert()` auf.
 * Gibt `null` zurück, wenn der Posten nicht existiert.
 */
export async function posten_umschalten(
	id: string,
	benutzerId: string | null | undefined,
	ziel?: boolean
): Promise<{ id: string; erledigt: boolean; geaendert: boolean } | null> {
	const [vorher] = await db
		.select({
			erledigt: einkaufsposten.erledigt,
			lebensmittelId: einkaufsposten.lebensmittelId,
			menge: einkaufsposten.menge,
			einheit: einkaufsposten.einheit
		})
		.from(einkaufsposten)
		.where(eq(einkaufsposten.id, id))
		.limit(1);
	if (!vorher) return null;

	const neu = ziel === undefined ? !vorher.erledigt : ziel;
	if (neu === vorher.erledigt) return { id, erledigt: neu, geaendert: false };

	await db
		.update(einkaufsposten)
		.set({
			erledigt: neu,
			erledigtAm: neu ? new Date() : null,
			erledigtVon: neu ? (benutzerId ?? null) : null
		})
		.where(eq(einkaufsposten.id, id));

	// Kaufgeschichte für „Bald wieder dran“: Abhaken ist der Kauf,
	// den Haken zurücknehmen nimmt ihn zurück.
	if (neu && vorher.lebensmittelId) {
		await db
			.insert(kauf)
			.values({
				lebensmittelId: vorher.lebensmittelId,
				postenId: id,
				menge: vorher.menge,
				einheit: vorher.einheit,
				gekauftVon: benutzerId ?? null
			})
			.onConflictDoNothing();
	} else if (!neu) {
		await db.delete(kauf).where(eq(kauf.postenId, id));
	}

	liste_geaendert();
	return { id, erledigt: neu, geaendert: true };
}
