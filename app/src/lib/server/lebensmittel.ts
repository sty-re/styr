/**
 * Der Zugang zur gemeinsamen Mitte des Datenmodells.
 *
 * Einkaufsliste, Vorrat und Rezepte haengen alle an derselben Tabelle
 * `lebensmittel` – nur deshalb kann Styr spaeter sagen "fuer dieses
 * Rezept fehlen dir zwei Sachen". Das Finden-oder-Anlegen stand bis
 * zum 2026-11-17 dreimal fast gleich in den Seiten; hier steht es
 * einmal.
 *
 * Wichtig ist der Vergleich **ohne Ruecksicht auf Gross- und
 * Kleinschreibung**: "milch" und "Milch" muessen dasselbe Ding sein,
 * sonst fuehrt der Vorrat zwei Bestaende und das Rezept zeigt auf das
 * falsche.
 */
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from './db';
import { lebensmittel } from './db/schema';
import { kategorie_raten } from '#lib/kategorie-raten';
import { namensvarianten } from '#lib/mehrzahl';
import { kategorien } from '#lib/kategorien';
import { ist_laden } from '#lib/laeden';
import { ist_uuid } from '#lib/uuid';
import { Fachfehler } from './fehler';
import { melden } from './live';

/** `neu`: Es gab noch keins, dieses ist eben erst angelegt worden. */
export type Gefunden = { id: string; standardEinheit: string; neu?: boolean };

/**
 * Sucht ein Lebensmittel am Namen und legt es an, wenn es neu ist.
 *
 * Die Einheit gilt nur beim Anlegen als Vorschlag – ein vorhandenes
 * Lebensmittel behaelt seine Standardeinheit, auch wenn jemand gerade
 * "2 Becher Sahne" tippt.
 *
 * Gibt es den Namen nicht genau, aber in Einzahl oder Mehrzahl
 * ("Zwiebel" zu "Zwiebeln"), gilt das vorhandene (`#lib/mehrzahl`).
 * Mehrfach-Wörter ("Rote Linsen") bleiben außen vor.
 */
export async function lebensmittel_finden(
	name: string,
	einheit: string | null = null
): Promise<Gefunden> {
	const suchen = async (): Promise<Gefunden | undefined> =>
		(
			await db
				.select({ id: lebensmittel.id, standardEinheit: lebensmittel.standardEinheit })
				.from(lebensmittel)
				.where(sql`lower(${lebensmittel.name}) = lower(${name})`)
				.limit(1)
		)[0];

	const bekannt = await suchen();
	if (bekannt) return bekannt;

	const varianten = namensvarianten(name);
	if (varianten.length > 0) {
		const [verwandt] = await db
			.select({ id: lebensmittel.id, standardEinheit: lebensmittel.standardEinheit })
			.from(lebensmittel)
			.where(inArray(sql`lower(${lebensmittel.name})`, varianten))
			.orderBy(asc(lebensmittel.angelegtAm))
			.limit(1);
		if (verwandt) return verwandt;
	}

	const [angelegt] = await db
		.insert(lebensmittel)
		.values({
			name,
			kategorie: kategorie_raten(name),
			standardEinheit: einheit ?? 'Stück'
		})
		.onConflictDoNothing()
		.returning({ id: lebensmittel.id, standardEinheit: lebensmittel.standardEinheit });

	// Leer: Jemand hat es im selben Moment angelegt, dann gilt seins.
	return angelegt ? { ...angelegt, neu: true } : (await suchen())!;
}

/**
 * Was Styr kennt – fuer die Vorschlaege beim Tippen. Nur Name und
 * Einheit, das bleibt auch bei einigen hundert Eintraegen ein paar
 * Kilobyte.
 */
export async function bekannte_lebensmittel(anzahl = 400) {
	return db
		.select({ name: lebensmittel.name, einheit: lebensmittel.standardEinheit })
		.from(lebensmittel)
		.orderBy(sql`${lebensmittel.angelegtAm} desc`)
		.limit(anzahl);
}

/** Alle Lebensmittel mit Kategorie, Einheit und Laden, nach Namen. */
export async function lebensmittel_lesen() {
	return db
		.select({
			id: lebensmittel.id,
			name: lebensmittel.name,
			kategorie: lebensmittel.kategorie,
			einheit: lebensmittel.standardEinheit,
			laden: lebensmittel.laden
		})
		.from(lebensmittel)
		.orderBy(asc(lebensmittel.name));
}

/**
 * Hängt ein Lebensmittel in eine andere Kategorie. Gilt überall, wo es
 * vorkommt, und beim nächsten Mal steht es gleich richtig. Nach Home
 * Assistant geht keine Kategorie, aber offene Listen sortieren um.
 */
export async function kategorie_setzen(id: string, kategorie: string) {
	if (!kategorien.some((k) => k.schluessel === kategorie)) {
		throw new Fachfehler(`Diese Kategorie kennt Styr nicht. Bekannt: ${kategorien.map((k) => k.schluessel).join(', ')}.`);
	}
	const [z] = await db.update(lebensmittel).set({ kategorie }).where(eq(lebensmittel.id, id)).returning({ id: lebensmittel.id });
	if (!z) throw new Fachfehler('Dieses Lebensmittel gibt es nicht.', 404);
	melden('liste');
}

/** Gibt es das nur in einem Laden? Leer heißt überall. Mehrere auf einmal, geprüft wird vor dem ersten Schreiben. */
export async function laeden_setzen(zuordnung: Record<string, unknown>): Promise<number> {
	const eintraege = Object.entries(zuordnung);
	if (eintraege.length > 500) throw new Fachfehler('Höchstens 500 auf einmal.');
	for (const [id, wert] of eintraege) {
		if (!ist_uuid(id)) throw new Fachfehler('Ungültige Lebensmittel-ID.');
		if (wert !== '' && !ist_laden(wert)) throw new Fachfehler('Diesen Laden kennt Styr nicht.');
	}
	for (const [id, wert] of eintraege) {
		await db.update(lebensmittel).set({ laden: (wert as string) || null }).where(eq(lebensmittel.id, id));
	}
	melden('liste');
	return eintraege.length;
}
