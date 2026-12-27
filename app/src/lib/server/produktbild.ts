/**
 * Produktfotos (2026-12-06).
 *
 * - **Von Open Food Facts:** Beim Nachschlagen eines Codes kommt die
 *   Adresse des Vorderseitenfotos mit (lib/server/open_food_facts.ts),
 *   deutsch, wenn es eins gibt, sonst das Hauptfoto, 400 px. Styr holt
 *   es **einmal** vom Server aus und legt es in `produkt_bild` ab. Die
 *   Geräte im Haus laden es nur bei Styr, nie bei Open Food Facts.
 *   Fotos dort stehen unter CC BY-SA; die Anzeige nennt die Quelle.
 * - **Eigenes Foto:** am iPhone aufgenommen, im Browser verkleinert
 *   (lib/bild.ts), hochgeladen nach /produktbild/[produktId]. Es ersetzt
 *   das von Open Food Facts, umgekehrt nie.
 * - **Nachziehen:** Produkte, die vor den Fotos nachgeschlagen wurden
 *   oder deren Foto nicht zu holen war, holt `produktbilder_nachziehen()`
 *   nach dem Start des Servers nach, unter der Drossel für Open Food
 *   Facts.
 */
import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { db } from './db';
import { produkt, produktBild } from './db/schema';
import { holen } from './abruf';
import { bildtyp } from './bildtyp';
import { Fachfehler } from './fehler';

/** Ein Foto von Open Food Facts hat 400 px und ein paar Dutzend Kilobyte. */
const OFF_HOECHSTENS = 1024 * 1024;
const ZEIT_MS = 2500;
/** Ein eigenes Foto kommt verkleinert an; das ist die Grenze gegen alles andere. */
export const EIGEN_HOECHSTENS = 3 * 1024 * 1024;

/** Was eine Seite über das Foto eines Produkts wissen muss. */
export type ProduktFoto = { id: string; quelle: 'off' | 'eigen' };

/** Nur Bilder von den Bildservern der Open-…-Facts-Familie, nur HTTPS. */
const BILDHOST = /^images\.open(food|products|beauty|petfood)facts\.org$/;

export function bildadresse_pruefen(adresse: unknown): string | null {
	if (typeof adresse !== 'string') return null;
	try {
		const u = new URL(adresse);
		return u.protocol === 'https:' && BILDHOST.test(u.hostname) ? u.href : null;
	} catch {
		return null;
	}
}

type Bildabruf = (url: URL) => Promise<{ daten: Uint8Array; typ: string }>;

const bildabruf_standard = (kennung: string): Bildabruf => (url) =>
	holen(url, OFF_HOECHSTENS, 'image/jpeg,image/webp,image/png', { zeit_ms: ZEIT_MS, kennung });

type Lesen = Pick<typeof db, 'select'>;

/** Fotos zu diesen Produkten: Produkt-Id → Foto. In einer Transaktion deren `tx` mitgeben. */
export async function fotos_von(produktIds: (string | null)[], q: Lesen = db): Promise<Map<string, ProduktFoto>> {
	const ids = [...new Set(produktIds.filter((i): i is string => !!i))];
	if (ids.length === 0) return new Map();
	const zeilen = await q
		.select({ produktId: produktBild.produktId, id: produktBild.id, quelle: produktBild.quelle })
		.from(produktBild)
		.where(inArray(produktBild.produktId, ids));
	return new Map(zeilen.map((z) => [z.produktId, { id: z.id, quelle: z.quelle === 'eigen' ? 'eigen' : 'off' }]));
}

export async function foto_von(produktId: string | null, q: Lesen = db): Promise<ProduktFoto | null> {
	return (await fotos_von([produktId], q)).get(produktId ?? '') ?? null;
}

/** Legt ein Foto ab und ersetzt ein vorhandenes. */
export async function produktbild_speichern(
	produktId: string,
	daten: Uint8Array,
	typ: string,
	quelle: 'off' | 'eigen'
): Promise<ProduktFoto> {
	const neu = { daten, typ, groesse: daten.byteLength, quelle };
	const [b] = await db
		.insert(produktBild)
		.values({ produktId, ...neu })
		.onConflictDoUpdate({
			target: produktBild.produktId,
			// Unter der Id merkt sich der Browser das Foto, ein neues braucht eine neue.
			set: { id: crypto.randomUUID(), ...neu },
			// Hat inzwischen jemand selbst eins aufgenommen, bleibt das.
			...(quelle === 'off' ? { setWhere: ne(produktBild.quelle, 'eigen') } : {})
		})
		.returning({ id: produktBild.id });
	return b ? { id: b.id, quelle } : (await foto_von(produktId))!;
}

/**
 * Holt das Foto von Open Food Facts und legt es ab, wenn es noch kein
 * eigenes gibt. Ohne Adresse: `keins`. Wirft nie.
 */
export async function produktbild_holen(
	produktId: string,
	adresse: string | null,
	kennung: string,
	abruf: Bildabruf = bildabruf_standard(kennung)
): Promise<'gefunden' | 'keins' | 'fehler'> {
	let status: 'gefunden' | 'keins' | 'fehler' = 'keins';
	if (adresse) {
		try {
			const { daten, typ } = await abruf(new URL(adresse));
			const art = bildtyp(typ);
			if (art && daten.byteLength > 0) {
				const [eigen] = await db
					.select({ id: produktBild.id })
					.from(produktBild)
					.where(and(eq(produktBild.produktId, produktId), eq(produktBild.quelle, 'eigen')));
				if (!eigen) await produktbild_speichern(produktId, daten, art, 'off');
				status = 'gefunden';
			} else status = 'fehler';
		} catch {
			status = 'fehler';
		}
	}
	await db.update(produkt).set({ bildNachschlag: status }).where(eq(produkt.id, produktId));
	return status;
}

/** Produkte mit Namen von Open Food Facts, deren Foto noch fehlt. */
export async function ohne_foto(grenze = 50) {
	return db
		.select({ id: produkt.id, code: produkt.code })
		.from(produkt)
		.leftJoin(produktBild, eq(produktBild.produktId, produkt.id))
		.where(
			and(
				eq(produkt.nachschlag, 'gefunden'),
				or(isNull(produkt.bildNachschlag), eq(produkt.bildNachschlag, 'fehler')),
				isNull(produktBild.id)
			)
		)
		.limit(grenze);
}

/** Das Foto eines Produkts mit seinen Bytes, oder `null`. */
export async function produktbild_lesen(produktId: string) {
	const [bild] = await db.select().from(produktBild).where(eq(produktBild.produktId, produktId)).limit(1);
	return bild ?? null;
}

/** Eigenes Foto. Ersetzt ein vorhandenes, auch das von Open Food Facts. */
export async function eigenes_produktbild_setzen(produktId: string, daten: Uint8Array, typ: string): Promise<ProduktFoto> {
	const [da] = await db.select({ id: produkt.id }).from(produkt).where(eq(produkt.id, produktId));
	if (!da) throw new Fachfehler('Dieses Produkt gibt es nicht mehr.', 404);
	return produktbild_speichern(produktId, daten, typ, 'eigen');
}

/** Foto entfernen. Open Food Facts wird danach nicht noch einmal gefragt. */
export async function produktbild_entfernen(produktId: string): Promise<void> {
	await db.delete(produktBild).where(eq(produktBild.produktId, produktId));
	await db.update(produkt).set({ bildNachschlag: 'keins' }).where(eq(produkt.id, produktId));
}
