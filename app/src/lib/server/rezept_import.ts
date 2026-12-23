/**
 * Rezept aus einer Webseite übernehmen (2026-12-04): holen und anlegen.
 * Das Lesen selbst steht in lib/rezept_lesen.ts.
 *
 * Wer eine Adresse ins Feld „Wie heißt das Rezept?“ einfügt, bekommt
 * Titel, Portionen, Zutaten, Zubereitung und Bild in einem Griff. Die
 * Adresse landet in `rezept.quelle`; dieselbe Adresse ein zweites Mal
 * führt zum vorhandenen Rezept statt zu einer Kopie.
 *
 * Abgerufen wird vom Server aus, also aus dem Container von Styr.
 * Damit das kein Weg ins Heimnetz oder ins Tailnet wird, gehen nur
 * öffentliche Adressen: Jeder Name wird vorher aufgelöst, und private,
 * Loopback-, Link-Local- und Tailscale-Bereiche (100.64/10) sind
 * gesperrt – auch nach einer Weiterleitung.
 */
import { eq } from 'drizzle-orm';
import { db } from './db';
import { Fachfehler } from './fehler';
import { rezept, rezeptBild, rezeptSchrittBild, rezeptZutat } from './db/schema';
import { bildtyp } from './bildtyp';
import { AbrufFehler, holen as abrufen } from './abruf';
import { eingabe_zerlegen, einheit_waehlen, name_aufraeumen } from '#lib/eingabe';
import { rezept_aus_html, zutat_vorbereiten, type GelesenesRezept } from '#lib/rezept_lesen';
import { lebensmittel_finden } from './lebensmittel';
import { kochschritte } from '#lib/kochschritte';

const HTML_HOECHSTENS = 4 * 1024 * 1024;
const BILD_HOECHSTENS = 3 * 1024 * 1024;
const ZEIT_MS = 10_000;
/** Allgemein gehalten: keine Angaben über Haushalt oder Personen. */
const KENNUNG = 'Mozilla/5.0 (compatible; Styr-Rezeptimport/1.0)';

export class ImportFehler extends Fachfehler {}

/** Der geprüfte Abruf aus lib/server/abruf.ts mit Zeitgrenze und Kennung des Imports. */
async function holen(url: URL, grenze: number, akzeptiert: string) {
	try {
		return await abrufen(url, grenze, akzeptiert, { zeit_ms: ZEIT_MS, kennung: KENNUNG });
	} catch (f) {
		if (f instanceof AbrufFehler) throw new ImportFehler(f.message);
		throw f;
	}
}

/** Sieht die Eingabe wie eine Adresse aus? "chefkoch.de/rezepte/…" zählt mit. */
export function ist_adresse(eingabe: string): URL | null {
	const t = eingabe.trim();
	if (/\s/.test(t)) return null;
	const mit = /^https?:\/\//i.test(t) ? t : /^[\w-]+(\.[\w-]+)+\/\S*/.test(t) ? `https://${t}` : null;
	if (!mit) return null;
	try {
		const url = new URL(mit);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
	} catch {
		return null;
	}
}

/** Holt die Seite und liest das Rezept. Wirft `ImportFehler` mit einem Satz für die Oberfläche. */
export async function rezept_holen(url: URL): Promise<GelesenesRezept> {
	let seite;
	try {
		seite = await holen(url, HTML_HOECHSTENS, 'text/html,application/xhtml+xml');
	} catch (f) {
		if (f instanceof ImportFehler) throw f;
		throw new ImportFehler('Die Seite war nicht zu erreichen.');
	}
	const html = new TextDecoder('utf-8').decode(seite.daten);
	const gelesen = rezept_aus_html(html, seite.url.href);
	if (!gelesen) throw new ImportFehler('Auf dieser Seite hat Styr kein Rezept gefunden.');
	return gelesen;
}

/** Das Bild ist Beiwerk: Scheitert es, kommt das Rezept ohne. */
async function bild_holen(adresse: string) {
	try {
		const { daten, typ } = await holen(new URL(adresse), BILD_HOECHSTENS, 'image/jpeg,image/webp,image/png,image/*');
		const art = bildtyp(typ);
		if (!art || daten.byteLength === 0) return null;
		return { daten, typ: art };
	} catch {
		return null;
	}
}

/**
 * Legt das Rezept an – oder gibt das vorhandene zurück, wenn dieselbe
 * Adresse schon einmal übernommen wurde.
 */
export async function rezept_uebernehmen(
	url: URL,
	benutzerId: string | undefined,
	holer: (u: URL) => Promise<GelesenesRezept> = rezept_holen,
	bildholer: (a: string) => Promise<{ daten: Uint8Array; typ: string } | null> = bild_holen
): Promise<{ id: string; neu: boolean }> {
	const quelle = url.href;
	const [vorhanden] = await db
		.select({ id: rezept.id })
		.from(rezept)
		.where(eq(rezept.quelle, quelle))
		.limit(1);
	if (vorhanden) return { id: vorhanden.id, neu: false };

	const gelesen = await holer(url);
	const bild = gelesen.bildUrl ? await bildholer(gelesen.bildUrl) : null;
	// Fotos zu den Schritten (2026-12-06): nebeneinander holen, jedes
	// für sich Beiwerk. `schrittbilder` ist bei alten Testdaten nicht da.
	const schrittbilder = (
		await Promise.all(
			(gelesen.schrittbilder ?? []).map(async (s) => {
				const b = await bildholer(s.url);
				return b ? { nr: s.nr, ...b } : null;
			})
		)
	).filter((b) => b !== null);
	const schritte = kochschritte(gelesen.anleitung);

	// Lebensmittel vor der Transaktion finden oder anlegen: Das läuft
	// über `db`, und bei einer einzigen Verbindung (PGlite) stünde es
	// sonst hinter der eigenen Transaktion an.
	const zutaten: {
		lebensmittelId: string | null;
		freitext: string | null;
		menge: number | null;
		einheit: string | null;
	}[] = [];
	for (const zeile of gelesen.zutaten) {
		const { text, frei } = zutat_vorbereiten(zeile);
		const zerlegt = eingabe_zerlegen(text);
		const name = name_aufraeumen(zerlegt.name);
		if (frei || !name) {
			zutaten.push({ lebensmittelId: null, freitext: text, menge: null, einheit: null });
			continue;
		}
		const eintrag = await lebensmittel_finden(name, zerlegt.einheit);
		zutaten.push({
			lebensmittelId: eintrag.id,
			freitext: null,
			menge: zerlegt.menge,
			einheit: einheit_waehlen(zerlegt.menge, zerlegt.einheit, eintrag.standardEinheit)
		});
	}

	return db.transaction(async (tx) => {
		const [neu] = await tx
			.insert(rezept)
			.values({
				titel: gelesen.titel,
				portionen: gelesen.portionen ?? 4,
				dauerMinuten: gelesen.dauerMinuten,
				anleitung: gelesen.anleitung,
				quelle,
				angelegtVon: benutzerId ?? null
			})
			.returning({ id: rezept.id });
		if (zutaten.length > 0) {
			await tx
				.insert(rezeptZutat)
				.values(zutaten.map((z, position) => ({ ...z, rezeptId: neu.id, position })));
		}
		if (bild) {
			await tx.insert(rezeptBild).values({
				rezeptId: neu.id,
				daten: bild.daten,
				typ: bild.typ,
				groesse: bild.daten.byteLength
			});
		}
		const passende = schrittbilder.filter((b) => schritte[b.nr]);
		if (passende.length > 0) {
			await tx.insert(rezeptSchrittBild).values(
				passende.map((b) => ({
					rezeptId: neu.id,
					nr: b.nr,
					schrittText: schritte[b.nr].text,
					daten: b.daten,
					typ: b.typ,
					groesse: b.daten.byteLength
				}))
			);
		}
		return { id: neu.id, neu: true };
	});
}
