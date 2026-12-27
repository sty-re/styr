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
import { eq, sql } from 'drizzle-orm';
import { db } from './db';
import { rezept, rezeptSchrittBild } from './db/schema';
import { Fachfehler } from './fehler';
import { bildtyp } from './bildtyp';
import { AbrufFehler, holen as abrufen } from './abruf';
import { anleitung_lesen } from '#lib/anleitung';
import { zeile_teilen } from '#lib/gelesen';
import { HOECHSTENS, neuer_schritt, type Rezeptschritt } from '#lib/rezept_dokument';
import { rezept_aus_html, zutaten_lesen, type GelesenesRezept } from '#lib/rezept_lesen';
import { rezept_anlegen } from './rezept_dokument';
import type { Abfrage } from './vorrat';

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

/**
 * Fast jede Seite ist UTF-8, und was sich so lesen lässt, ist es auch, gleich
 * was sie von sich sagt. Sonst gilt der Zeichensatz aus dem Kopf der Antwort
 * oder dem `<meta>` der Seite, zuletzt der alte westeuropäische: Aus „Käse“
 * wurde sonst „K\ufffdse“.
 */
export function html_lesen(daten: Uint8Array, typ: string): string {
	const lesen = (name: string, streng = false) => {
		try {
			return new TextDecoder(name, { fatal: streng }).decode(daten);
		} catch {
			return null;
		}
	};
	const anfang = new TextDecoder('latin1').decode(daten.subarray(0, 4096));
	const genannt = (typ.match(/charset\s*=\s*["']?([\w-]+)/i) ?? anfang.match(/<meta[^<>]+charset\s*=\s*["']?\s*([\w-]+)/i))?.[1];
	return lesen('utf-8', true) ?? (genannt ? lesen(genannt) : null) ?? lesen('windows-1252') ?? '';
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
	const gelesen = rezept_aus_html(html_lesen(seite.daten, seite.typ), seite.url.href);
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

/** Ein Satz, länger als ein Schritt sein darf, geht in mehreren weiter, geteilt am letzten Komma oder Leerzeichen. */
function lange_teilen(s: Rezeptschritt): Rezeptschritt[] {
	const teile: string[] = [];
	for (let rest = s.text; rest; ) {
		const stueck = rest.slice(0, HOECHSTENS.text);
		const [komma, luecke] = [stueck.lastIndexOf(', ') + 1, stueck.lastIndexOf(' ')];
		const naht = rest === stueck ? stueck.length : komma > HOECHSTENS.text / 2 ? komma : luecke > 0 ? luecke : stueck.length;
		teile.push(rest.slice(0, naht).trim());
		rest = rest.slice(naht).trim();
	}
	return teile.length < 2 ? [s] : teile.map((text, i) => (i === 0 ? { ...s, text } : neuer_schritt({ text })));
}

/**
 * Legt das Rezept an – oder gibt das vorhandene zurück, wenn dieselbe
 * Adresse schon einmal übernommen wurde. `fehlt` sagt, was nicht mehr
 * hineinpasste.
 */
export async function rezept_uebernehmen(
	url: URL,
	benutzerId: string | undefined,
	holer: (u: URL) => Promise<GelesenesRezept> = rezept_holen,
	bildholer: (a: string) => Promise<{ daten: Uint8Array; typ: string } | null> = bild_holen
): Promise<{ id: string; neu: boolean; fehlt?: string }> {
	const quelle = url.href;
	const vorhanden = async (q: Abfrage = db): Promise<string | null> =>
		(await q.select({ id: rezept.id }).from(rezept).where(eq(rezept.quelle, quelle)).limit(1))[0]?.id ?? null;
	const da = await vorhanden();
	if (da) return { id: da, neu: false };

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

	const zeilen = zutaten_lesen(gelesen.zutaten.flatMap(zeile_teilen));
	const text = anleitung_lesen(gelesen.anleitung, zeilen.slice(0, HOECHSTENS.zutaten), fotos, HOECHSTENS.schritte + 1);
	const { zutaten, fotos_ohne } = text;
	const alle = text.schritte.flatMap(lange_teilen);
	const schritte = alle.slice(0, HOECHSTENS.schritte);
	const fehlt = [
		...(zeilen.length > HOECHSTENS.zutaten ? [`Übernommen sind ${HOECHSTENS.zutaten} von ${zeilen.length} Zutaten.`] : []),
		...(alle.length > HOECHSTENS.schritte ? [`Übernommen sind die ersten ${HOECHSTENS.schritte} Schritte.`] : [])
	].join(' ');
	// Hängt an einem Schritt, der nicht mehr hineinpasste, ein Foto, bleibt es weg.
	const gebraucht = new Set([bild?.id, ...schritte.map((s) => s.bildId)]);
	let schon: string | null = null;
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
			// Zwei fügen denselben Link zugleich ein: Das Holen dauert, und so lange sah keiner das Rezept des anderen.
			schon_da: async (tx) => {
				await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`styr:quelle:${quelle}`}))`);
				return (schon = await vorhanden(tx));
			},
			dazu: async (tx, rezeptId) => {
				const passende = [...(bild ? [bild] : []), ...fotos.filter((f) => gebraucht.has(f.id) && !fotos_ohne.some((o) => o.id === f.id))];
				if (passende.length > 0)
					await tx
						.insert(rezeptSchrittBild)
						.values(passende.map((f) => ({ id: f.id, rezeptId, daten: f.daten, typ: f.typ, groesse: f.daten.byteLength })));
			}
		}
	);
	if (schon) return { id, neu: false };
	return { id, neu: true, ...(fehlt ? { fehlt } : {}) };
}
