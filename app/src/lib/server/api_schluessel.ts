/**
 * Schlüssel für Kurzbefehle und Sprachassistenten (2026-12-04).
 *
 * „Hey Siri, Styr: Milch“ oder ein Home-Assistant-Satz sollen ohne
 * Anmeldung eintragen können – ein Kurzbefehl hat keine
 * Sitzung. Er schickt stattdessen `Authorization: Bearer styr_…`.
 *
 * - **Je Person.** Der Posten weiß, von wem er kommt, und wer Styr
 *   verlässt, nimmt seine Schlüssel mit (Fremdschlüssel mit cascade).
 * - **Nur der Hash liegt in der Datenbank** (SHA-256 reicht bei 192 Bit
 *   Zufall, ein langsamer Hash wie bei Passwörtern bringt hier nichts).
 *   Im Klartext erscheint der Schlüssel genau einmal, beim Anlegen.
 * - **Nur für `/api/`.** Mit einem Schlüssel kommt man an keine Seite,
 *   nur an die schmale Schnittstelle (hooks.server.ts).
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, inArray, or, type SQL } from 'drizzle-orm';
import { db } from './db';
import { apiSchluessel, benutzer, verbindung, type Benutzer } from './db/schema';
import { alle_stroeme_schliessen } from './live';
import { ist_uuid } from '#lib/uuid';

const VORSATZ = 'styr_';
const MUSTER = /^styr_[A-Za-z0-9_-]{32}$/;

const hash = (klartext: string) => createHash('sha256').update(klartext).digest('hex');

/** Höchstens so viele je Person – mehr braucht kein Haushalt. */
export const HOECHSTENS = 10;

/**
 * Geltungsbereiche für API-Schlüssel:
 * - `liste`: nur `/api/liste` (Kurzbefehle, Sprachassistenten). Bestehende Schlüssel.
 * - `haushalt`: zusätzlich vollständige `/api/v1/` (Home-Assistant-Integration).
 */
export const API_BEREICHE = ['liste', 'haushalt'] as const;
export type ApiBereich = (typeof API_BEREICHE)[number];

export const ist_api_bereich = (wert: unknown): wert is ApiBereich =>
	wert === 'liste' || wert === 'haushalt';

export async function schluessel_anlegen(benutzerId: string, name: string, bereich: ApiBereich = 'liste') {
	const klartext = VORSATZ + randomBytes(24).toString('base64url');
	const [zeile] = await db
		.insert(apiSchluessel)
		.values({ benutzerId, system: false, name, hash: hash(klartext), anfang: klartext.slice(0, 9), bereich })
		.returning({ id: apiSchluessel.id });
	return { id: zeile.id, klartext, bereich };
}

/**
 * Legt einen System-/Integrationsschlüssel ohne zugeordnete Person an
 * (`benutzer_id = null`, `system = true`), z. B. für die Home-Assistant-App.
 * Blockiert keine Ersteinrichtung (`benutzer` bleibt leer). `ueber` ist der
 * Schlüssel, gegen den er im Verbund eingetauscht wurde: Endet der, endet
 * auch dieser.
 */
export async function system_schluessel_anlegen(name: string, bereich: ApiBereich = 'haushalt', ueber: string | null = null) {
	const klartext = VORSATZ + randomBytes(24).toString('base64url');
	const [zeile] = await db
		.insert(apiSchluessel)
		.values({ benutzerId: null, system: true, name, hash: hash(klartext), anfang: klartext.slice(0, 9), bereich, ueberId: ueber })
		.returning({ id: apiSchluessel.id });
	return { id: zeile.id, klartext, bereich };
}

export async function schluessel_von(benutzerId: string) {
	return db
		.select({
			id: apiSchluessel.id,
			name: apiSchluessel.name,
			anfang: apiSchluessel.anfang,
			bereich: apiSchluessel.bereich,
			angelegtAm: apiSchluessel.angelegtAm,
			zuletztBenutztAm: apiSchluessel.zuletztBenutztAm
		})
		.from(apiSchluessel)
		.where(and(eq(apiSchluessel.benutzerId, benutzerId), eq(apiSchluessel.system, false)))
		.orderBy(desc(apiSchluessel.angelegtAm));
}

/** Alle System-/Integrationsschlüssel des Haushalts (z. B. Home Assistant App). */
export async function system_schluessel_liste() {
	return db
		.select({
			id: apiSchluessel.id,
			name: apiSchluessel.name,
			anfang: apiSchluessel.anfang,
			bereich: apiSchluessel.bereich,
			angelegtAm: apiSchluessel.angelegtAm,
			zuletztBenutztAm: apiSchluessel.zuletztBenutztAm
		})
		.from(apiSchluessel)
		.where(eq(apiSchluessel.system, true))
		.orderBy(desc(apiSchluessel.angelegtAm));
}

/**
 * Löscht Schlüssel samt denen, die darüber eingetauscht wurden (die nimmt
 * die Datenbank mit). Kam Pleje damit herein, kennt es Styr danach nicht
 * mehr, und die Verbindung zeigt das auch. Gibt zurück, wie viele es waren.
 */
export async function schluessel_loeschen(welche: SQL | undefined, tx: Pick<typeof db, 'select' | 'update' | 'delete'> = db): Promise<number> {
	const ids = (await tx.select({ id: apiSchluessel.id }).from(apiSchluessel).where(welche)).map((s) => s.id);
	if (!ids.length) return 0;
	const alle = (await tx.select({ id: apiSchluessel.id }).from(apiSchluessel).where(or(inArray(apiSchluessel.id, ids), inArray(apiSchluessel.ueberId, ids)))).map((s) => s.id);
	await tx.update(verbindung).set({ gegenseitig: false, schluesselId: null }).where(inArray(verbindung.schluesselId, alle));
	await tx.delete(apiSchluessel).where(inArray(apiSchluessel.id, ids));
	return ids.length;
}

/** Löscht einen eigenen Schlüssel oder einen Systemschlüssel des Haushalts. Gibt zurück, ob es einen gab. */
export async function schluessel_widerrufen(id: string, benutzerId: string): Promise<boolean> {
	if (!ist_uuid(id)) return false;
	const weg = await schluessel_loeschen(and(eq(apiSchluessel.id, id), or(eq(apiSchluessel.benutzerId, benutzerId), eq(apiSchluessel.system, true))));
	if (weg) alle_stroeme_schliessen();
	return weg > 0;
}

/** Über welchen Schlüssel dieser eingetauscht wurde, `null` ohne. */
export async function herkunft_von(id: string): Promise<string | null> {
	return (await db.select({ ueber: apiSchluessel.ueberId }).from(apiSchluessel).where(eq(apiSchluessel.id, id)))[0]?.ueber ?? null;
}

export type SchluesselTreffer = {
	id: string;
	name: string;
	system: boolean;
	benutzer: Benutzer | null;
	bereich: ApiBereich;
};

/**
 * Prüft den Schlüssel und liefert Benutzer (oder `null` bei Systemschlüssel)
 * samt Geltungsbereich (`liste` oder `haushalt`).
 * Vermerkt nebenbei, wann er zuletzt benutzt wurde – höchstens einmal je Minute.
 */
export async function schluessel_aufloesen(klartext: string): Promise<SchluesselTreffer | null> {
	if (!MUSTER.test(klartext)) return null;
	const [treffer] = await db
		.select({ schluessel: apiSchluessel, benutzer })
		.from(apiSchluessel)
		.leftJoin(benutzer, eq(apiSchluessel.benutzerId, benutzer.id))
		.where(eq(apiSchluessel.hash, hash(klartext)))
		.limit(1);
	if (!treffer) return null;
	if (!treffer.schluessel.system && !treffer.benutzer) return null;
	if (treffer.benutzer?.entferntAm) return null;

	const zuletzt = treffer.schluessel.zuletztBenutztAm?.getTime() ?? 0;
	if (Date.now() - zuletzt > 60_000) {
		await db
			.update(apiSchluessel)
			.set({ zuletztBenutztAm: new Date() })
			.where(eq(apiSchluessel.id, treffer.schluessel.id));
	}
	const bereich: ApiBereich = ist_api_bereich(treffer.schluessel.bereich) ? treffer.schluessel.bereich : 'liste';
	return {
		id: treffer.schluessel.id,
		name: treffer.schluessel.name,
		system: treffer.schluessel.system,
		benutzer: treffer.benutzer,
		bereich
	};
}

/**
 * Wem gehört dieser Schlüssel? `null`, wenn er nicht (mehr) gilt oder ein Systemschlüssel ist.
 */
export async function schluessel_pruefen(klartext: string): Promise<Benutzer | null> {
	return (await schluessel_aufloesen(klartext))?.benutzer ?? null;
}
