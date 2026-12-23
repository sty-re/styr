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
import { rezept, rezeptSchrittBild } from './db/schema';
import { Fachfehler } from './fehler';
import { bildtyp } from './bildtyp';
import { AbrufFehler, holen as abrufen } from './abruf';
import { anleitung_lesen } from '#lib/anleitung';
import { zeile_teilen } from '#lib/gelesen';
import { rezept_aus_html, zutaten_lesen, type GelesenesRezept } from '#lib/rezept_lesen';
import { rezept_anlegen } from './rezept_dokument';

const HTML_HOECHSTENS = 4 * 1024 * 1024;
const BILD_HOECHSTENS = 3 * 1024 * 1024;
const ZEIT_MS = 10_000;
/** Längere Angaben sind ein Fehler der Seite. */
const DAUER_HOECHSTENS_MIN = 30 * 1440;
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
	const geholt = gelesen.bildUrl ? await bildholer(gelesen.bildUrl) : null;
	const bild = geholt && { id: crypto.randomUUID(), ...geholt };
	// Fotos zu den Schritten (2026-12-06): nebeneinander holen, jedes
	// für sich Beiwerk. `schrittbilder` ist bei alten Testdaten nicht da.
	const fotos = (
		await Promise.all(
			(gelesen.schrittbilder ?? []).map(async (s) => {
				const b = await bildholer(s.url);
				return b ? { id: crypto.randomUUID(), nr: s.nr, schritt_text: null, ...b } : null;
			})
		)
	).filter((b) => b !== null);

	const { schritte, zutaten, fotos_ohne } = anleitung_lesen(gelesen.anleitung, zutaten_lesen(gelesen.zutaten.flatMap(zeile_teilen)), fotos);
	const id = await rezept_anlegen(
		{
			titel: gelesen.titel,
			portionen: gelesen.portionen ?? 4,
			dauer_minuten: gelesen.dauerMinuten !== null && gelesen.dauerMinuten <= DAUER_HOECHSTENS_MIN ? gelesen.dauerMinuten : null,
			quelle,
			bildId: bild?.id ?? null,
			schritte,
			zutaten
		},
		{
			wer: benutzerId ?? null,
			dazu: async (tx, rezeptId) => {
				const passende = [...(bild ? [bild] : []), ...fotos.filter((f) => !fotos_ohne.some((o) => o.id === f.id))];
				if (passende.length > 0)
					await tx
						.insert(rezeptSchrittBild)
						.values(passende.map((f) => ({ id: f.id, rezeptId, daten: f.daten, typ: f.typ, groesse: f.daten.byteLength })));
			}
		}
	);
	return { id, neu: true };
}
