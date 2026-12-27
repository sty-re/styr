/**
 * Einen Posten auf die Einkaufsliste setzen – an einer Stelle, für die
 * Seite und für die Schnittstelle `/api/liste` (2026-12-04).
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from './db';
import { einkaufsposten, kauf, lebensmittel } from './db/schema';
import { einheit_lesen, einheit_waehlen, menge_zerlegen, name_aufraeumen } from '#lib/eingabe';
import { gilt_fuer, laden_abtrennen, laden_von, laeden, type Laden } from '#lib/laeden';
import { kategorie_rang } from '#lib/kategorien';
import { aufzaehlung_trennen, eingetragen_sagen, liste_sagen } from '#lib/sprache';
import { listenposten_formatieren, listenposten_lesen, type ApiListenPosten } from './api_v1';
import { Fachfehler } from './fehler';
import { liste_geaendert } from './live';
import { eingabe_deuten, lebensmittel_finden } from './lebensmittel';
import { VERSUCHE, naechster_schluessel } from './schon_da';
import { mit_lebensmittel } from './sperre';
import { ist_uuid } from '#lib/uuid';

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
	/** `menge`: schon als Zahl da, dann ist `eingabe` nur der Name. Als Text gelesen würde aus 1,125 kg „1.125“, also tausend. */
	{ doppelt = true, menge, id }: { doppelt?: boolean; menge?: { menge: number; einheit: string | null }; /** Vom Gerät: Mit derselben Id steht es nur einmal da, auch wenn die erste Antwort verloren ging. */ id?: string | null } = {}
): Promise<EingetragenMitId | null> {
	const { rest, laden } = laden_abtrennen(eingabe.trim());
	const zerlegt = menge ? { ...menge, name: rest } : await eingabe_deuten(rest);
	const name = name_aufraeumen(zerlegt.name);
	if (!name) return null;
	if (/^[-−–]\s?\d/.test(name)) throw new Fachfehler('Bitte eine Menge über null eintragen.');

	return mit_lebensmittel(name, zerlegt.einheit, async (eintrag, tx) => {
		// Wie im Menü: Der Laden gilt für das Lebensmittel, nicht nur für
		// diese Zeile. Auch wenn es schon auf der Liste steht.
		if (laden) await tx.update(lebensmittel).set({ laden }).where(eq(lebensmittel.id, eintrag.id));
		if (!doppelt) {
			// Zweimal im selben Moment gesagt ist einmal: Der Zweite wartet und findet, was der Erste eingetragen hat.
			const [offen] = await tx
				.select({ id: einkaufsposten.id, name: lebensmittel.name })
				.from(einkaufsposten)
				.innerJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
				.where(and(eq(einkaufsposten.lebensmittelId, eintrag.id), eq(einkaufsposten.erledigt, false)))
				.limit(1);
			if (offen) return { id: offen.id, name: offen.name, schon_drauf: true, laden };
		}

		const posten = async (nr: string) => (await tx.select({ id: einkaufsposten.id }).from(einkaufsposten).where(eq(einkaufsposten.id, nr)))[0];
		const anlegen = async (id?: string) =>
			(
				await tx
					.insert(einkaufsposten)
					.values({
						id,
						lebensmittelId: eintrag.id,
						menge: zerlegt.menge,
						einheit: einheit_waehlen(zerlegt.menge, zerlegt.einheit, eintrag.standardEinheit),
						hinzugefuegtVon: benutzerId
					})
					.onConflictDoNothing()
					.returning({ id: einkaufsposten.id })
			)[0];
		let angelegt: { id: string } | undefined;
		for (let nr = id && ist_uuid(id) ? id : null, n = 0; nr && !angelegt && n < VERSUCHE; nr = naechster_schluessel(nr), n++) {
			// Gekauft und aus dem Wagen geräumt: Unter dieser Id steht schon ein Kauf.
			const [gekauft] = await tx.select({ id: kauf.id }).from(kauf).where(eq(kauf.postenId, nr)).limit(1);
			// Steht es noch da, auch im Wagen, ist es angekommen.
			angelegt = (await posten(nr)) ?? (gekauft ? undefined : ((await anlegen(nr)) ?? (await posten(nr))));
		}
		angelegt ??= (await anlegen())!;
		const [l] = await tx
			.select({ name: lebensmittel.name })
			.from(lebensmittel)
			.where(eq(lebensmittel.id, eintrag.id));
		return { id: angelegt.id, name: l?.name ?? name, schon_drauf: false, laden };
	});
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
	optionen?: { doppelt?: boolean; id?: string | null }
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
			einheit: einkaufsposten.einheit,
			hinzugefuegtAm: einkaufsposten.hinzugefuegtAm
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
				notiertAm: vorher.hinzugefuegtAm,
				gekauftVon: benutzerId ?? null
			})
			.onConflictDoNothing();
	} else if (!neu) {
		await db.delete(kauf).where(eq(kauf.postenId, id));
	}

	liste_geaendert();
	return { id, erledigt: neu, geaendert: true };
}

/* ------------------------------------------------------------------ */
/* Lesen und Ändern für Seite, `/api/v1/liste` und Befehle             */
/* ------------------------------------------------------------------ */

const POSTEN_FEHLT = 'Diesen Posten gibt es nicht.';

/** Offene Posten in Ladenreihenfolge und abgehakte, die jüngsten zuerst. */
export async function liste_lesen(
	wunsch?: string | null
): Promise<{ offen: ApiListenPosten[]; erledigt: ApiListenPosten[] }> {
	const laden = wunsch ? laden_von(wunsch) : undefined;
	if (wunsch && !laden) {
		throw new Fachfehler(`Diesen Laden kennt Styr nicht. Bekannt: ${laeden.map((l) => l.schluessel).join(', ')}.`);
	}
	const zeilen = await db
		.select({
			id: einkaufsposten.id,
			lebensmittelId: einkaufsposten.lebensmittelId,
			name: lebensmittel.name,
			freitext: einkaufsposten.freitext,
			menge: einkaufsposten.menge,
			einheit: einkaufsposten.einheit,
			notiz: einkaufsposten.notiz,
			kategorie: lebensmittel.kategorie,
			laden: lebensmittel.laden,
			erledigt: einkaufsposten.erledigt,
			erledigtAm: einkaufsposten.erledigtAm,
			hinzugefuegtAm: einkaufsposten.hinzugefuegtAm
		})
		.from(einkaufsposten)
		.leftJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
		.orderBy(asc(einkaufsposten.erledigt), desc(einkaufsposten.erledigtAm), desc(einkaufsposten.hinzugefuegtAm));

	const formatiert = zeilen.map(listenposten_formatieren);
	return {
		offen: formatiert
			.filter((p) => !p.erledigt && gilt_fuer(p.laden, laden?.schluessel))
			.sort((a, b) => kategorie_rang(a.kategorie) - kategorie_rang(b.kategorie)),
		erledigt: formatiert
			.filter((p) => p.erledigt)
			.sort((a, b) => (b.erledigt_am ?? '').localeCompare(a.erledigt_am ?? ''))
	};
}

/** Eintragen mit Notiz und Antwort, `eingabe` oder `name` mit `menge` und `einheit`. */
export async function posten_eintragen_daten(d: Record<string, unknown>, benutzerId: string | undefined) {
	let eingabe = typeof d.eingabe === 'string' ? d.eingabe.trim() : '';
	let menge: { menge: number; einheit: string | null } | undefined;
	if (!eingabe && typeof d.name === 'string') {
		eingabe = d.name.trim();
		const einheit = typeof d.einheit === 'string' ? d.einheit.trim() : '';
		if (typeof d.menge === 'number' && Number.isFinite(d.menge) && d.menge > 0) menge = { menge: d.menge, einheit: einheit ? (einheit_lesen(einheit) ?? einheit) : null };
	}
	if (!eingabe) throw new Fachfehler('Bitte „eingabe“ oder „name“ angeben.');
	if (eingabe.length > 200) throw new Fachfehler('Das ist zu lang.');

	let notiz: string | null = null;
	if (d.notiz !== undefined && d.notiz !== null) {
		if (typeof d.notiz !== 'string') throw new Fachfehler('Ungültige Notiz.');
		const sauber = d.notiz.trim() || null;
		if (sauber && sauber.length > 200) throw new Fachfehler('Die Notiz ist zu lang.');
		notiz = sauber;
	}

	const r = await posten_eintragen_mit_id(eingabe, benutzerId, { doppelt: d.doppelt !== false, menge });
	if (!r) throw new Fachfehler('Bitte etwas eintragen.');
	if (notiz && !r.schon_drauf) {
		await db.update(einkaufsposten).set({ notiz }).where(eq(einkaufsposten.id, r.id));
	}
	// „Milch von ALDI“ ändert den Laden auch, wenn Milch schon draufsteht.
	if (!r.schon_drauf || r.laden) liste_geaendert();
	return { posten: await listenposten_lesen(r.id), schon_drauf: r.schon_drauf };
}

/** Ändert, was in `d` steht: Name, Menge, Einheit, Notiz, Haken. Der Rest bleibt. */
export async function posten_aendern(id: string, d: Record<string, unknown>, benutzerId: string | undefined) {
	const [vorhanden] = await db
		.select({ id: einkaufsposten.id, einheit: einkaufsposten.einheit })
		.from(einkaufsposten)
		.where(eq(einkaufsposten.id, id))
		.limit(1);
	if (!vorhanden) throw new Fachfehler(POSTEN_FEHLT, 404);

	const aenderungen: Partial<typeof einkaufsposten.$inferInsert> = {};
	let hat_aenderung = false;

	if ('menge_text' in d) {
		if (typeof d.menge_text !== 'string' || d.menge_text.length > 40) throw new Fachfehler('Ungültige Mengenangabe.');
		Object.assign(aenderungen, menge_zerlegen(d.menge_text));
		hat_aenderung = true;
	}
	if ('menge' in d) {
		if (d.menge !== null && (typeof d.menge !== 'number' || !Number.isFinite(d.menge) || d.menge < 0)) {
			throw new Fachfehler('Menge muss eine Zahl ≥ 0 oder null sein.');
		}
		aenderungen.menge = d.menge as number | null;
		hat_aenderung = true;
	}
	if ('einheit' in d) {
		if (d.einheit !== null && (typeof d.einheit !== 'string' || d.einheit.trim().length > 30)) {
			throw new Fachfehler('Ungültige Einheit.');
		}
		aenderungen.einheit = typeof d.einheit === 'string' ? d.einheit.trim() || null : null;
		hat_aenderung = true;
	}
	if ('notiz' in d) {
		if (d.notiz !== null && (typeof d.notiz !== 'string' || d.notiz.length > 200)) throw new Fachfehler('Ungültige Notiz.');
		aenderungen.notiz = typeof d.notiz === 'string' ? d.notiz.trim() || null : null;
		hat_aenderung = true;
	}
	if ('name' in d) {
		if (typeof d.name !== 'string') throw new Fachfehler('Name muss Text sein.');
		const sauber = name_aufraeumen(d.name.trim());
		if (!sauber || sauber.length > 120) throw new Fachfehler('Ungültiger Name.');
		const lm = await lebensmittel_finden(sauber, aenderungen.einheit ?? vorhanden.einheit);
		aenderungen.lebensmittelId = lm.id;
		aenderungen.freitext = null;
		hat_aenderung = true;
	}

	if (hat_aenderung) await db.update(einkaufsposten).set(aenderungen).where(eq(einkaufsposten.id, id));

	let umgeschaltet = false;
	if ('erledigt' in d) {
		if (typeof d.erledigt !== 'boolean') throw new Fachfehler('„erledigt“ muss ein Wahrheitswert sein.');
		umgeschaltet = Boolean((await posten_umschalten(id, benutzerId, d.erledigt))?.geaendert);
	}
	if (!hat_aenderung && !('erledigt' in d)) throw new Fachfehler('Keine gültigen Felder zum Ändern angegeben.');
	// `posten_umschalten` ruft bei Zustandswechsel bereits `liste_geaendert()`.
	if (hat_aenderung && !umgeschaltet) liste_geaendert();
	return { posten: await listenposten_lesen(id) };
}

/** Löscht einen Posten und gibt die Zeile zurück, damit Rückgängig sie wieder anlegen kann. */
export async function posten_loeschen(id: string) {
	const geloescht = await db.delete(einkaufsposten).where(eq(einkaufsposten.id, id)).returning();
	if (geloescht.length > 0) liste_geaendert();
	return geloescht;
}

/** Räumt alles Abgehakte weg und gibt die Zeilen zurück, mit `gesehen` nur davon. Die Kaufgeschichte bleibt. */
export async function liste_aufraeumen(gesehen?: string[]) {
	const geloescht = await db.delete(einkaufsposten).where(and(eq(einkaufsposten.erledigt, true), gesehen ? inArray(einkaufsposten.id, gesehen) : undefined)).returning();
	if (geloescht.length > 0) liste_geaendert();
	return geloescht;
}

/* ------------------------------------------------------------------ */
/* Was ein Schlüssel nur für die Liste sieht und tut: `/api/liste` und */
/* die Befehle `liste.*` im Bereich `liste`                            */
/* ------------------------------------------------------------------ */

/** Offene Posten mit Name, Menge und Laden, in Ladenreihenfolge. Keine Ids, Notizen, Zeiten und nichts Abgehaktes. */
export async function liste_kurz(wunsch?: string | null) {
	const { offen: alle } = await liste_lesen();
	const { offen } = wunsch ? await liste_lesen(wunsch) : { offen: alle };
	const laden = laden_von(wunsch) ?? null;
	return {
		laden,
		offen: offen.map((p) => ({ name: p.name, menge: p.menge_text, laden: p.laden })),
		anderswo: alle.length - offen.length,
		text: liste_sagen(
			offen.map((p) => p.name),
			laden?.name
		)
	};
}

/** „Milch, Butter und 2 l Sahne“: Was schon offen draufsteht, kommt nicht doppelt dazu. */
export async function aufzaehlung_eintragen(eingabe: string, benutzerId: string | undefined) {
	const eingetragen: string[] = [];
	const schon_drauf: string[] = [];
	let geaendert = false;
	for (const teil of aufzaehlung_trennen(eingabe)) {
		if (teil.length > 200) continue;
		const r = await posten_eintragen(teil, benutzerId, { doppelt: false });
		if (!r) continue;
		(r.schon_drauf ? schon_drauf : eingetragen).push(r.name);
		geaendert ||= !r.schon_drauf || r.laden !== null;
	}
	if (geaendert) liste_geaendert();
	return { eingetragen, schon_drauf, text: eingetragen_sagen(eingetragen, schon_drauf) };
}
