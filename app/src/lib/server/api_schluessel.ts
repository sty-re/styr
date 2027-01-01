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
 * - **Nur für `/api/` und `/metrics`.** Mit einem Schlüssel kommt man an
 *   keine Seite, nur an die schmale Schnittstelle (hooks.server.ts).
 */
import { STANDARD, type Freigaben } from '#lib/ha_freigaben';
import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, inArray, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { db } from './db';
import { apiSchluessel, benutzer, verbindung, type Benutzer } from './db/schema';
import { Fachfehler } from './fehler';
import { alle_stroeme_schliessen } from './live';
import { KLOPFEN_MS } from '#lib/nachbar';
import { ist_uuid } from '#lib/uuid';

const VORSATZ = 'styr_';
const MUSTER = /^styr_[A-Za-z0-9_-]{32}$/;

const hash = (klartext: string) => createHash('sha256').update(klartext).digest('hex');

/** Die Datenbank selbst oder eine Transaktion darin. */
export type Tx = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete' | 'execute' | '$count'>;

/** Nummer der Advisory-Sperre um den Verbund ("verb"). */
const VERBUND = 0x76657262;

/**
 * Die Verbindung zu Pleje und die Schlüssel dazu ändern sich nur zusammen und
 * nacheinander. Sonst übersieht „Trennen“ ein Pleje, das sich im selben
 * Moment anmeldet, und es behält einen Schlüssel zu einer Verbindung, die es
 * nicht gibt. Die Sperre kommt in der Transaktion zuerst, und bis zu deren
 * Ende fragt niemand Pleje: Sonst wartet einer auf den anderen.
 */
export const verbund_sperren = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(${VERBUND})`);

/** Höchstens so viele je Person – mehr braucht kein Haushalt. */
export const HOECHSTENS = 10;

/**
 * Geltungsbereiche für API-Schlüssel, jeder schließt die davor ein:
 * - `liste`: nur `/api/liste` (Kurzbefehle, Sprachassistenten). Bestehende Schlüssel.
 * - `haushalt`: zusätzlich die Endpunkte unter `/api/v1/` (Home-Assistant-Integration).
 * - `alles`: handelt als die Person, der der Schlüssel gehört, und darf,
 *   was sie in der Oberfläche darf (Befehle, MCP, CLI). Nie für Systemschlüssel.
 *
 * Alle drei allgemeinen Bereiche öffnen `/metrics`. Für Zugänge mit Freigaben
 * gelten nur die Wege aus ha_freigaben.ts.
 */
export const API_BEREICHE = ['liste', 'haushalt', 'alles'] as const;
export type ApiBereich = (typeof API_BEREICHE)[number];
export type SystemBereich = Exclude<ApiBereich, 'alles'>;
/**
 * Dazu zwei, die niemand auswählen kann, weil Styr sie im Verbund selbst ausstellt. Was sie öffnen, steht in hooks.server.ts:
 * - `klopfen`: vom Anklopfen (klopfen.ts). Er taugt nur dazu, sich zu verbinden, und endet nach fünf Minuten.
 * - `kassenbon`: den bekommt Kvit dabei (kvit.ts). Damit räumt es Kassenbons ein, sonst nichts. Für wen er ist, sagt schon der Bereich. In der
 *   Datenbank bleibt `fuer` leer: Eine Fassung von davor räumt sonst seinetwegen die Schlüssel von Pleje weg, wenn man sie zurückspielt.
 */
export type SchluesselBereich = ApiBereich | 'klopfen' | 'kassenbon';

export const ist_api_bereich = (wert: unknown): wert is ApiBereich =>
	(API_BEREICHE as readonly unknown[]).includes(wert);

/** Schließt der Bereich eines Schlüssels den verlangten ein? */
export const bereich_reicht = (hat: SchluesselBereich, braucht: ApiBereich): boolean =>
	ist_api_bereich(hat) && API_BEREICHE.indexOf(hat) >= API_BEREICHE.indexOf(braucht);

/**
 * Ein Schlüssel für eine Person. Entstand er über einen anderen (`ueber`,
 * Befehl `schluessel.anlegen`), endet er auch mit dem: Ein widerrufener
 * Schlüssel hinterlässt keinen Nachfolger.
 */
export async function schluessel_anlegen(benutzerId: string, name: string, bereich: ApiBereich = 'liste', ueber: string | null = null, tx: Tx = db, freigaben?: Freigaben) {
	const klartext = VORSATZ + randomBytes(24).toString('base64url');
	const [zeile] = await tx
		.insert(apiSchluessel)
		.values({ benutzerId, system: false, name, hash: hash(klartext), anfang: klartext.slice(0, 9), bereich, ueberId: ueber, freigaben })
		.returning({ id: apiSchluessel.id });
	return { id: zeile.id, klartext, bereich };
}

/** Wirft, wenn die Person schon so viele Schlüssel hat, wie sie haben darf. */
export async function schluessel_platz(benutzerId: string, tx: Tx = db): Promise<void> {
	const n = await tx.$count(apiSchluessel, and(eq(apiSchluessel.benutzerId, benutzerId), eq(apiSchluessel.system, false)));
	if (n >= HOECHSTENS) {
		throw new Fachfehler(`Mehr als ${HOECHSTENS} Schlüssel braucht es nicht – bitte erst einen widerrufen.`);
	}
}

/**
 * Anlegen auf Wunsch einer Person: prüft Name und Anzahl. Die Zeile der
 * Person ist dabei gesperrt, sonst legten zwei zugleich den elften an oder
 * eine Person, die gerade entfernt wird, noch einen. Der Klartext kommt
 * genau einmal zurück und steht danach nirgends mehr.
 */
export async function schluessel_ausstellen(benutzerId: string, name_roh: string, bereich: ApiBereich, ueber: string | null = null, freigaben?: Freigaben) {
	const name = name_roh.trim() || 'Kurzbefehl';
	if (name.length > 60) throw new Fachfehler('Der Name ist zu lang.');
	return db.transaction(async (tx) => {
		const [b] = await tx.select({ entferntAm: benutzer.entferntAm }).from(benutzer).where(eq(benutzer.id, benutzerId)).for('update');
		if (!b || b.entferntAm) throw new Fachfehler('Diese Person gehört nicht mehr zum Haushalt.', 403);
		await schluessel_platz(benutzerId, tx);
		return { name, ...(await schluessel_anlegen(benutzerId, name, bereich, ueber, tx, freigaben)) };
	});
}

/**
 * Legt einen System-/Integrationsschlüssel ohne zugeordnete Person an
 * (`benutzer_id = null`, `system = true`), z. B. für die Home-Assistant-App.
 * Blockiert keine Ersteinrichtung (`benutzer` bleibt leer). Für den Verbund
 * mit `fuer` und seiner Herkunft: Endet der Schlüssel `ueber` oder wird die
 * Person `von` entfernt, endet auch dieser. `id` nur, wenn sie schon vorher
 * feststehen muss.
 */
export async function system_schluessel_anlegen(name: string, bereich: SystemBereich | 'klopfen' | 'kassenbon' = 'haushalt', verbund: { fuer?: 'pleje' | 'kvit'; id?: string } & Herkunft = {}, tx: Tx = db) {
	const klartext = VORSATZ + randomBytes(24).toString('base64url');
	const [zeile] = await tx
		.insert(apiSchluessel)
		.values({
			id: verbund.id,
			benutzerId: null,
			system: true,
			name,
			hash: hash(klartext),
			anfang: klartext.slice(0, 9),
			bereich,
			fuer: verbund.fuer ?? null,
			angelegtVon: verbund.von ?? null,
			ueberId: verbund.ueber ?? null,
			// `now()` ist der Beginn der Transaktion: Nach Warten auf die Sperre sähe der Schlüssel älter aus als einer von vorhin.
			angelegtAm: sql`clock_timestamp()`
		})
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
			freigaben: apiSchluessel.freigaben,
			fuer: apiSchluessel.fuer,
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
			freigaben: apiSchluessel.freigaben,
			fuer: apiSchluessel.fuer,
			angelegtAm: apiSchluessel.angelegtAm,
			zuletztBenutztAm: apiSchluessel.zuletztBenutztAm
		})
		.from(apiSchluessel)
		.where(and(eq(apiSchluessel.system, true), ne(apiSchluessel.bereich, 'klopfen')))
		.orderBy(desc(apiSchluessel.angelegtAm));
}

/**
 * Löscht Schlüssel samt denen, die darüber entstanden sind (die nimmt die
 * Datenbank mit). Kam Pleje damit herein, kennt es Styr danach nicht mehr,
 * und die Verbindung zeigt das auch. Gibt zurück, wie viele es waren. Der
 * Aufrufer hält `verbund_sperren()`.
 */
export async function schluessel_loeschen(welche: SQL | undefined, tx: Tx): Promise<number> {
	const ids = (await tx.select({ id: apiSchluessel.id }).from(apiSchluessel).where(welche)).map((s) => s.id);
	if (!ids.length) return 0;
	// Auch über mehrere Stufen: Ein Schlüssel legt einen an, und über den wurde verbunden.
	const nachkommen = sql`with recursive kette(id) as (
		select id from api_schluessel where ${inArray(apiSchluessel.id, ids)}
		union select s.id from api_schluessel s join kette k on s.ueber_id = k.id
	) select id from kette`;
	const [fuer_pleje] = await tx
		.select({ id: apiSchluessel.id })
		.from(apiSchluessel)
		.where(and(eq(apiSchluessel.fuer, 'pleje'), sql`${apiSchluessel.id} in (${nachkommen})`))
		.limit(1);
	if (fuer_pleje) await tx.update(verbindung).set({ gegenseitig: false }).where(eq(verbindung.app, 'pleje'));
	await tx.delete(apiSchluessel).where(inArray(apiSchluessel.id, ids));
	return ids.length;
}

/** Löscht einen eigenen Schlüssel oder einen Systemschlüssel des Haushalts. Gibt zurück, ob es einen gab. */
export async function schluessel_widerrufen(id: string, benutzerId: string): Promise<boolean> {
	if (!ist_uuid(id)) return false;
	const weg = await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		return schluessel_loeschen(and(eq(apiSchluessel.id, id), or(eq(apiSchluessel.benutzerId, benutzerId), eq(apiSchluessel.system, true))), tx);
	});
	if (weg) alle_stroeme_schliessen();
	return weg > 0;
}

/*
 * Schlüssel, die der Verbund Pleje ausgestellt hat (`fuer`). Kurz kann es
 * mehrere geben: Styr meldet sich dort an und gibt einen mit, und im selben
 * Moment holt sich Pleje selbst einen. Welchen es behält, entscheidet Pleje,
 * und Styr erfährt es erst, wenn es ihn benutzt. Deshalb endet hier nie
 * einer, den Pleje noch halten könnte (Gegenstück in Plejes api_schluessel.ts):
 *
 * - Hat Styr sich dort neu angemeldet, enden die älteren (`aeltere_loeschen`).
 * - Benutzt Pleje einen, enden die, die davor kamen und nicht von eben sind.
 * - Was seit einem Tag stumm ist, während ein anderer benutzt wird, endet
 *   beim stündlichen Aufräumen (abgleich.ts).
 */
async function verbund_weg(welche: SQL | undefined) {
	if (await weg(welche, db)) alle_stroeme_schliessen();
}
const weg = async (welche: SQL | undefined, tx: Tx) =>
	(await tx.delete(apiSchluessel).where(and(eq(apiSchluessel.fuer, 'pleje'), welche)).returning({ id: apiSchluessel.id })).length;

/*
 * Die beiden hier laufen in einer Transaktion und geben zurück, wie viele es
 * waren. Die offenen Ströme schließt der Aufrufer danach: Vorher gälte der
 * Schlüssel beim Wiederkommen noch.
 */
/** Beim Trennen und wenn ein anderes Pleje an die Stelle des bisherigen tritt: alle, bis auf `ausser`. */
export const verbund_schluessel_loeschen = (tx: Tx, ausser?: string) => weg(ausser ? ne(apiSchluessel.id, ausser) : undefined, tx);

/** Woran der jüngste hängt: Meldet sich Styr von selbst neu an, erbt der nächste das. `null`: Styr hat Pleje keinen ausgestellt. */
export async function verbund_herkunft(): Promise<Herkunft | null> {
	const [s] = await db.select({ von: apiSchluessel.angelegtVon, ueber: apiSchluessel.ueberId }).from(apiSchluessel).where(eq(apiSchluessel.fuer, 'pleje')).orderBy(desc(apiSchluessel.angelegtAm)).limit(1);
	return s ?? null;
}

/** Pleje hat `id` angenommen: Was davor kam, hält es nicht mehr. */
export const aeltere_loeschen = (id: string, tx: Tx) => weg(sql`${apiSchluessel.angelegtAm} < (select s.angelegt_am from api_schluessel s where s.id = ${id})`, tx);

export const verbund_schluessel_aufraeumen = () =>
	verbund_weg(
		sql`coalesce(${apiSchluessel.zuletztBenutztAm}, ${apiSchluessel.angelegtAm}) < (select max(s.zuletzt_benutzt_am) from api_schluessel s where s.fuer = 'pleje') - interval '1 day'`
	);

/** Eben ausgestellt, aber nie angekommen: wieder weg. */
export const schluessel_verwerfen = (id: string, tx: Tx | typeof db = db) => tx.delete(apiSchluessel).where(eq(apiSchluessel.id, id));

/** Der Schlüssel vom Anklopfen hat ausgedient. Unter derselben Sperre, unter der Pleje sich einträgt: Danach kommt es damit nicht mehr herein. */
export const klopfschluessel_verwerfen = (id: string) =>
	db.transaction(async (tx) => {
		await verbund_sperren(tx);
		await tx.delete(apiSchluessel).where(eq(apiSchluessel.id, id));
	});
/** Beim Start: Was von einem Anklopfen übrig ist. Wer klopfte, weiß davon nichts mehr. */
export const klopfschluessel_loeschen = () => db.delete(apiSchluessel).where(eq(apiSchluessel.bereich, 'klopfen'));

export const schluessel_da = async (id: string, tx: Tx) => (await tx.$count(apiSchluessel, eq(apiSchluessel.id, id))) > 0;

/** Wer etwas im Verbund entstehen ließ: eine Person, ein Schlüssel oder beides. */
export type Herkunft = { von?: string | null; ueber?: string | null };
export type SchluesselHerkunft = {
	id: string;
	/** `pleje` oder `kvit`, wenn der Verbund ihn ausgestellt hat. */
	fuer: string | null;
	von: string | null;
	ueber: string | null;
};

export type SchluesselTreffer = {
	freigaben?: Freigaben;
	id: string;
	name: string;
	system: boolean;
	benutzer: Benutzer | null;
	bereich: SchluesselBereich;
	herkunft: SchluesselHerkunft;
};

/**
 * Prüft den Schlüssel und liefert Benutzer (oder `null` bei Systemschlüssel)
 * samt Geltungsbereich.
 * Vermerkt nebenbei, wann er zuletzt benutzt wurde – höchstens einmal je
 * Minute. `probe`: Pleje fragt nur nach, ob er gilt, bevor es ihn speichert;
 * das heißt noch nicht, dass es ihn behält.
 */
export async function schluessel_aufloesen(klartext: string, { probe = false } = {}): Promise<SchluesselTreffer | null> {
	if (!MUSTER.test(klartext)) return null;
	const [treffer] = await db
		.select({
			schluessel: apiSchluessel,
			benutzer,
			aussteller_weg: sql<boolean>`exists (select 1 from benutzer a where a.id = ${apiSchluessel.angelegtVon} and a.entfernt_am is not null)`
		})
		.from(apiSchluessel)
		.leftJoin(benutzer, eq(apiSchluessel.benutzerId, benutzer.id))
		.where(eq(apiSchluessel.hash, hash(klartext)))
		.limit(1);
	if (!treffer) return null;
	const s = treffer.schluessel;
	if (!s.system && !treffer.benutzer) return null;
	// Entstand er genau, während die Person entfernt wurde, ist er noch da und gilt trotzdem nicht.
	if (treffer.benutzer?.entferntAm || treffer.aussteller_weg) return null;

	const fuer = s.bereich === 'kassenbon' ? 'kvit' : s.fuer;
	const wer = { id: s.id, name: s.name, system: s.system, benutzer: treffer.benutzer, herkunft: { id: s.id, fuer, von: s.benutzerId ?? s.angelegtVon, ueber: s.ueberId } };
	if (s.bereich === 'klopfen') return Date.now() - s.angelegtAm.getTime() < KLOPFEN_MS ? { ...wer, bereich: 'klopfen' } : null;

	const zuletzt = s.zuletztBenutztAm?.getTime() ?? 0;
	if (Date.now() - zuletzt > 60_000) {
		await db.update(apiSchluessel).set({ zuletztBenutztAm: new Date() }).where(eq(apiSchluessel.id, s.id));
		// Nur bei Pleje: Kvit hält nie zwei, und was es benutzt, sagt nichts über die von Pleje.
		if (s.fuer === 'pleje' && !probe) await verbund_weg(and(lt(apiSchluessel.angelegtAm, s.angelegtAm), sql`${apiSchluessel.angelegtAm} < now() - interval '2 minutes'`));
	}
	if (s.bereich === 'kassenbon') return { ...wer, bereich: 'kassenbon' };
	let bereich: ApiBereich = ist_api_bereich(s.bereich) ? s.bereich : 'liste';
	// „alles“ handelt als Person. Ein Systemschlüssel hat keine.
	if (s.system && bereich === 'alles') bereich = 'haushalt';
	return { ...wer, bereich, ...(s.freigaben ? { freigaben: { ...STANDARD, ...s.freigaben } } : {}) };
}

/**
 * Wem gehört dieser Schlüssel? `null`, wenn er nicht (mehr) gilt oder ein Systemschlüssel ist.
 */
export async function schluessel_pruefen(klartext: string): Promise<Benutzer | null> {
	return (await schluessel_aufloesen(klartext))?.benutzer ?? null;
}
