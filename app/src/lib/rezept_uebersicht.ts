/**
 * „Das geht mit dem Vorrat“ in zwei Abschnitten (2026-12-13,
 * „Entwurf A“): „Alles da“ kann man sofort kochen, für „Fast alles da“
 * fehlen ein oder zwei Zutaten. Rein, ohne Server.
 *
 * Unter „Alles da“ stand vorher bei jedem Rezept noch einmal „alles
 * da“. Das sagt jetzt die Überschrift, in der Zeile steht, was beim
 * Aussuchen hilft: wann es zuletzt dran war.
 *
 * Seit 2026-12-18 (styr-intern #86) steht dort zuerst, was das Rezept an bald
 * Ablaufendem verbraucht („verbraucht Lauch · heute“, `bald`), in Orange.
 * Es ersetzt die Zeit; was fehlt, steht dahinter.
 */
import { wann_text } from './gedaechtnis';
import { kurzdatum } from './termine';
import { verbraucht_text, type Packung } from './bald';

/** Mehr Lücken als das, und es ist nicht mehr „fast“. */
const HOECHSTENS_FEHLT = 2;

type Kochbar = {
	rezeptId: string;
	titel: string;
	machbar: boolean;
	fehlt: { name: string }[];
	unklar: { name: string }[];
	bald?: Packung[];
};

type Rezept = {
	id: string;
	zutaten: number;
	hatBild: boolean;
	zuletzt: string | null;
	demnaechst: string | null;
};

export type Zeile = {
	id: string;
	titel: string;
	hatBild: boolean;
	/** „verbraucht Lauch · heute“ (styr-intern #86) oder null. */
	bald: string | null;
	/** Was sonst in der Zeile steht; leer, wenn `bald` allein genügt. */
	hinweis: string;
	fehlt: boolean;
};
export type Abschnitt = { schluessel: 'da' | 'fast'; titel: string; zeilen: Zeile[] };

export const zutaten_text = (n: number) =>
	n === 0 ? 'noch keine Zutaten' : `${n} ${n === 1 ? 'Zutat' : 'Zutaten'}`;

/** „geplant am 16.12.“, „vor 4 Wochen gekocht“ oder `null`. */
export function plan_text(r: Pick<Rezept, 'zuletzt' | 'demnaechst'>, heute: string): string | null {
	if (r.demnaechst) return `geplant am ${kurzdatum(r.demnaechst)}`;
	if (r.zuletzt) return `${wann_text(r.zuletzt, heute)} gekocht`;
	return null;
}

/** Die Reihenfolge kommt von `kochbare_rezepte()`: die wenigsten Lücken zuerst. Leere Abschnitte entfallen. */
export function abschnitte_bilden(geprueft: Kochbar[], rezepte: Rezept[], heute: string, jetzt = new Date()): Abschnitt[] {
	const je = new Map(rezepte.map((r) => [r.id, r]));
	const namen = (z: { name: string }[]) => z.map((x) => x.name).join(', ');
	const zeile = (k: Kochbar): Zeile => {
		const r = je.get(k.rezeptId);
		const bald = verbraucht_text(k.bald ?? [], jetzt);
		const hinweis = !k.machbar
			? `fehlt: ${namen(k.fehlt)}`
			: k.unklar.length > 0
				? `Mengen prüfen: ${namen(k.unklar)}`
				: bald
					? ''
					: ((r && plan_text(r, heute)) ?? zutaten_text(r?.zutaten ?? 0));
		return { id: k.rezeptId, titel: k.titel, hatBild: r?.hatBild ?? false, bald, hinweis, fehlt: !k.machbar };
	};
	const alle: Abschnitt[] = [
		{ schluessel: 'da', titel: 'Alles da', zeilen: geprueft.filter((k) => k.machbar).map(zeile) },
		{
			schluessel: 'fast',
			titel: 'Fast alles da',
			zeilen: geprueft.filter((k) => !k.machbar && k.fehlt.length <= HOECHSTENS_FEHLT).map(zeile)
		}
	];
	return alle.filter((a) => a.zeilen.length > 0);
}

/**
 * Was auf diesem Gerät eingeklappt ist („da“, „fast“, mit Komma). Bis
 * 2026-12-13 war es ein Abschnitt und das Cookie „1“ oder „0“; wer ihn
 * zu hatte, hat jetzt beide zu.
 */
export function zu_lesen(cookie: string | undefined): string[] {
	if (cookie === '1') return ['da', 'fast'];
	return (cookie ?? '').split(',').filter((s) => s === 'da' || s === 'fast');
}
