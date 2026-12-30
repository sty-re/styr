/**
 * `styr anmelden`: Ein Gerät ohne Browser-Sitzung bekommt einen eigenen
 * Schlüssel, bestätigt von einer angemeldeten Person (Ablauf wie OAuth
 * Device Authorization, RFC 8628).
 *
 * 1. Die CLI fragt an und bekommt einen kurzen Code zum Anzeigen und ein
 *    langes Geheimnis zum Abholen.
 * 2. Die Person öffnet `/verbinden`, vergleicht den Code mit ihrem Terminal
 *    und bestätigt. Welchen Bereich der Schlüssel bekommt, entscheidet sie.
 * 3. Die CLI holt den Schlüssel mit dem Geheimnis ab, genau einmal. Erst
 *    dabei entsteht er: Solange niemand abholt, liegt nirgends einer.
 *
 * Alles im Speicher, zehn Minuten lang. Ein Neustart verwirft offene
 * Anfragen, dann fängt man noch einmal an.
 */
import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { absender } from './absender';
import { db } from './db';
import { benutzer } from './db/schema';
import { schluessel_ausstellen, schluessel_platz, type ApiBereich } from './api_schluessel';
import { drossel } from './drossel';
import { Fachfehler } from './fehler';
import { koppelcode_lesen, koppelcode_neu, koppelcode_zeigen } from './station_geraet';

export const ANFRAGE_MS = 10 * 60 * 1000;
/** So oft fragt die CLI nach. */
export const ABSTAND_S = 2;
const OFFEN_HOECHSTENS = 100;

type Anfrage = {
	code: string;
	name: string;
	bereich: ApiBereich;
	adresse: string;
	bis: number;
	/** Wer bestätigt hat; `abgelehnt`, wenn jemand Nein gesagt hat. */
	antwort: { benutzerId: string; name: string; bereich: ApiBereich } | 'abgelehnt' | null;
};

/** Nach dem Hash des Geheimnisses: Verglichen wird so nie der Klartext. */
const anfragen = new Map<string, Anfrage>();
const beginne = drossel(10, ANFRAGE_MS);
/** Codes raten: Je Person zählt nur ein Fehlversuch. */
const rate = drossel(10, ANFRAGE_MS);

const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const aufraeumen = (jetzt: number) => {
	for (const [k, a] of anfragen) if (a.bis <= jetzt) anfragen.delete(k);
};

/** Nur für die Tests. */
export function cli_vergessen() {
	anfragen.clear();
	beginne.leeren();
	rate.leeren();
}

export function cli_beginnen(name_roh: string, bereich: ApiBereich, adresse: string, jetzt = Date.now()) {
	aufraeumen(jetzt);
	// Erst die Warteschlange: Ist sie voll, soll der Versuch nicht auch noch zählen.
	if (anfragen.size >= OFFEN_HOECHSTENS || !beginne.erlaubt(absender(adresse), jetzt)) {
		throw new Fachfehler('Zu viele Anfragen. Bitte in ein paar Minuten noch einmal versuchen.', 429);
	}
	// Der Name kommt von außen und steht auf der Seite: eine Zeile, ohne Steuerzeichen.
	const name = name_roh.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, 60) || 'Terminal';
	let code = koppelcode_neu();
	while ([...anfragen.values()].some((a) => a.code === code)) code = koppelcode_neu();
	const geheimnis = randomBytes(32).toString('base64url');
	anfragen.set(hash(geheimnis), { code, name, bereich, adresse, bis: jetzt + ANFRAGE_MS, antwort: null });
	return { code: koppelcode_zeigen(code), geheimnis, laeuft_ab_in: ANFRAGE_MS / 1000, abstand: ABSTAND_S };
}

/** Die offene Anfrage zu einem Code. Zehn falsche Codes in zehn Minuten, dann ist Pause, auch für den richtigen. */
export function cli_anfrage(eingabe: string, benutzerId: string, jetzt = Date.now()): Anfrage {
	aufraeumen(jetzt);
	if (rate.gesperrt(benutzerId, jetzt)) throw new Fachfehler('Zu viele falsche Codes. Bitte in zehn Minuten noch einmal.', 429);
	const code = koppelcode_lesen(eingabe);
	const a = code ? [...anfragen.values()].find((x) => x.code === code && x.antwort === null) : undefined;
	if (a) return a;
	rate.erlaubt(benutzerId, jetzt);
	throw new Fachfehler('Dieser Code gilt nicht (mehr). Im Terminal noch einmal „styr anmelden“ starten.', 404);
}

export async function cli_bestaetigen(eingabe: string, benutzerId: string, name: string, bereich: ApiBereich, jetzt = Date.now()) {
	const a = cli_anfrage(eingabe, benutzerId, jetzt);
	const vorher = verworfen;
	await schluessel_platz(benutzerId);
	// Während der Abfrage oben könnte die Person entfernt worden sein oder jemand anders geantwortet haben.
	if (verworfen !== vorher) throw new Fachfehler('Bitte noch einmal bestätigen.', 409);
	if (a.antwort) throw new Fachfehler('Dieser Code ist schon beantwortet.', 409);
	a.antwort = { benutzerId, name: name.trim().slice(0, 60) || a.name, bereich };
}

export function cli_ablehnen(eingabe: string, benutzerId: string, jetzt = Date.now()) {
	cli_anfrage(eingabe, benutzerId, jetzt).antwort = 'abgelehnt';
}

/** Zählt mit, wie oft `cli_verwerfen()` lief: Eine Bestätigung, die gerade auf die Datenbank wartet, merkt es daran. */
let verworfen = 0;

/**
 * Beim Entfernen einer Person (personen.ts): Was sie bestätigt hat, holt
 * niemand mehr ab, auch nicht, wenn sie gleich zurückgeholt wird. Eine noch
 * unbestätigte Anfrage gehört niemandem und bleibt offen.
 */
export function cli_verwerfen(benutzerId: string) {
	verworfen++;
	for (const [k, a] of anfragen) if (a.antwort && a.antwort !== 'abgelehnt' && a.antwort.benutzerId === benutzerId) anfragen.delete(k);
}

/** Die CLI fragt nach. `null`: noch nicht beantwortet. */
export async function cli_abholen(geheimnis: string, jetzt = Date.now()) {
	aufraeumen(jetzt);
	const k = hash(geheimnis);
	const a = anfragen.get(k);
	if (!a) throw new Fachfehler('Diese Anfrage ist abgelaufen oder schon abgeholt.', 410);
	if (a.antwort === null) return null;
	// Vor dem ersten Warten weg damit: Zwei gleichzeitige Abrufe bekommen sonst zwei Schlüssel.
	anfragen.delete(k);
	if (a.antwort === 'abgelehnt') throw new Fachfehler('In Styr abgelehnt.', 403);
	const s = await schluessel_ausstellen(a.antwort.benutzerId, a.antwort.name, a.antwort.bereich);
	const [b] = await db.select().from(benutzer).where(eq(benutzer.id, a.antwort.benutzerId));
	console.log(`[cli] Schlüssel „${s.name}“ (${s.bereich}) für ${b.benutzername}.`);
	return { schluessel: s.klartext, id: s.id, name: s.name, bereich: s.bereich, person: b.anzeigename };
}
