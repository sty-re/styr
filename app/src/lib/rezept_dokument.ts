/**
 * Das Rezeptdokument (2026-12-23): ein Rezept mit allem, was man
 * bearbeitet, als ein Stück. Editor, Import, Aufnahme und Schnittstelle
 * lesen und sichern es im Ganzen.
 *
 * Ein Schritt ist eine Seite, im Editor, im Kochmodus und an der Waage
 * gleich. Seine Zutaten hängen an ihm; `zutaten` am Rezept selbst sind
 * die, die zu keinem Schritt gehören. Ids vergibt, wer den Eintrag
 * anlegt, und sie bleiben: Daran hängen Fotos, Haken und Timer.
 */
import { ist_uuid, neue_id } from './uuid';

export type Zutatzeile = {
	id: string;
	/** Fehlt es, sucht oder legt der Server es beim Sichern nach dem Namen an. */
	lebensmittelId: string | null;
	name: string;
	menge: number | null;
	einheit: string | null;
	/** Aus: bleibt bei anderer Portionszahl gleich („1 Lorbeerblatt“). */
	skaliert: boolean;
	ersatz: string | null;
	/** Was die Waage beim Aufnehmen gemessen hat, bis zum Durchsehen. */
	gemessen: number | null;
};

export type Rezeptschritt = {
	id: string;
	/** Überschrift, die mit diesem Schritt beginnt. */
	abschnitt: string | null;
	text: string;
	dauer_s: number | null;
	/** Läuft ohne einen weiter: köcheln, backen, ruhen. */
	laeuft_allein: boolean;
	platz: string | null;
	grad: number | null;
	hitze: string | null;
	/** Worauf der Schritt wartet. null: auf den vorigen. Leer: auf nichts. */
	nach: string[] | null;
	bildId: string | null;
	/** Der Schritt steht für ein ganzes anderes Rezept, `faktor` mal genommen. */
	unterrezept: { id: string; faktor: number } | null;
	dauer_gemessen_s: number | null;
	zutaten: Zutatzeile[];
};

export type Rezeptdokument = {
	titel: string;
	beschreibung: string | null;
	portionen: number;
	/** Nur, wenn die Schritte keine Zeiten haben, etwa nach einem Import. */
	dauer_minuten: number | null;
	quelle: string | null;
	/** Das Titelbild, eins der Fotos des Rezepts. */
	bildId: string | null;
	schritte: Rezeptschritt[];
	zutaten: Zutatzeile[];
	/**
	 * Was jemand noch nachsehen soll, weil es auf dem Foto oder im Text nicht
	 * sicher zu lesen war (lib/fraglich.ts): Ids von Schritten und Zutaten,
	 * dazu `titel` und `portionen`.
	 */
	fraglich: string[];
};

/** Wobei sich ein Rezept ändert, für die Fassungen. */
export type Anlass = 'bearbeitet' | 'gekocht' | 'aufnahme' | 'zurueckgeholt';

/** Was eine Fassung festhält: das ganze Dokument. */
export type Fassungsinhalt = Rezeptdokument & {
	/** Womit Zeit und Hitze darin gelesen sind (`LESART` in schritt_details.ts). Fehlt es, ist es die erste. */
	lesart?: number;
	/** Nur in der ersten Fassung umgezogener Rezepte (lib/server/rezept_umzug.ts): der Stand davor, wie er in der Datenbank stand. */
	vor_dem_umzug?: {
		anleitung: string;
		/** Ids der Zutaten in der alten Reihenfolge. */
		zutaten: string[];
		fotos: { id: string; nr: number | null; schritt_text: string | null }[];
	};
};

export const HOECHSTENS = { schritte: 200, zutaten: 300, text: 2000, titel: 120, name: 200, kurz: 60 } as const;
export const MENGE_HOECHSTENS = 1_000_000;
const TAG_S = 86_400;

export const neuer_schritt = (teil: Partial<Rezeptschritt> = {}): Rezeptschritt => ({
	id: neue_id(),
	abschnitt: null,
	text: '',
	dauer_s: null,
	laeuft_allein: false,
	platz: null,
	grad: null,
	hitze: null,
	nach: null,
	bildId: null,
	unterrezept: null,
	dauer_gemessen_s: null,
	zutaten: [],
	...teil
});

export const neue_zutat = (teil: Partial<Zutatzeile> = {}): Zutatzeile => ({
	id: neue_id(),
	lebensmittelId: null,
	name: '',
	menge: null,
	einheit: null,
	skaliert: true,
	ersatz: null,
	gemessen: null,
	...teil
});

export const neues_dokument = (titel = ''): Rezeptdokument => ({
	titel,
	beschreibung: null,
	portionen: 4,
	dauer_minuten: null,
	quelle: null,
	bildId: null,
	schritte: [],
	zutaten: [],
	fraglich: []
});

/** Worauf jeder Schritt wartet, als Stellen in der Liste. Unbekannte Ids fallen weg. */
export function vorgaenger(schritte: readonly Pick<Rezeptschritt, 'id' | 'nach'>[]): number[][] {
	const stelle = new Map(schritte.map((s, i) => [s.id, i]));
	return schritte.map((s, i) =>
		s.nach === null
			? i > 0
				? [i - 1]
				: []
			: [...new Set(s.nach)].map((id) => stelle.get(id)).filter((n) => n !== undefined && n !== i) as number[]
	);
}

/** Wartet ein Schritt über Umwege auf sich selbst? */
export function hat_kreis(vor: readonly number[][]): boolean {
	const zustand = new Uint8Array(vor.length);
	const besuchen = (i: number): boolean => {
		if (zustand[i] === 1) return true;
		if (zustand[i] === 2) return false;
		zustand[i] = 1;
		if (vor[i].some(besuchen)) return true;
		zustand[i] = 2;
		return false;
	};
	return vor.some((_, i) => besuchen(i));
}

/* --- Prüfen, was von außen kommt ------------------------------------ */

/** Ein Satz für den Menschen, der das Dokument geschickt hat. */
export class DokumentFehler extends Error {}

type Roh = Record<string, unknown>;
const falsch = (satz: string): never => {
	throw new DokumentFehler(satz);
};
const objekt = (x: unknown, was: string): Roh =>
	x && typeof x === 'object' && !Array.isArray(x) ? (x as Roh) : falsch(`${was} fehlt oder ist kein Objekt.`);
const liste = (x: unknown, was: string, hoechstens: number): unknown[] => {
	if (x === undefined || x === null) return [];
	if (!Array.isArray(x)) return falsch(`${was} muss eine Liste sein.`);
	return x.length <= hoechstens ? x : falsch(`${was}: höchstens ${hoechstens}.`);
};
function text(x: unknown, was: string, hoechstens: number): string | null {
	if (x === undefined || x === null) return null;
	if (typeof x !== 'string') return falsch(`${was} muss Text sein.`);
	const t = x.trim();
	return t.length > hoechstens ? falsch(`${was} ist zu lang, höchstens ${hoechstens} Zeichen.`) : t || null;
}
function zahl(x: unknown, was: string, von: number, bis: number, ganz = false): number | null {
	if (x === undefined || x === null) return null;
	if (typeof x !== 'number' || !Number.isFinite(x) || x < von || x > bis || (ganz && !Number.isInteger(x)))
		return falsch(`${was} muss eine ${ganz ? 'ganze ' : ''}Zahl von ${von} bis ${bis} sein.`);
	return x;
}
/** Wie groß ein Rezept werden darf. */
export type Grenzen = { schritte: number; zutaten: number; text: number };
/**
 * Was schon größer ist, etwa ein umgezogenes Rezept mit 230 Schritten,
 * darf es bleiben und sich weiter bearbeiten lassen.
 */
export const grenzen_fuer = (...bisher: (Rezeptdokument | null)[]): Grenzen => {
	const da = bisher.filter((d) => d !== null);
	return {
		schritte: Math.max(HOECHSTENS.schritte, ...da.map((d) => d.schritte.length)),
		zutaten: Math.max(HOECHSTENS.zutaten, ...da.map((d) => alle_zutaten(d).length)),
		text: Math.max(HOECHSTENS.text, ...da.flatMap((d) => [d.beschreibung?.length ?? 0, ...d.schritte.map((s) => s.text.length)]))
	};
};

const id = (x: unknown, was: string): string =>
	typeof x === 'string' && ist_uuid(x) ? x.toLowerCase() : falsch(`${was} hat keine gültige Id.`);
const id_oder_null = (x: unknown, was: string) => (x === undefined || x === null ? null : id(x, was));

function zutat_pruefen(x: unknown): Zutatzeile {
	const z = objekt(x, 'Eine Zutat');
	const name = text(z.name, 'Der Name einer Zutat', HOECHSTENS.name);
	const was = name ? `„${name}“` : 'Eine Zutat';
	return {
		id: id(z.id, was),
		lebensmittelId: id_oder_null(z.lebensmittelId, `Das Lebensmittel von ${was}`),
		name: name ?? '',
		menge: zahl(z.menge, `Die Menge von ${was}`, 0, MENGE_HOECHSTENS),
		einheit: text(z.einheit, `Die Einheit von ${was}`, HOECHSTENS.kurz),
		skaliert: z.skaliert !== false,
		ersatz: text(z.ersatz, `Der Ersatz für ${was}`, HOECHSTENS.name),
		gemessen: zahl(z.gemessen, `Das Gewicht von ${was}`, 0, 1_000_000)
	};
}

function schritt_pruefen(x: unknown, nr: number, g: Grenzen): Rezeptschritt {
	const was = `Schritt ${nr + 1}`;
	const s = objekt(x, was);
	const u = s.unterrezept === undefined || s.unterrezept === null ? null : objekt(s.unterrezept, `Das Rezept in ${was}`);
	return {
		id: id(s.id, was),
		abschnitt: text(s.abschnitt, `Die Überschrift über ${was}`, HOECHSTENS.titel),
		text: text(s.text, `Der Text von ${was}`, g.text) ?? '',
		dauer_s: zahl(s.dauer_s, `Die Zeit in ${was}`, 1, 30 * TAG_S, true),
		laeuft_allein: s.laeuft_allein === true,
		platz: text(s.platz, `Der Platz in ${was}`, HOECHSTENS.kurz),
		grad: zahl(s.grad, `Die Temperatur in ${was}`, -30, 500, true),
		hitze: text(s.hitze, `Die Hitze in ${was}`, HOECHSTENS.kurz),
		nach:
			s.nach === undefined || s.nach === null
				? null
				: liste(s.nach, `Worauf ${was} wartet`, g.schritte).map((n) => id(n, `Worauf ${was} wartet`)),
		bildId: id_oder_null(s.bildId, `Das Foto in ${was}`),
		unterrezept: u
			? { id: id(u.id, `Das Rezept in ${was}`), faktor: zahl(u.faktor, `Der Anteil in ${was}`, 0.01, 100) ?? 1 }
			: null,
		dauer_gemessen_s: zahl(s.dauer_gemessen_s, `Die gemessene Zeit in ${was}`, 0, 30 * TAG_S, true),
		zutaten: liste(s.zutaten, `Die Zutaten in ${was}`, g.zutaten).map(zutat_pruefen)
	};
}

/**
 * Prüft ein Dokument von außen und gibt es bereinigt zurück. Wirft
 * `DokumentFehler`. Der Titel darf leer sein: Ein Entwurf hat oft noch
 * keinen. `g`: siehe `grenzen_fuer()`. `bild` und `fraglich` gelten, wenn
 * das Dokument nichts dazu sagt: Wer das Feld nicht kennt, nimmt es nicht weg.
 */
export function dokument_pruefen(x: unknown, g: Grenzen = HOECHSTENS, bild: string | null = null, fraglich: readonly string[] = []): Rezeptdokument {
	const d = objekt(x, 'Das Rezept');
	const dokument: Rezeptdokument = {
		titel: text(d.titel, 'Der Name', HOECHSTENS.titel) ?? '',
		beschreibung: text(d.beschreibung, 'Die Beschreibung', g.text),
		portionen: zahl(d.portionen, 'Portionen', 1, 99, true) ?? 4,
		dauer_minuten: zahl(d.dauer_minuten, 'Die Dauer', 1, 30 * 1440, true),
		quelle: text(d.quelle, 'Die Quelle', HOECHSTENS.text),
		bildId: d.bildId === undefined ? bild : id_oder_null(d.bildId, 'Das Titelbild'),
		schritte: liste(d.schritte, 'Schritte', g.schritte).map((s, nr) => schritt_pruefen(s, nr, g)),
		zutaten: liste(d.zutaten, 'Zutaten', g.zutaten).map(zutat_pruefen),
		fraglich: []
	};
	const zutaten = alle_zutaten(dokument);
	if (zutaten.length > g.zutaten) falsch(`Zutaten: höchstens ${g.zutaten}.`);
	const ids = [...dokument.schritte.map((s) => s.id), ...zutaten.map((z) => z.id)];
	if (new Set(ids).size !== ids.length) falsch('Zwei Einträge haben dieselbe Id.');

	const bekannt = new Set(dokument.schritte.map((s) => s.id));
	// Ein gelöschter Schritt hinterlässt Verweise. Auf ihn wartet niemand mehr.
	for (const s of dokument.schritte) if (s.nach) s.nach = [...new Set(s.nach)].filter((n) => bekannt.has(n) && n !== s.id);
	if (hat_kreis(vorgaenger(dokument.schritte))) falsch('Zwei Schritte warten aufeinander.');
	const genannt = d.fraglich === undefined || d.fraglich === null ? fraglich : liste(d.fraglich, 'Fragliches', 2 + g.schritte + g.zutaten);
	dokument.fraglich = nur_vorhandenes(dokument, genannt);
	return dokument;
}

/** Vermerke zu etwas, das es nicht (mehr) gibt, fallen weg. */
export function nur_vorhandenes(d: Pick<Rezeptdokument, 'schritte' | 'zutaten'>, fraglich: readonly unknown[]): string[] {
	if (fraglich.length === 0) return [];
	const da = new Set(['titel', 'portionen', ...d.schritte.map((s) => s.id), ...alle_zutaten(d).map((z) => z.id)]);
	return [...new Set(fraglich.map((x) => (typeof x === 'string' ? x.toLowerCase() : '')))].filter((x) => da.has(x));
}

export const alle_zutaten = (d: Pick<Rezeptdokument, 'schritte' | 'zutaten'>): Zutatzeile[] => [
	...d.schritte.flatMap((s) => s.zutaten),
	...d.zutaten
];

/** Die Ids aller Fotos, das Titelbild zuerst. */
export const alle_fotos = (d: Pick<Rezeptdokument, 'schritte' | 'bildId'>): string[] => [
	...new Set([d.bildId, ...d.schritte.map((s) => s.bildId)].filter((id) => id !== null))
];
