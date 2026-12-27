/**
 * Umzug der Rezepte vom freien Text in Schritte (2026-12-23), einmal je
 * Rezept beim Start (hooks.server.ts, `init`), nach den Migrationen.
 *
 * Umgezogen wird, was noch eine `anleitung` hat. Jedes Rezept in einer
 * Transaktion mit gesperrter Zeile: Starten zwei Prozesse zugleich,
 * wartet der zweite und findet nichts mehr zu tun. Bricht es ab, steht
 * das Rezept da wie vorher, und der nächste Start versucht es wieder.
 *
 * **Es geht nichts verloren.** Der alte Text, die Reihenfolge der
 * Zutaten und die Stellen der Fotos stehen danach in der ersten Fassung.
 * Zutaten, die kein Satz nennt, bleiben Zutaten ohne Schritt. Ein Foto,
 * zu dem es keinen Schritt gibt, bleibt liegen und steht im Log.
 */
import { and, asc, eq, isNotNull, ne, sql } from 'drizzle-orm';
import { anleitung_lesen } from '#lib/anleitung';
import type { Rezeptdokument } from '#lib/rezept_dokument';
import { LESART } from '#lib/schritt_details';
import { db } from './db';
import { rezept, rezeptFassung, rezeptSchrittBild } from './db/schema';
import { dokument_lesen, zeilen_schreiben } from './rezept_dokument';
import { fuers_log } from './log';

async function umziehen(id: string): Promise<{ fotos_ohne: string[] } | null> {
	return db.transaction(async (tx) => {
		const [r] = await tx
			.select({ anleitung: rezept.anleitung })
			.from(rezept)
			.where(and(eq(rezept.id, id), isNotNull(rezept.anleitung)))
			.for('update');
		if (!r) return null;
		const stand = (await dokument_lesen(id, tx))!;
		const fotos = await tx
			.select({ id: rezeptSchrittBild.id, nr: rezeptSchrittBild.nr, schritt_text: rezeptSchrittBild.schrittText })
			.from(rezeptSchrittBild)
			// Das Titelbild gehört zu keinem Schritt.
			.where(and(eq(rezeptSchrittBild.rezeptId, id), stand.dokument.bildId ? ne(rezeptSchrittBild.id, stand.dokument.bildId) : undefined))
			.orderBy(asc(rezeptSchrittBild.nr), asc(rezeptSchrittBild.angelegtAm));

		const { schritte, zutaten, fotos_ohne } = anleitung_lesen(r.anleitung, stand.dokument.zutaten, fotos);
		// Stehen schon Schritte da, kommt der Text dahinter.
		const dokument: Rezeptdokument = { ...stand.dokument, schritte: [...stand.dokument.schritte, ...schritte], zutaten };

		const [{ nr }] = await tx
			.select({ nr: sql<number>`coalesce(max(${rezeptFassung.nr}), 0)::int + 1` })
			.from(rezeptFassung)
			.where(eq(rezeptFassung.rezeptId, id));
		await tx.insert(rezeptFassung).values({
			rezeptId: id,
			nr,
			name: 'Vor der Umstellung',
			anlass: 'bearbeitet',
			inhalt: {
				...dokument,
				lesart: LESART,
				vor_dem_umzug: { anleitung: r.anleitung!, zutaten: stand.dokument.zutaten.map((z) => z.id), fotos }
			},
			angelegtAm: stand.geaendertAm
		});
		await zeilen_schreiben(tx, id, dokument);
		for (const s of schritte)
			if (s.bildId) await tx.update(rezeptSchrittBild).set({ nr: null, schrittText: null }).where(eq(rezeptSchrittBild.id, s.bildId));
		// `geaendert_am` bleibt: Das Rezept ist dasselbe, der Kalender soll nichts melden.
		await tx.update(rezept).set({ anleitung: null, lesart: LESART, geaendertAm: stand.geaendertAm }).where(eq(rezept.id, id));
		return { fotos_ohne: fotos_ohne.map((f) => f.id) };
	});
}

/** Zieht alle um, die noch freien Text haben. Gibt zurück, wie viele es waren. */
export async function rezepte_umziehen(): Promise<number> {
	const offen = await db.select({ id: rezept.id }).from(rezept).where(isNotNull(rezept.anleitung));
	let fertig = 0;
	for (const { id } of offen) {
		try {
			const e = await umziehen(id);
			if (!e) continue;
			fertig++;
			if (e.fotos_ohne.length > 0)
				console.warn(`[rezepte] ${id}: Zu ${e.fotos_ohne.length} Schrittfoto(s) fand sich kein Schritt, sie bleiben gespeichert: ${e.fotos_ohne.join(', ')}`);
		} catch (f) {
			console.error(`[rezepte] ${id}: Umzug in Schritte gescheitert, nächster Versuch beim nächsten Start:`, fuers_log(f));
		}
	}
	if (fertig > 0) console.log(`[rezepte] ${fertig} Rezept(e) in Schritte umgezogen.`);
	return fertig;
}
