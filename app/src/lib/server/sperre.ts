/**
 * Nachsehen und Anlegen ohne Wettlauf (2026-12-27). Wer etwas auf die Liste
 * oder in den Vorrat setzt, sieht erst nach, ob es dort schon steht. Taten das
 * zwei im selben Moment, fand keiner etwas, und es stand zweimal da. Deshalb
 * hält der Erste das Lebensmittel fest, bis er fertig ist.
 *
 * Reihenfolge der Sperren, überall dieselbe, sonst warten zwei aufeinander:
 * `bon_sperren()`, Lebensmittel nach Id, dann Vorratszeilen.
 */
import { asc, inArray } from 'drizzle-orm';
import { db } from './db';
import { lebensmittel } from './db/schema';
import { Fachfehler } from './fehler';
import { lebensmittel_finden } from './lebensmittel';
import type { Abfrage } from './vorrat';

/**
 * Nur in einer Transaktion sinnvoll. `no key update` hält niemanden auf, der
 * bloß auf das Lebensmittel verweist. Gibt zurück, welche es noch gibt.
 */
export async function lebensmittel_sperren(tx: Abfrage, ids: string[]): Promise<Set<string>> {
	if (ids.length === 0) return new Set();
	const da = await tx
		.select({ id: lebensmittel.id })
		.from(lebensmittel)
		.where(inArray(lebensmittel.id, [...new Set(ids)]))
		.orderBy(asc(lebensmittel.id))
		.for('no key update');
	return new Set(da.map((l) => l.id));
}

/**
 * Sucht ein Lebensmittel am Namen, hält es fest und tut damit etwas. Legt es
 * gerade jemand mit einem anderen zusammen, ist das gefundene danach weg, und
 * was daran hinge, scheiterte: Dann noch einmal von vorn (2026-12-27).
 */
export async function mit_lebensmittel<T>(
	name: string,
	einheit: string | null,
	tun: (l: Awaited<ReturnType<typeof lebensmittel_finden>>, tx: Abfrage) => Promise<T>
): Promise<T> {
	for (let versuch = 0; versuch < 5; versuch++) {
		const l = await lebensmittel_finden(name, einheit);
		const r = await db.transaction(async (tx) => ((await lebensmittel_sperren(tx, [l.id])).has(l.id) ? { was: await tun(l, tx) } : null));
		if (r) return r.was;
	}
	throw new Fachfehler('Das ging gerade nicht. Bitte noch einmal versuchen.', 409);
}
