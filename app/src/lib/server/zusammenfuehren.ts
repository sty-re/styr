/**
 * Lebensmittel umbenennen und zusammenführen (2026-12-06).
 *
 * Anlass: Beim Kamera-Scan entstanden „1 Liter“ (Coca-Cola) und
 * „Kartoffelknödel“ (in Wahrheit Semmelknödel). Beheben ging nur per
 * SQL. Hier steht der eine Weg dafür – nicht in einer Seite nachbauen.
 *
 * - `lebensmittel_umbenennen()` ändert den Namen. Gibt es ihn schon,
 *   ändert es nichts und sagt, welches Lebensmittel so heißt; die Seite
 *   fragt dann, ob zusammengeführt werden soll.
 * - `lebensmittel_zusammenfuehren()` hängt alles von der Quelle ans
 *   Ziel und löscht die Quelle. Ohne Rückgängig, deshalb fragt die
 *   Oberfläche vorher.
 * - `waise_entfernen()` löscht ein Lebensmittel, an dem nichts mehr
 *   hängt. Nur nach dem Umhängen oder Löschen eines Codes aufrufen:
 *   Waisen aus der Einkaufsliste sind gewollter Wortschatz für die
 *   Vorschläge beim Tippen.
 */
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from './db';
import { bon_sperren, ins_lot } from './bon_zeilen';
import { Fachfehler } from './fehler';
import { bonName, bonZeile, einkaufsposten, kauf, lebensmittel, produkt, rezept, rezeptZutat, vorrat, vorratBuchung } from './db/schema';
import { name_aufraeumen } from '#lib/eingabe';
import { gleiche_einheit } from '#lib/menge';
import { namensvarianten } from '#lib/mehrzahl';
import { melden } from './live';
import { wissen_vergessen } from './aufnahme_wissen';
import { buchen, vorrat_geaendert, type Abfrage } from './vorrat';
import { angleichen, chargen_laden, chargen_lesen, merkmale_von } from './chargen';
import { lebensmittel_in_fassungen_ersetzen } from './rezept_dokument';

export class UmbenennFehler extends Fachfehler {}

export type Umbenannt =
	| { art: 'umbenannt'; id: string; name: string }
	/** Den Namen trägt schon ein anderes Lebensmittel. Nichts geändert. */
	| { art: 'gibt_es'; ziel: { id: string; name: string } };

/** Ein anderes Lebensmittel mit diesem Namen, ohne Groß/klein, auch in Ein- oder Mehrzahl. */
async function namensgleich(name: string, ausser: string, q: Abfrage) {
	const formen = [name.toLowerCase(), ...namensvarianten(name)];
	const [l] = await q
		.select({ id: lebensmittel.id, name: lebensmittel.name })
		.from(lebensmittel)
		.where(and(inArray(sql`lower(${lebensmittel.name})`, formen), ne(lebensmittel.id, ausser)))
		.orderBy(sql`lower(${lebensmittel.name}) = ${name.toLowerCase()} desc`, lebensmittel.angelegtAm)
		.limit(1);
	return l ?? null;
}

export async function lebensmittel_umbenennen(id: string, roh: string): Promise<Umbenannt> {
	const name = name_aufraeumen(roh.replace(/\s+/g, ' '));
	if (!name) throw new UmbenennFehler('Bitte einen Namen eintragen.');
	if (name.length > 80) throw new UmbenennFehler('Der Name ist zu lang.');

	const [l] = await db.select({ id: lebensmittel.id, name: lebensmittel.name }).from(lebensmittel).where(eq(lebensmittel.id, id));
	if (!l) throw new UmbenennFehler('Dieses Lebensmittel gibt es nicht mehr.');
	if (l.name === name) return { art: 'umbenannt', id, name };

	const andere = await namensgleich(name, id, db);
	if (andere) return { art: 'gibt_es', ziel: andere };

	await db.update(lebensmittel).set({ name }).where(eq(lebensmittel.id, id));
	// Die Einkaufsliste und ihr Spiegel in Home Assistant zeigen den Namen.
	vorrat_geaendert(true);
	wissen_vergessen();
	return { art: 'umbenannt', id, name };
}


/**
 * Eine Vorratszeile geht in einer anderen derselben Ware auf: Packungen,
 * Journal und was am Ziel noch fehlt. Beide Zeilen hält der Aufrufer fest.
 */
async function zeile_ueberfuehren(tx: Abfrage, q: typeof vorrat.$inferSelect, z: Pick<typeof vorrat.$inferSelect, 'id' | 'mindestmenge' | 'notiz'>, benutzerId: string | null): Promise<void> {
	// Je Charge eine Buchung mit ihren Merkmalen (styr-intern #80): Gleiche Chargen
	// werden eine, das früheste Datum führt `buchen()` an der Zeile nach.
	await angleichen(tx, q);
	for (const c of await chargen_laden(tx, q.id)) {
		if (!(c.menge > 0)) continue;
		const r = await buchen({ vorratId: z.id, menge: c.menge, quelle: 'umzug', benutzerId, charge: merkmale_von(c) }, tx);
		// Die Buchungen, mit denen es einmal kam, ziehen mit um. Gälte diese auch, ließe sich dieselbe Ware zweimal zurücknehmen.
		if (r.art === 'gebucht') await tx.update(vorratBuchung).set({ zurueckgenommenAm: new Date() }).where(eq(vorratBuchung.id, r.buchung.id));
		// Das Journal kennt die Packung unter ihrer alten Kennung. Wer eine Buchung zurücknimmt, soll dieselbe treffen und nicht die mit Datum daneben.
		const [neu] = (r.art === 'gebucht' && chargen_lesen(r.buchung.chargen)) || [];
		if (neu) await tx.update(vorratBuchung).set({ chargen: sql`replace(${vorratBuchung.chargen}::text, ${c.id}::text, ${neu.chargeId}::text)::jsonb` }).where(eq(vorratBuchung.vorratId, q.id));
	}
	await tx
		.update(vorrat)
		.set({
			mindestmenge: z.mindestmenge ?? q.mindestmenge,
			notiz: z.notiz ?? q.notiz
		})
		.where(eq(vorrat.id, z.id));
	// Was früher dort gebucht wurde, lässt sich danach hier zurücknehmen.
	await tx.update(vorratBuchung).set({ vorratId: z.id, zeileAngelegt: false }).where(eq(vorratBuchung.vorratId, q.id));
	await tx.delete(vorrat).where(eq(vorrat.id, q.id));
}

/**
 * Steht dieselbe Ware jetzt zweimal am selben Ort, in derselben Einheit, wird
 * es eine Zeile: nach dem Umstellen, wenn ein Lagerort wegfällt, nach
 * „Rückgängig“. Zusammenführen lehnt dasselbe Lebensmittel ab, von Hand bekäme
 * es niemand mehr zusammen. Was in der Zeile steht, geht vor. Vorher
 * `lebensmittel_sperren()`.
 */
export async function doppelte_zeilen_zusammenlegen(tx: Abfrage, vorratId: string, benutzerId: string | null): Promise<void> {
	const [diese] = await tx.select().from(vorrat).where(eq(vorrat.id, vorratId)).for('update');
	if (!diese) return;
	const andere = await tx.select().from(vorrat).where(and(eq(vorrat.lebensmittelId, diese.lebensmittelId), ne(vorrat.id, diese.id))).orderBy(vorrat.id).for('update');
	for (const q of andere) if ((q.ort ?? null) === (diese.ort ?? null) && gleiche_einheit(q.einheit, diese.einheit)) await zeile_ueberfuehren(tx, q, diese, benutzerId);
}

/**
 * Alles von `quelleId` an `zielId` hängen und die Quelle löschen. Das
 * Ziel behält Name, Kategorie, Laden und Standardeinheit.
 */
export async function lebensmittel_zusammenfuehren(quelleId: string, zielId: string, benutzerId: string | null): Promise<{ name: string }> {
	if (quelleId === zielId) throw new UmbenennFehler('Das ist dasselbe Lebensmittel.');
	const ergebnis = await db.transaction(async (tx) => {
		await bon_sperren(tx);
		const beide = await tx
			.select({ id: lebensmittel.id, name: lebensmittel.name })
			.from(lebensmittel)
			.where(inArray(lebensmittel.id, [quelleId, zielId]))
			.for('update');
		const ziel = beide.find((l) => l.id === zielId);
		if (!ziel || !beide.some((l) => l.id === quelleId)) throw new UmbenennFehler('Eins der beiden gibt es nicht mehr.');

		// Vorrat: Zeilen mit gleichem Ort und gleicher Einheit zusammenlegen, den Rest umhängen.
		const zeilen_ziel = await tx.select().from(vorrat).where(eq(vorrat.lebensmittelId, zielId)).for('update');
		const zeilen_quelle = await tx.select().from(vorrat).where(eq(vorrat.lebensmittelId, quelleId)).for('update');
		for (const q of zeilen_quelle) {
			const z = zeilen_ziel.find((z) => (z.ort ?? null) === (q.ort ?? null) && gleiche_einheit(z.einheit, q.einheit));
			if (!z) {
				await tx.update(vorrat).set({ lebensmittelId: zielId }).where(eq(vorrat.id, q.id));
				continue;
			}
			await zeile_ueberfuehren(tx, q, z, benutzerId);
		}

		// Einkaufsliste: höchstens ein offener Posten je Lebensmittel.
		const [offen_ziel] = await tx
			.select({ id: einkaufsposten.id })
			.from(einkaufsposten)
			.where(and(eq(einkaufsposten.lebensmittelId, zielId), eq(einkaufsposten.erledigt, false)))
			.limit(1);
		if (offen_ziel) {
			await tx.delete(einkaufsposten).where(and(eq(einkaufsposten.lebensmittelId, quelleId), eq(einkaufsposten.erledigt, false)));
		}
		await tx.update(einkaufsposten).set({ lebensmittelId: zielId }).where(eq(einkaufsposten.lebensmittelId, quelleId));

		await tx.update(produkt).set({ lebensmittelId: zielId }).where(eq(produkt.lebensmittelId, quelleId));
		await tx.update(bonName).set({ lebensmittelId: zielId }).where(eq(bonName.lebensmittelId, quelleId));
		await tx.update(bonName).set({ vorher: sql`jsonb_set(${bonName.vorher}, '{name,lebensmittelId}', to_jsonb(${zielId}::text))` }).where(sql`${bonName.vorher} #>> '{name,lebensmittelId}' = ${quelleId}`);
		// Neue Version: Ein Editor, der das Rezept offen hat, sicherte sonst die alte Zuordnung zurück.
		const rezepte = tx.select({ id: rezeptZutat.rezeptId }).from(rezeptZutat).where(eq(rezeptZutat.lebensmittelId, quelleId));
		await tx
			.update(rezept)
			.set({ version: sql`${rezept.version} + 1` })
			.where(inArray(rezept.id, rezepte));
		await tx.update(rezeptZutat).set({ lebensmittelId: zielId }).where(eq(rezeptZutat.lebensmittelId, quelleId));
		await lebensmittel_in_fassungen_ersetzen(quelleId, zielId, tx);
		await tx.update(kauf).set({ lebensmittelId: zielId }).where(eq(kauf.lebensmittelId, quelleId));
		await tx.update(vorratBuchung).set({ lebensmittelId: zielId }).where(eq(vorratBuchung.lebensmittelId, quelleId));
		await tx.update(bonZeile).set({ lebensmittelId: zielId }).where(eq(bonZeile.lebensmittelId, quelleId));
		// Posten, die beim Einräumen von der Liste gingen: Nimmt es jemand zurück, gehören sie zum Ziel.
		const umhaengen = (spalte: typeof kauf.postenZurueck | typeof vorratBuchung.postenZurueck) => sql`jsonb_set(${spalte}, '{lebensmittelId}', to_jsonb(${zielId}::text))`;
		await tx.update(kauf).set({ postenZurueck: umhaengen(kauf.postenZurueck) }).where(sql`${kauf.postenZurueck}->>'lebensmittelId' = ${quelleId}`);
		await tx.update(vorratBuchung).set({ postenZurueck: umhaengen(vorratBuchung.postenZurueck) }).where(sql`${vorratBuchung.postenZurueck}->>'lebensmittelId' = ${quelleId}`);

		// Eben als „H-Milch“ vom Bon und als „Milch“ gescannt: Jetzt ist es dieselbe Ware.
		await ins_lot(tx, zielId, [new Date()]);

		await tx.delete(lebensmittel).where(eq(lebensmittel.id, quelleId));
		return { name: ziel.name };
	});
	vorrat_geaendert(true);
	wissen_vergessen();
	melden('rezepte');
	return ergebnis;
}

/**
 * Löscht das Lebensmittel, wenn nichts mehr daran hängt. Zurückgenommene
 * Buchungen zählen nicht: Nach „Code gehört zu etwas anderem“ bleibt vom
 * falschen Lebensmittel nur die zurückgenommene Buchung übrig, und die
 * soll es nicht am Leben halten. Gibt zurück, ob es weg ist.
 */
export async function waise_entfernen(id: string | null, q: Abfrage = db): Promise<boolean> {
	if (!id) return false;
	const pruefungen = [
		q.select({ x: vorrat.id }).from(vorrat).where(eq(vorrat.lebensmittelId, id)).limit(1),
		q.select({ x: einkaufsposten.id }).from(einkaufsposten).where(eq(einkaufsposten.lebensmittelId, id)).limit(1),
		q.select({ x: rezeptZutat.id }).from(rezeptZutat).where(eq(rezeptZutat.lebensmittelId, id)).limit(1),
		q.select({ x: produkt.id }).from(produkt).where(eq(produkt.lebensmittelId, id)).limit(1),
		q.select({ x: bonName.id }).from(bonName).where(eq(bonName.lebensmittelId, id)).limit(1),
		q.select({ x: kauf.id }).from(kauf).where(eq(kauf.lebensmittelId, id)).limit(1),
		q
			.select({ x: vorratBuchung.id })
			.from(vorratBuchung)
			.where(and(eq(vorratBuchung.lebensmittelId, id), isNull(vorratBuchung.zurueckgenommenAm)))
			.limit(1)
	];
	for (const p of pruefungen) if ((await p).length > 0) return false;
	const weg = await q.delete(lebensmittel).where(eq(lebensmittel.id, id)).returning({ id: lebensmittel.id });
	return weg.length > 0;
}
