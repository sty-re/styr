/**
 * Bogen „Ohne Strichcode“ (2026-12-07): alle Hauscodes zum Ausdrucken.
 * Hauscodes sind `produkt`-Zeilen mit `STRH…` statt einer GTIN, siehe
 * `HAUSCODE` in lib/scan.ts und `hauscode_anlegen()` in lib/server/codes.ts.
 */
import { asc, eq, like } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { lebensmittel, produkt } from '#lib/server/db/schema';

export const load: PageServerLoad = async () => ({
	codes: await db
		.select({
			id: produkt.id,
			code: produkt.code,
			name: lebensmittel.name,
			bezeichnung: produkt.bezeichnung,
			menge: produkt.menge,
			einheit: produkt.einheit
		})
		.from(produkt)
		.innerJoin(lebensmittel, eq(produkt.lebensmittelId, lebensmittel.id))
		.where(like(produkt.code, 'STRH%'))
		.orderBy(asc(lebensmittel.name), asc(produkt.menge))
});
