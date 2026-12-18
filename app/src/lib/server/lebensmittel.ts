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
import { asc, inArray, sql } from 'drizzle-orm';
import { db } from './db';
import { lebensmittel } from './db/schema';
import { kategorie_raten } from '#lib/kategorie-raten';
import { namensvarianten } from '#lib/mehrzahl';

export type Gefunden = { id: string; standardEinheit: string };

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
	const [bekannt] = await db
		.select({ id: lebensmittel.id, standardEinheit: lebensmittel.standardEinheit })
		.from(lebensmittel)
		.where(sql`lower(${lebensmittel.name}) = lower(${name})`)
		.limit(1);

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
		.returning({ id: lebensmittel.id, standardEinheit: lebensmittel.standardEinheit });

	return angelegt;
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
