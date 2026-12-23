/**
 * Rezept aus einer Webseite lesen (2026-12-04) – der reine Teil ohne
 * Netz und Datenbank, damit er sich testen lässt.
 *
 * Fast jede Rezeptseite (Chefkoch, Lecker, Essen & Trinken, BBC Good
 * Food, die meisten Blogs über WordPress-Plugins) beschreibt ihr Rezept
 * für Suchmaschinen als schema.org-`Recipe` in einem
 * `<script type="application/ld+json">`. Das ist strukturiert und stabil;
 * das HTML drumherum ändert sich mit jedem Relaunch. Deshalb liest Styr
 * **nur** das – Seiten ohne `Recipe` bekommen eine klare Absage statt
 * eines geratenen Rezepts.
 */

import { kochschritte } from './kochschritte';
import { eingabe_zerlegen, name_aufraeumen } from './eingabe';
import { HOECHSTENS, neue_zutat, type Zutatzeile } from './rezept_dokument';

export type GelesenesRezept = {
	titel: string;
	portionen: number | null;
	dauerMinuten: number | null;
	zutaten: string[];
	anleitung: string | null;
	bildUrl: string | null;
	/**
	 * Fotos einzelner Schritte (2026-12-06), wo die Seite welche hat –
	 * WordPress-Rezeptplugins schreiben sie als `image` in den `HowToStep`.
	 * `nr` zählt wie `kochschritte()` über die fertige Anleitung.
	 */
	schrittbilder: { nr: number; url: string }[];
};

/** Mehr Schrittfotos holt der Import nicht – sie sind Beiwerk. */
export const SCHRITTBILDER_HOECHSTENS = 12;

const BENANNT: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	auml: 'ä',
	ouml: 'ö',
	uuml: 'ü',
	Auml: 'Ä',
	Ouml: 'Ö',
	Uuml: 'Ü',
	szlig: 'ß',
	eacute: 'é',
	egrave: 'è',
	frac12: '½',
	frac14: '¼',
	frac34: '¾',
	deg: '°',
	ndash: '–',
	mdash: '—',
	hellip: '…'
};

/** Entitäten auflösen, Tags entfernen, Leerraum zusammenziehen. */
export function text_saeubern(roh: string): string {
	return roh
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<[^>]+>/g, '')
		.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
		.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
		.replace(/&([a-z]+\d*);/gi, (ganz, n) => BENANNT[n] ?? ganz)
		.replace(/[ \t ]+/g, ' ')
		.replace(/ *\n */g, '\n')
		.trim();
}

/** Alle JSON-LD-Blöcke der Seite, kaputte still übergangen. */
function json_ld(html: string): unknown[] {
	const bloecke: unknown[] = [];
	const muster = /<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
	for (const [, inhalt] of html.matchAll(muster)) {
		try {
			bloecke.push(JSON.parse(inhalt.trim()));
		} catch {
			// Manche Seiten haben Steuerzeichen im JSON; einmal bereinigt versuchen.
			try {
				bloecke.push(JSON.parse(inhalt.trim().replace(/[\u0000-\u001f]+/g, ' ')));
			} catch {
				/* nicht lesbar */
			}
		}
	}
	return bloecke;
}

const ist_rezept = (o: Record<string, unknown>) => {
	const typ = o['@type'];
	return typ === 'Recipe' || (Array.isArray(typ) && typ.includes('Recipe'));
};

/** Sucht das erste `Recipe` – auch in Listen und in `@graph`. */
function rezept_finden(wert: unknown, tiefe = 0): Record<string, unknown> | null {
	if (!wert || typeof wert !== 'object' || tiefe > 6) return null;
	if (Array.isArray(wert)) {
		for (const w of wert) {
			const r = rezept_finden(w, tiefe + 1);
			if (r) return r;
		}
		return null;
	}
	const o = wert as Record<string, unknown>;
	if (ist_rezept(o)) return o;
	for (const schluessel of ['@graph', 'mainEntity', 'mainEntityOfPage']) {
		const r = rezept_finden(o[schluessel], tiefe + 1);
		if (r) return r;
	}
	return null;
}

const als_text = (w: unknown): string | null =>
	typeof w === 'string' ? text_saeubern(w) || null : typeof w === 'number' ? String(w) : null;

/** "4 Portionen", ["4", "4 servings"], 4 → 4. */
export function portionen_lesen(w: unknown): number | null {
	const kandidaten = Array.isArray(w) ? w : [w];
	for (const k of kandidaten) {
		const m = String(k ?? '').match(/\d+/);
		if (m) {
			const n = Number(m[0]);
			if (n >= 1 && n <= 99) return n;
		}
	}
	return null;
}

/** ISO-8601-Dauer ("PT1H20M", "P0DT0H45M") in Minuten. */
export function dauer_lesen(w: unknown): number | null {
	if (typeof w !== 'string') return null;
	const m = w.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/i);
	if (!m) return null;
	const minuten = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
	return minuten > 0 ? minuten : null;
}

type GelesenerSchritt = { text: string; bild: unknown };

/** Schritte aus Text, HowToStep, HowToSection (mit Überschrift) oder Listen davon. */
function schritte_lesen(w: unknown, aus: GelesenerSchritt[] = []): GelesenerSchritt[] {
	if (typeof w === 'string') {
		const t = text_saeubern(w);
		// Ein einziger Textblock: an Leerzeilen oder Zeilen in Schritte teilen.
		for (const teil of t.split(/\n+/)) if (teil.trim()) aus.push({ text: teil.trim(), bild: null });
	} else if (Array.isArray(w)) {
		for (const x of w) schritte_lesen(x, aus);
	} else if (w && typeof w === 'object') {
		const o = w as Record<string, unknown>;
		const typ = String(o['@type'] ?? '');
		if (typ === 'HowToSection' || Array.isArray(o.itemListElement)) {
			const name = als_text(o.name);
			if (name) aus.push({ text: `${name}:`, bild: null });
			schritte_lesen(o.itemListElement, aus);
		} else {
			const t = als_text(o.text) ?? als_text(o.name);
			if (t) aus.push({ text: t, bild: o.image ?? null });
		}
	}
	return aus;
}

const vergleichbar = (t: string) => t.replace(/^\d+[.)](?!\d)\s*/, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Ordnet die Fotos der HowToSteps den Schritten der fertigen Anleitung zu. */
function schrittbilder_zuordnen(
	schritte: GelesenerSchritt[],
	anleitung: string | null,
	ids: Map<string, Record<string, unknown>>,
	basis: string
): { nr: number; url: string }[] {
	const fertig = kochschritte(anleitung).map((k) => vergleichbar(k.text));
	const aus: { nr: number; url: string }[] = [];
	for (const s of schritte) {
		if (!s.bild || aus.length >= SCHRITTBILDER_HOECHSTENS) continue;
		const roh = bild_lesen(aufloesen(s.bild, ids));
		if (!roh) continue;
		let url: string;
		try {
			url = new URL(roh, basis).href;
		} catch {
			continue;
		}
		if (!/^https?:/.test(url)) continue;
		const nr = fertig.indexOf(vergleichbar(s.text));
		if (nr < 0 || aus.some((b) => b.nr === nr)) continue;
		aus.push({ nr, url });
	}
	return aus;
}

/** Nummeriert, eine Leerzeile dazwischen; Abschnittsüberschriften ohne Nummer. */
function anleitung_bauen(schritte: string[]): string | null {
	// Ein einziger Abschnitt ("Zubereitung:") braucht keine Überschrift.
	const ueberschrift = (s: string) => s.endsWith(':') && s.length < 60;
	if (schritte.filter(ueberschrift).length === 1 && ueberschrift(schritte[0])) schritte = schritte.slice(1);
	if (schritte.length === 0) return null;
	if (schritte.length === 1) return schritte[0];
	let n = 0;
	return schritte
		.map((s) => (s.endsWith(':') && s.length < 60 ? s : `${++n}. ${s.replace(/^\d+[.)](?!\d)\s*/, '')}`))
		.join('\n\n');
}

function bild_lesen(w: unknown): string | null {
	if (typeof w === 'string') return w;
	if (Array.isArray(w)) return w.length ? bild_lesen(w[0]) : null;
	if (w && typeof w === 'object') {
		const o = w as Record<string, unknown>;
		return typeof o.url === 'string' ? o.url : typeof o.contentUrl === 'string' ? o.contentUrl : null;
	}
	return null;
}

/**
 * Alle Objekte mit `@id` im Block. Chefkoch etwa schreibt Bild und
 * Autor nicht ins Rezept, sondern daneben in den `@graph` und verweist
 * nur mit `{"@id": "…#primaryimage"}` darauf.
 */
function verzeichnis(wert: unknown, aus = new Map<string, Record<string, unknown>>(), tiefe = 0) {
	if (!wert || typeof wert !== 'object' || tiefe > 8) return aus;
	if (Array.isArray(wert)) {
		for (const w of wert) verzeichnis(w, aus, tiefe + 1);
		return aus;
	}
	const o = wert as Record<string, unknown>;
	if (typeof o['@id'] === 'string' && Object.keys(o).length > 1 && !aus.has(o['@id'])) aus.set(o['@id'], o);
	for (const w of Object.values(o)) if (w && typeof w === 'object') verzeichnis(w, aus, tiefe + 1);
	return aus;
}

/** Ein bloßer Verweis `{"@id": …}` wird durch das Objekt ersetzt, auf das er zeigt. */
function aufloesen(w: unknown, ids: Map<string, Record<string, unknown>>): unknown {
	if (Array.isArray(w)) return w.map((x) => aufloesen(x, ids));
	if (w && typeof w === 'object') {
		const o = w as Record<string, unknown>;
		if (typeof o['@id'] === 'string' && Object.keys(o).length === 1) return ids.get(o['@id']) ?? w;
	}
	return w;
}

/** Liest das Rezept aus dem HTML. `null`, wenn die Seite keins beschreibt. */
export function rezept_aus_html(html: string, basis: string): GelesenesRezept | null {
	let rezept: Record<string, unknown> | null = null;
	let ids = new Map<string, Record<string, unknown>>();
	for (const block of json_ld(html)) {
		rezept = rezept_finden(block);
		if (rezept) {
			ids = verzeichnis(block);
			break;
		}
	}
	if (!rezept) return null;

	let titel = als_text(rezept.name);
	if (!titel) return null;
	// "Pfannkuchen von zwergenmuomi": Manche Seiten hängen den Autor an.
	const autoren = aufloesen(rezept.author, ids);
	const autor = Array.isArray(autoren) ? autoren[0] : autoren;
	const autorname = als_text(autor && typeof autor === 'object' ? (autor as Record<string, unknown>).name : autor);
	if (autorname && titel.toLowerCase().endsWith(` von ${autorname.toLowerCase()}`)) {
		titel = titel.slice(0, -(autorname.length + 5)).trim();
	}

	const zutaten = (Array.isArray(rezept.recipeIngredient)
		? rezept.recipeIngredient
		: Array.isArray(rezept.ingredients)
			? rezept.ingredients
			: []
	)
		.map(als_text)
		.filter((z): z is string => !!z);

	const dauer =
		dauer_lesen(rezept.totalTime) ??
		(() => {
			const summe = (dauer_lesen(rezept!.prepTime) ?? 0) + (dauer_lesen(rezept!.cookTime) ?? 0);
			return summe > 0 ? summe : null;
		})();

	const schritte = schritte_lesen(rezept.recipeInstructions);
	const anleitung = anleitung_bauen(schritte.map((s) => s.text));

	let bildUrl = bild_lesen(aufloesen(rezept.image, ids));
	if (bildUrl) {
		try {
			bildUrl = new URL(bildUrl, basis).href;
		} catch {
			bildUrl = null;
		}
	}

	return {
		titel: titel.slice(0, 120),
		portionen: portionen_lesen(rezept.recipeYield),
		dauerMinuten: dauer,
		zutaten: zutaten.slice(0, 80),
		anleitung,
		bildUrl,
		schrittbilder: schrittbilder_zuordnen(schritte, anleitung, ids, basis)
	};
}

/* ------------------------------------------------------------------ */
/* Zutatenzeilen                                                       */
/* ------------------------------------------------------------------ */

const BRUECHE: Record<string, string> = { '½': '0,5', '¼': '0,25', '¾': '0,75', '⅓': '0,33', '⅔': '0,67', '⅛': '0,125' };

/**
 * Macht aus einer Zutatenzeile einer Webseite etwas, das
 * `eingabe_zerlegen` versteht, und sagt, ob der Name taugt.
 *
 * "1 ½ TL Salz" → "1,5 TL Salz", "2-3 Zehen Knoblauch" → "3 Zehen
 * Knoblauch" (lieber eine zu viel im Haus), "200 g Mehl (Type 405)" →
 * "200 g Mehl", "1 Zwiebel, fein gewürfelt" → "1 Zwiebel".
 *
 * `frei` heißt: Der Name ist kein Lebensmittel, sondern ein Satz
 * ("Salz und Pfeffer", "Öl zum Braten") – die Zeile wird dann als
 * Freitext übernommen und legt kein neues Lebensmittel an. Sonst
 * füllte jeder Import die Vorschläge beim Tippen mit Halbsätzen.
 */
export function zutat_vorbereiten(zeile: string): { text: string; frei: boolean } {
	// Erst alle Brüche in Dezimalzahlen, dann "1 0,5" zu "1,5" zusammen –
	// in dieser Reihenfolge, sonst blieb "1 1/2 TL" als "1 0,5 TL" stehen
	// (styr-intern #17).
	let t = zeile
		.replace(/[½¼¾⅓⅔⅛]/g, (b) => ` ${BRUECHE[b]}`)
		.replace(/(\d+)\s*\/\s*(\d+)/, (_, z, n) => String(Math.round((Number(z) / Number(n)) * 100) / 100).replace('.', ','))
		.replace(/(\d+)\s+0,(\d+)/, (_, ganz, rest) => `${ganz},${rest}`)
		.replace(/(\d+(?:,\d+)?)\s*[-–]\s*(\d+(?:,\d+)?)/, '$2')
		.replace(/\([^)]*\)/g, ' ')
		// "1 EL, gestr. Zucker": Die Angabe zum Löffel steht zwischen Einheit
		// und Namen und darf nicht als Schnitt am Komma alles danach kosten.
		.replace(/,\s*(?:gestr\.|gestrichen\w*|gehäuft\w*|gehaeuft\w*|knapp\w*|leicht gehäuft\w*)(?=\s|$)/gi, '')
		.replace(/\s+/g, ' ')
		.trim();
	// Am Komma kürzen, aber nicht am Dezimalkomma ("1,5 TL").
	t = t.split(/,(?!\d)|;/)[0].trim();
	// Größen und Zustände gehören nicht zum Namen: "3 große Eier", "1 frische Zwiebel".
	t = t
		.replace(/(^|\s)(groß|klein|mittelgroß|frisch|reif|weich)(e|er|es|en)?(?=\s+\S)/gi, '$1')
		.replace(/\s+/g, ' ')
		.trim();
	// Füllwörter vorn: "etwas Öl", "ca. 200 g Mehl", "evtl. Zimt".
	t = t.replace(/^(?:ca\.|circa|etwa|evtl\.|eventuell|etwas|einige|n\.\s?B\.)\s+/i, '').trim();

	// Was nach Zahl und Einheit übrig bleibt, entscheidet über "frei".
	const name = t.replace(/^[\d,.]+\s*\S*\s*/, '');
	const woerter = t.split(' ').length;
	const frei =
		!t ||
		/(^|\s)(und|oder|zum|zur|für|nach|je)(\s|$)/i.test(t) ||
		/[/:]/.test(t) ||
		woerter > 5 ||
		name.length > 40;
	return { text: frei ? zeile.replace(/\s+/g, ' ').trim() : t, frei };
}

/**
 * Taugt ein Name nicht als Lebensmittel („Salz und Pfeffer“, „Salz, Pfeffer“)?
 * Dann bleibt er Freitext am Rezept. „Zutat 1“ heißt beim Aufnehmen, was
 * noch niemand benannt hat (lib/aufnahme.ts).
 */
export const ist_freitext = (name: string) => name.includes(',') || /^Zutat \d+$/.test(name) || zutat_vorbereiten(name).frei;

/** Die Zutatenzeilen einer Webseite als Zutaten eines Rezeptdokuments. */
export function zutaten_lesen(zeilen: readonly string[]): Zutatzeile[] {
	return zeilen.map((zeile) => {
		const { text, frei } = zutat_vorbereiten(zeile);
		const z = eingabe_zerlegen(text);
		const name = name_aufraeumen(z.name);
		return frei || !name ? neue_zutat({ name: text.slice(0, HOECHSTENS.name) }) : neue_zutat({ name, menge: z.menge, einheit: z.einheit });
	});
}

/** Für die Anzeige: "chefkoch.de" statt der ganzen Adresse. */
export function quelle_kurz(quelle: string): string {
	try {
		return new URL(quelle).hostname.replace(/^www\./, '');
	} catch {
		return quelle;
	}
}
