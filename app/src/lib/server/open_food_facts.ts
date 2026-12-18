/**
 * Unbekannten Code bei Open Food Facts nachschlagen (2026-12-06, styr-intern #66).
 *
 * Beim ersten Scan eines Produkts holt Styr Name, Marke und
 * Packungsgröße. Hinaus gehen nur der Code und die Adresse des Servers
 * – über die Zeit ist das der Einkauf des Haushalts bei einem Dritten,
 * festgehalten in docs/architektur.md.
 *
 * - Über den geprüften Abruf (lib/server/abruf.ts), wie der Rezeptimport.
 *   `product_type=all` fragt auch Open Products Facts (Haushaltswaren)
 *   und Open Beauty Facts; die Antwort leitet auf deren Host um.
 * - Kurze Zeitgrenze: An der Station wartet jemand. Kommt nichts, geht es
 *   ohne Namen weiter.
 * - Open Food Facts erlaubt 15 Produktabfragen je Minute und IP, darüber
 *   droht eine Sperre. Styr bleibt mit `JE_MINUTE` darunter; was darüber
 *   hinaus kommt, wird nicht gefragt und beim nächsten Mal nachgeholt.
 * - Jedes Ergebnis steht in `produkt.nachschlag`, auch „unbekannt“: Jeder
 *   Code geht einmal hinaus. Nur nach einem Fehler wird wieder gefragt.
 *
 * Seit 2026-12-06 kommt die Adresse des Vorderseitenfotos mit; das Foto
 * selbst holt lib/server/produktbild.ts (eigener Abruf, zählt nicht zur
 * Drossel: Die Grenze gilt der Produkt-API, nicht dem Bildserver).
 *
 * Ohne `OPEN_FOOD_FACTS=an` (env.ts, Standard aus) fragt Styr nie an:
 * Nachschlagen und Nachziehen der Fotos tun dann nichts, ein unbekannter
 * Code bekommt seinen Namen von Hand.
 *
 * Die Kennung verlangt Open Food Facts in der Form `App/Version (Kontakt)`.
 * Die Kontaktadresse steht in OFF_KONTAKT (env.ts) und ist freiwillig;
 * ohne sie fragt Styr mit einer allgemeinen Kennung.
 */
import { eq } from 'drizzle-orm';
import { OFF_KONTAKT, OPEN_FOOD_FACTS } from '$app/env/private';
import { db } from './db';
import { produkt, type Produkt } from './db/schema';
import { AbrufFehler, holen } from './abruf';
import { gtin_anzeigen } from '#lib/scan';
import { bildadresse_pruefen, ohne_foto, produktbild_holen } from './produktbild';

const ZEIT_MS = 2500;
const GROESSE = 512 * 1024;
/** Unter der Grenze von 15 je Minute bleiben. */
const JE_MINUTE = 10;
const FELDER = 'product_name,product_name_de,generic_name_de,brands,quantity,image_front_url,selected_images';

let eingeschaltet = OPEN_FOOD_FACTS === 'an';

/** Ist das Nachschlagen eingeschaltet (`OPEN_FOOD_FACTS=an`)? */
export const off_an = () => eingeschaltet;

/** Für Tests: ein- oder ausschalten, unabhängig von der Umgebung. */
export const off_setzen = (an: boolean) => void (eingeschaltet = an);

const kennung = () => `Styr/1.0 (${OFF_KONTAKT || 'Haushalts-App'})`;

export type Nachgeschlagen =
	| {
			status: 'gefunden';
			bezeichnung: string | null;
			marke: string | null;
			packung: string | null;
			/** Vorderseite, deutsch wenn vorhanden, 400 px; geprüft (lib/server/produktbild.ts). */
			bild: string | null;
	  }
	| { status: 'unbekannt' }
	| { status: 'fehler' };

/** Abfragen der letzten Minute (Zeitpunkte), für die Drossel. */
const abfragen: number[] = [];

/** Darf gerade gefragt werden? Merkt sich die Abfrage, wenn ja. */
export function drossel_frei(jetzt = Date.now()): boolean {
	while (abfragen.length > 0 && jetzt - abfragen[0] > 60_000) abfragen.shift();
	if (abfragen.length >= JE_MINUTE) return false;
	abfragen.push(jetzt);
	return true;
}

/** Für Tests: Drossel leeren. */
export const drossel_leeren = () => void abfragen.splice(0);

type Abruf = (url: URL) => Promise<{ daten: Uint8Array; url: URL }>;

const abruf_standard: Abruf = (url) =>
	holen(url, GROESSE, 'application/json', { zeit_ms: ZEIT_MS, kennung: kennung() });

/** Liest die Antwort der API v3. */
export function antwort_lesen(json: unknown): Nachgeschlagen {
	if (!json || typeof json !== 'object') return { status: 'fehler' };
	const a = json as { status?: string; product?: Record<string, unknown> };
	const p = a.product;
	if (!p || a.status === 'failure') return { status: 'unbekannt' };
	const text = (w: unknown) => (typeof w === 'string' && w.trim() ? w.trim() : null);
	const bezeichnung = text(p.product_name_de) ?? text(p.product_name) ?? text(p.generic_name_de);
	const marke = text(p.brands)?.split(',')[0].trim() ?? null;
	if (!bezeichnung && !marke) return { status: 'unbekannt' };
	return { status: 'gefunden', bezeichnung, marke, packung: text(p.quantity), bild: bild_lesen(p) };
}

/** Deutsches Vorderseitenfoto, sonst das, was Open Food Facts als Hauptfoto zeigt. */
function bild_lesen(p: Record<string, unknown>): string | null {
	const vorn = (p.selected_images as { front?: { display?: Record<string, unknown> } } | undefined)?.front?.display;
	return bildadresse_pruefen(vorn?.de) ?? bildadresse_pruefen(p.image_front_url);
}

/** Fragt Open Food Facts nach einem Code (14 Stellen). Wirft nie. */
export async function nachschlagen(code14: string, abruf: Abruf = abruf_standard): Promise<Nachgeschlagen> {
	if (!eingeschaltet) return { status: 'fehler' };
	// Hauscodes und alles, was keine GTIN ist, kennt Open Food Facts nicht
	// – und soll es auch nicht zu sehen bekommen (2026-12-07).
	if (!/^\d{8,14}$/.test(code14)) return { status: 'unbekannt' };
	const code = gtin_anzeigen(code14);
	const url = new URL(`https://world.openfoodfacts.org/api/v3/product/${code}.json`);
	url.searchParams.set('product_type', 'all');
	url.searchParams.set('fields', FELDER);
	try {
		const { daten } = await abruf(url);
		return antwort_lesen(JSON.parse(new TextDecoder().decode(daten)));
	} catch (f) {
		// v3 antwortet bei unbekannten Codes mit 404 und einem JSON.
		if (f instanceof AbrufFehler && f.status === 404) return { status: 'unbekannt' };
		return { status: 'fehler' };
	}
}

/**
 * Schlägt ein Produkt nach, wenn es noch nicht (oder nur mit Fehler)
 * nachgeschlagen ist und die Drossel es erlaubt. Schreibt das Ergebnis
 * ins Produkt und gibt das Produkt zurück.
 */
export async function produkt_nachschlagen(p: Produkt, abruf?: Abruf, bildabruf?: Bildabruf): Promise<Produkt> {
	if (!eingeschaltet || p.nachschlag === 'gefunden' || p.nachschlag === 'unbekannt') return p;
	if (!drossel_frei()) return p;
	const r = await nachschlagen(p.code, abruf);
	// Das Foto gleich mit: Die Station zeigt es beim Zuordnen.
	if (r.status === 'gefunden') await produktbild_holen(p.id, r.bild, kennung(), bildabruf);
	const [neu] = await db
		.update(produkt)
		.set({
			nachschlag: r.status,
			nachgeschlagenAm: new Date(),
			...(r.status === 'gefunden'
				? { bezeichnung: p.bezeichnung ?? r.bezeichnung, marke: r.marke, packung: r.packung }
				: {})
		})
		.where(eq(produkt.id, p.id))
		.returning();
	return neu ?? p;
}

type Bildabruf = Parameters<typeof produktbild_holen>[3];

const warten = (ms: number) => new Promise((fertig) => setTimeout(fertig, ms));

/**
 * Fotos für Produkte, die vor 2026-12-06 nachgeschlagen wurden oder deren
 * Foto beim ersten Mal nicht kam. Fragt die Produkt-API noch einmal (unter
 * der Drossel, wartet notfalls) und holt dann das Foto. Läuft einmal nach
 * dem Start (hooks.server.ts) und gibt zurück, wie viele es geholt hat.
 */
export async function produktbilder_nachziehen(abruf?: Abruf, bildabruf?: Bildabruf, pause_ms = 7000): Promise<number> {
	let geholt = 0;
	if (!eingeschaltet) return geholt;
	for (const p of await ohne_foto()) {
		while (!drossel_frei()) await warten(pause_ms);
		const r = await nachschlagen(p.code, abruf);
		if (r.status === 'fehler') continue;
		const status = await produktbild_holen(p.id, r.status === 'gefunden' ? r.bild : null, kennung(), bildabruf);
		if (status === 'gefunden') geholt++;
	}
	return geholt;
}
