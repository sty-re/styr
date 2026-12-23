/**
 * Was ein Befehl einem Menschen im Terminal zeigt: Sätze und schlichte
 * Tabellen, ohne Ids und ohne Feldnamen. Gebaut wird es hier, weil nur
 * der Server Mengen, Tage und Mehrzahl kennt; die CLI setzt es in die
 * Breite des Fensters und zeigt Ids nur mit `--ids`.
 */
import { menge_zeigen } from '#lib/menge';
import { dauer_text } from '#lib/schritt_details';
import { heute_als_text, kurztag, tag_in_berlin, tag_verschieben } from '#lib/termine';

export type Tabelle = { spalten: string[]; zeilen: { werte: string[]; id?: string }[] };
/** `id` gehört zu dem, was der Text zeigt. */
export type Block = { text: string; id?: string } | Tabelle;
type Stueck = string | Block | null | undefined | false;
/** Was `anzeige` eines Befehls zurückgeben darf. Leeres fällt weg. */
export type Anzeige = Stueck | Stueck[];

export const bloecke = (a: Anzeige): Block[] =>
	[a].flat().flatMap((s): Block[] => (!s ? [] : typeof s === 'string' ? [{ text: s }] : 'text' in s ? (s.text ? [s] : []) : [s]));

type Wert = string | number | boolean | null | undefined;
const zelle = (w: Wert) => (w === null || w === undefined || w === false ? '' : w === true ? 'ja' : typeof w === 'number' ? menge(w) : w);

/** Je Zeile ein Ding. Spalten, in denen nirgends etwas steht, fallen weg. `leer` steht da, wenn es keine Zeile gibt. */
export function tabelle<Z extends object>(
	zeilen: readonly Z[],
	spalten: Record<string, (z: Z) => Wert>,
	leer: string | null,
	id: (z: Z) => string | null | undefined = (z) => ('id' in z && typeof z.id === 'string' ? z.id : undefined)
): Block | null {
	if (zeilen.length === 0) return leer === null ? null : { text: leer };
	const werte = zeilen.map((z) => Object.values(spalten).map((f) => zelle(f(z))));
	const da = Object.keys(spalten).map((_, i) => werte.some((w) => w[i] !== ''));
	return {
		spalten: Object.keys(spalten).filter((_, i) => da[i]),
		zeilen: zeilen.map((z, n) => {
			const kennung = id(z);
			return { werte: werte[n].filter((_, i) => da[i]), ...(kennung ? { id: kennung } : {}) };
		})
	};
}

/* --- Werte ------------------------------------------------------------- */

export const menge = (m: number | null | undefined, einheit: string | null = null) => menge_zeigen(m ?? null, einheit);
/** Eine Menge im Rezept: „500 g“, bei Gezähltem nur „2“. */
export const zutatmenge = (z: { menge?: number | null; einheit?: string | null }) => menge(z.menge, z.einheit === 'Stück' ? null : (z.einheit ?? null));
/** „500 g Mehl“, „2 Zwiebeln“ */
export const sache = (x: { name: string; menge?: number | null; einheit?: string | null }) => [zutatmenge(x), x.name].filter(Boolean).join(' ');
export const anzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;
export const portionen = (n: number) => (Number.isInteger(n) ? anzahl(n, 'Portion', 'Portionen') : `${menge(n)} Portionen`);
/** „Milch, Eier und Mehl“ */
export const aufzaehlen = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} und ${x.at(-1)}` : (x[0] ?? ''));
export const minuten = (n: number | null | undefined) => (n ? dauer_text(Math.round(n * 60)) : '');
export { dauer_text as dauer };

/** „heute“, „morgen“, sonst „Do., 7. Jan.“ */
export function tag_text(t: string | null | undefined): string {
	if (!t) return '';
	const heute = heute_als_text();
	const nah = [-1, 0, 1].findIndex((n) => tag_verschieben(heute, n) === t);
	return nah >= 0 ? ['gestern', 'heute', 'morgen'][nah] : kurztag(t);
}

const uhrzeit = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
/** „heute 18:05“ */
export function zeitpunkt(x: string | Date | null | undefined): string {
	if (!x) return '';
	const d = new Date(x);
	return `${tag_text(tag_in_berlin(d))} ${uhrzeit.format(d)}`;
}
