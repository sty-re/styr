/**
 * Die Seiten des Kochmodus (2026-12-18, aus Kochmodus.svelte gezogen):
 * Seite 0 sind die Zutaten, falls es welche gibt, danach je Schritt eine
 * Seite. Der Kochmodus und die Waage (lib/server/waage.ts) zählen damit
 * gleich und zeigen auf einer Seite dieselben Zutaten.
 *
 * Gelesen wird das entfaltete Rezept (lib/server/rezept_entfalten.ts):
 * Rezepte im Rezept stehen schon an ihrer Stelle, Mengen sind auf die
 * Portionen umgerechnet, jede Id kommt einmal vor.
 *
 * Abgehakt wird eine Zutat unter ihrer Id (`haken` der Kochsitzung,
 * lib/server/kochen.ts), gleich ob am Telefon auf der Zutatenseite oder
 * mit „gewogen“ an der Waage.
 */
import { gleiche_einheit } from './menge';
import type { Rezeptschritt, Zutatzeile } from './rezept_dokument';
import { schritt_details, zeit_und_hitze, type SchrittDetails } from './schritt_details';

export type EntfalteteZutat = Pick<Zutatzeile, 'id' | 'lebensmittelId' | 'menge' | 'einheit' | 'skaliert' | 'ersatz'> & {
	bezeichnung: string;
};
/** Eine Zeile der Zutatenliste. Steht dieselbe Zutat in mehreren Schritten, sind es mehrere `teile`. */
export type Listenzutat = EntfalteteZutat & { teile: string[] };

export type EntfalteterSchritt = Omit<Rezeptschritt, 'nach' | 'unterrezept' | 'zutaten' | 'dauer_gemessen_s'> & {
	/** Aus welchem Rezept er stammt. Unter dessen Adresse liegt auch das Foto. */
	rezeptId: string;
	/** Das Rezept im Rezept, zu dem er gehört. */
	aus: { id: string; titel: string } | null;
	/** Der Schritt des gelesenen Rezepts selbst: dieser, oder der, der das andere Rezept einsetzt. */
	stelle: string;
	bildTyp: string | null;
	nach: string[];
	zutaten: EntfalteteZutat[];
};

export type EntfaltetesRezept = {
	id: string;
	titel: string;
	/** Für so viele ist gerechnet. */
	portionen: number;
	dauer_minuten: number | null;
	schritte: EntfalteterSchritt[];
	/** Jede Zutat jedes Schritts, dahinter die ohne Schritt. */
	zutaten: EntfalteteZutat[];
	/** Dieselben, gleiche zusammengezählt: zum Lesen und Bereitstellen. */
	liste: Listenzutat[];
};

type Kochbares = Pick<EntfaltetesRezept, 'schritte' | 'liste'>;

/** 1, wenn Seite 0 die Zutaten sind, sonst 0. */
export const seitenversatz = (r: Kochbares) => (r.liste.length > 0 ? 1 : 0);
export const seitenzahl = (r: Kochbares) => seitenversatz(r) + Math.max(r.schritte.length, 1);

export type Schrittanzeige = Pick<SchrittDetails, 'teile' | 'zeiten' | 'hitze'> & {
	/** Was unter dem Satz steht: mit Menge, und ohne Menge nur, was der Satz nicht schon nennt. */
	zutaten: EntfalteteZutat[];
};

/** Ein Schritt zum Anzeigen: der Satz mit hervorgehobenen Zutaten, dazu Zeiten, Hitze und Mengen. */
export function schritt_anzeige(s: EntfalteterSchritt, liste: readonly Listenzutat[]): Schrittanzeige {
	const d = schritt_details(s.text, [...liste]);
	const genannt = new Set(d.zutaten.map((z) => z.bezeichnung));
	return {
		teile: d.teile,
		...zeit_und_hitze(s),
		zutaten: s.zutaten.filter((z) => z.menge !== null || !genannt.has(z.bezeichnung))
	};
}

export type Seiteninhalt =
	| { art: 'zutaten'; zutaten: Listenzutat[] }
	| { art: 'schritt'; schritt: EntfalteterSchritt; anzeige: Schrittanzeige; zutaten: EntfalteteZutat[] }
	/** Keine Schritte eingetragen. */
	| { art: 'leer'; zutaten: [] };

/** Was auf Seite `seite` steht. */
export function seite_inhalt(r: Kochbares, seite: number): Seiteninhalt {
	const versatz = seitenversatz(r);
	if (versatz === 1 && seite === 0) return { art: 'zutaten', zutaten: r.liste };
	const schritt = r.schritte[seite - versatz];
	if (!schritt) return { art: 'leer', zutaten: [] };
	const anzeige = schritt_anzeige(schritt, r.liste);
	return { art: 'schritt', schritt, anzeige, zutaten: anzeige.zutaten };
}

/** Ist diese Zutat abgehakt, für sich oder als Teil einer zusammengezählten Zeile? */
export const abgehakt = (id: string, haken: readonly string[], liste: readonly Listenzutat[]) =>
	haken.includes(id) || liste.some((z) => haken.includes(z.id) && z.teile.includes(id));

/**
 * Das Ziel in Gramm, oder null. Styr rechnet keine Einheiten um: nur g
 * und kg (kg mal 1000, das ist dieselbe Größe), nie „2 EL“ oder „200 ml“.
 */
export function ziel_gramm(menge: number | null, einheit: string | null): number | null {
	if (menge === null || !Number.isFinite(menge) || menge <= 0 || !einheit) return null;
	const e = einheit.trim();
	if (gleiche_einheit(e, 'g')) return Math.round(menge);
	if (gleiche_einheit(e, 'kg')) return Math.round(menge * 1000);
	return null;
}

/** Was auf dieser Seite zu wiegen ist: die Zutaten in g oder kg, mit Ziel. */
export function zu_wiegen(inhalt: Seiteninhalt): { zutat: EntfalteteZutat; ziel_g: number }[] {
	return inhalt.zutaten.flatMap((z) => {
		const ziel_g = ziel_gramm(z.menge, z.einheit);
		return ziel_g === null ? [] : [{ zutat: z, ziel_g }];
	});
}
