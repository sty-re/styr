/**
 * Die Fotos der Rezepte, Titelbild und Schritte. Hochgeladen wird erst das
 * Foto, danach nennt das Rezeptdokument seine Id
 * (lib/server/rezept_dokument.ts).
 */
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import { db } from './db';
import { rezept, rezeptSchrittBild } from './db/schema';
import type { Abfrage } from './vorrat';

export const SCHRITTBILD_HOECHSTGROESSE = 3 * 1024 * 1024;
/** So lange darf ein Foto ohne Schritt liegen: noch nicht gesichert, oder gerade entfernt und gleich zurückgeholt. */
const FRIST_MS = 24 * 3_600_000;

/**
 * Legt ein Foto für dieses Rezept ab. null, wenn es das Rezept nicht
 * (mehr) gibt. Der Editor vergibt die Id selbst: Kommt dasselbe Foto nach
 * einer Lücke im Netz noch einmal, ist es schon da. Eine Id, die zu einem
 * anderen Rezept gehört, gibt ebenfalls null.
 */
export async function schrittbild_speichern(
	rezeptId: string,
	daten: Uint8Array,
	typ: string,
	id: string = crypto.randomUUID()
): Promise<string | null> {
	const [r] = await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, rezeptId));
	if (!r) return null;
	await db.insert(rezeptSchrittBild).values({ id, rezeptId, daten, typ, groesse: daten.byteLength }).onConflictDoNothing();
	const [da] = await db
		.select({ id: rezeptSchrittBild.id })
		.from(rezeptSchrittBild)
		.where(and(eq(rezeptSchrittBild.id, id), eq(rezeptSchrittBild.rezeptId, rezeptId)));
	return da?.id ?? null;
}

/**
 * Löscht Fotos dieses Rezepts, die weder das Rezept noch eine Fassung
 * nennt. Nie eins, das der Umzug nicht zuordnen konnte (`nr`).
 */
export async function fotos_aufraeumen(rezeptId: string, q: Abfrage = db, jetzt = Date.now()): Promise<number> {
	const weg = await q
		.delete(rezeptSchrittBild)
		.where(
			and(
				eq(rezeptSchrittBild.rezeptId, rezeptId),
				isNull(rezeptSchrittBild.nr),
				lt(rezeptSchrittBild.angelegtAm, new Date(jetzt - FRIST_MS)),
				sql`not exists (select 1 from rezept r where r.bild_id = ${rezeptSchrittBild.id})`,
				sql`not exists (select 1 from rezept_schritt s where s.bild_id = ${rezeptSchrittBild.id})`,
				sql`not exists (
					select 1 from rezept_fassung f
					where f.rezept_id = ${rezeptId}::uuid and strpos(f.inhalt::text, ${rezeptSchrittBild.id}::text) > 0
				)`
			)
		)
		.returning({ id: rezeptSchrittBild.id });
	return weg.length;
}

/** Ein Schrittfoto mit seinen Bytes, oder `null`. */
export async function schrittbild_lesen(rezeptId: string, id: string) {
	const [bild] = await db
		.select({ daten: rezeptSchrittBild.daten, typ: rezeptSchrittBild.typ, groesse: rezeptSchrittBild.groesse })
		.from(rezeptSchrittBild)
		.where(and(eq(rezeptSchrittBild.id, id), eq(rezeptSchrittBild.rezeptId, rezeptId)))
		.limit(1);
	return bild ?? null;
}
