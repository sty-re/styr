/**
 * Mengen auf andere Portionen umrechnen (2026-12-23). Zeiten und
 * Temperaturen rechnet Styr nie um: Doppelt so viel Teig ruht nicht
 * doppelt so lang.
 *
 * Gerundet wird auf das, was man abmessen kann: Gramm und Milliliter auf
 * ganze, unter 10 auf eine Nachkommastelle, Gezähltes auf halbe, unter
 * 1 auf viertel. Aus etwas wird dabei nie nichts.
 */
import { ZAHL_IM_TEXT, einheit_lesen, zahl_lesen } from './eingabe';
import { einheit_fuer, gleiche_einheit, zahl_zeigen } from './menge';
import { schritt_details } from './schritt_details';

const auf = (x: number, schritt: number) => Math.round(x / schritt) * schritt;

function runden(menge: number, einheit: string | null): number {
	const e = (einheit ?? '').trim().toLowerCase();
	let gerundet: number;
	if (e === 'g' || e === 'ml') gerundet = menge < 10 ? auf(menge, 0.1) : Math.round(menge);
	else if (e === 'kg' || e === 'l') gerundet = auf(menge, 0.001);
	else if (e === 'cl' || e === 'dl') gerundet = auf(menge, 0.1);
	else gerundet = menge < 1 ? auf(menge, 0.25) : auf(menge, 0.5);
	return Number((gerundet > 0 ? gerundet : menge).toFixed(3));
}

export function menge_umrechnen(menge: number, einheit: string | null, faktor: number): number {
	return faktor === 1 ? menge : runden(menge * faktor, einheit);
}

/** Dieselbe Zutat in anderer Menge. Was nicht mitrechnet, bleibt. */
export function zutat_umrechnen<Z extends { menge: number | null; einheit: string | null; skaliert: boolean }>(z: Z, faktor: number): Z {
	return z.menge === null || !z.skaliert || faktor === 1 ? z : { ...z, menge: menge_umrechnen(z.menge, z.einheit, faktor) };
}

/** „Ich habe 730 g Mehl“, im Rezept stehen 500: der Faktor fürs ganze Rezept, oder null. */
export function faktor_nach_zutat(vorhanden: number, im_rezept: number | null): number | null {
	if (im_rezept === null || !(im_rezept > 0) || !(vorhanden > 0) || !Number.isFinite(vorhanden)) return null;
	return vorhanden / im_rezept;
}

/* --- Mengen, die noch im Text stehen -------------------------------- */

const EINHEITEN =
	'kg|g|Gramm|Kilo|ml|cl|dl|l|Liter|EL|TL|Esslöffel|Teelöffel|Msp\\.|Prisen?|Stück|Dosen?|Packung(?:en)?|Päckchen|Becher|Zehen?|Bund|Scheiben?|Tassen?|Gläser|Glas|Flaschen?|Zweige?|Stangen?';
/** „je 100 g“ ist die Größe eines Stücks. Die bleibt, es werden mehr Stücke. */
const TEXTMENGE = new RegExp(
	String.raw`(?<![\p{L}\d.,/])(?<je>(?:je|jeweils|pro|à)\s+(?:ca\.\s+|etwa\s+)?)?(?<von>${ZAHL_IM_TEXT})(?:(?<strich>\s*(?:–|-|bis)\s*)(?<bis>${ZAHL_IM_TEXT}))?(?<luecke>\s*)(?<einheit>${EINHEITEN})(?![\p{L}])`,
	'gu'
);
const KLEIN: Record<string, string> = { Gramm: 'g', Kilo: 'kg', Liter: 'l' };

type Fest = { name: string; menge: number | null; einheit: string | null };

/**
 * „200 ml Wasser angießen“ für die doppelte Menge: „400 ml Wasser
 * angießen“. `fest` sind Zutaten, die nicht mitrechnen: Ihre Menge bleibt
 * auch im Satz stehen.
 */
export function text_umrechnen(text: string, faktor: number, fest: readonly Fest[] = []): string {
	if (faktor === 1) return text;
	return text.replace(TEXTMENGE, (ganz, ...rest) => {
		const g = rest.at(-1) as Record<string, string | undefined>;
		if (g.je) return ganz;
		const stelle = rest.at(-3) as number;
		const danach = text.slice(stelle + ganz.length).match(/^\s*(?:\p{L}[\p{L}-]*\s*){1,2}/u)?.[0] ?? '';
		const gemeint = fest.filter((z) => schritt_details(danach, [{ id: '', bezeichnung: z.name, menge: z.menge, einheit: z.einheit }]).zutaten.length > 0);
		if (gemeint.some((z) => z.menge === null || (z.menge === zahl_lesen(g.von!) && gleiche_einheit(z.einheit, einheit_lesen(g.einheit!) ?? g.einheit!)))) return ganz;
		const einheit = KLEIN[g.einheit!] ?? g.einheit!;
		const neu = (z: string | undefined) => {
			const n = z === undefined ? null : zahl_lesen(z);
			return n === null ? null : menge_umrechnen(n, einheit, faktor);
		};
		const von = neu(g.von);
		const bis = neu(g.bis);
		if (von === null || (g.bis !== undefined && bis === null)) return ganz;
		// „1 Prise“ wird „2 Prisen“.
		return `${zahl_zeigen(von)}${bis === null ? '' : `${g.strich}${zahl_zeigen(bis)}`}${g.luecke}${einheit_fuer(bis ?? von, g.einheit!)}`;
	});
}
