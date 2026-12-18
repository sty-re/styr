/**
 * Die Seiten des Kochmodus (2026-12-18, aus Kochmodus.svelte gezogen):
 * Seite 0 sind die Zutaten, falls es welche gibt, danach je Satz eines
 * Schritts eine Seite (`handlungen()`). Der Kochmodus und die Waage
 * (lib/server/waage.ts) zählen damit gleich und zeigen auf einer Seite
 * dieselben Zutaten.
 *
 * Abgehakt wird eine Zutat unter ihrer Id (`haken` der Kochsitzung,
 * lib/server/kochen.ts), gleich ob am Telefon auf der Zutatenseite oder
 * mit „gewogen“ an der Waage.
 */
import { handlungen as handlungen_aus } from './kochschritte';
import { gleiche_einheit } from './menge';
import { schritt_details, type SchrittDetails, type SchrittZutat } from './schritt_details';

export type Handlung = ReturnType<typeof handlungen_aus>[number];

export type Kochseiten = {
	handlungen: Handlung[];
	/** 1, wenn Seite 0 die Zutaten sind, sonst 0. */
	versatz: number;
	seiten: number;
};

export function kochseiten(anleitung: string | null | undefined, zutaten: readonly unknown[]): Kochseiten {
	const handlungen = handlungen_aus(anleitung);
	const versatz = zutaten.length > 0 ? 1 : 0;
	return { handlungen, versatz, seiten: versatz + Math.max(handlungen.length, 1) };
}

export type Seiteninhalt<Z extends SchrittZutat> =
	| { art: 'zutaten'; zutaten: Z[] }
	| { art: 'schritt'; schritt: Handlung; details: SchrittDetails; zutaten: Z[] }
	/** Keine Zubereitung eingetragen. */
	| { art: 'leer'; zutaten: Z[] };

/**
 * Was auf Seite `seite` steht. `zutaten` sind die Zutaten dieser Seite
 * mit Menge, in der Reihenfolge des Rezepts auf der Zutatenseite und in
 * der Reihenfolge des Texts auf einer Schrittseite – genau die Zeilen,
 * die der Kochmodus unter dem Satz zeigt.
 */
export function seite_inhalt<Z extends SchrittZutat>(k: Kochseiten, seite: number, zutaten: Z[]): Seiteninhalt<Z> {
	if (k.versatz === 1 && seite === 0) return { art: 'zutaten', zutaten };
	const schritt = k.handlungen[seite - k.versatz];
	if (!schritt) return { art: 'leer', zutaten: [] };
	const details = schritt_details(schritt.text, zutaten);
	const genannt = new Set(details.zutaten.filter((z) => z.menge !== null).map((z) => z.id));
	// Dieselben Objekte wie hereingegeben, damit der Typ (mit Status, Bezeichnung …) erhalten bleibt.
	const nach_text = details.zutaten.filter((z) => genannt.has(z.id)).map((z) => zutaten.find((x) => x.id === z.id)!);
	return { art: 'schritt', schritt, details, zutaten: nach_text };
}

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
export function zu_wiegen<Z extends SchrittZutat>(inhalt: Seiteninhalt<Z>): { zutat: Z; ziel_g: number }[] {
	return inhalt.zutaten.flatMap((z) => {
		const ziel_g = ziel_gramm(z.menge, z.einheit);
		return ziel_g === null ? [] : [{ zutat: z, ziel_g }];
	});
}
