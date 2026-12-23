import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { anleitung_lesen } from '#lib/anleitung';
import { zutaten_lesen } from '#lib/rezept_lesen';
import { rezept_anlegen } from '#lib/server/rezept_dokument';

/** Leert alle Tabellen, damit jeder Test bei null anfaengt. */
export async function leeren() {
	await db.execute(sql`
		truncate table benutzer, sitzung, lebensmittel, vorrat, einkaufsposten, rezept,
		rezept_bild, rezept_schritt_bild, rezept_zutat, essensplan, push_anmeldung, haushalt, api_schluessel, kauf,
		produkt, vorrat_buchung, scan_eingang, station, produkt_bild, gekocht, einladung, lagerort, verbindung, waage, waage_firmware restart identity cascade
	`);
}

/** Legt ein Rezept an, wie es der Import tut: Zutaten als Zeilen („500 g Mehl“), die Zubereitung als Text. */
export async function rezept_aus_text(r: { titel: string; zutaten?: string[]; anleitung?: string; portionen?: number }): Promise<string> {
	const { schritte, zutaten } = anleitung_lesen(r.anleitung, zutaten_lesen(r.zutaten ?? []));
	return rezept_anlegen({ titel: r.titel, portionen: r.portionen ?? 4, schritte, zutaten }, { wer: null });
}

/** Ruft eine Aktion einer Seite so auf, wie SvelteKit es taete. */
export async function aktion(
	aktionen: Record<string, (e: any) => any>,
	name: string,
	felder: Record<string, string> = {},
	params: Record<string, string> = {}
) {
	const request = new Request('http://styr.test/', {
		method: 'POST',
		body: new URLSearchParams(felder)
	});
	return aktionen[name]({ request, params, locals: {} });
}
