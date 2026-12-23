/**
 * Was beim Kochen läuft und was wann kommt (2026-12-23), unter dem Schritt
 * im Kochmodus. Gerechnet aus dem Zeitplan (lib/zeitplan.ts), der
 * Essenszeit und den laufenden Timern.
 *
 * Ein Plan gilt nur, solange man mitkommt: Wer beim jetzigen Schritt
 * später dran ist als geplant, sieht alles Weitere um so viel später. Ist
 * keine Essenszeit gewählt, zählt der jetzige Schritt als Anfang.
 */
import type { EntfalteterSchritt } from './kochseiten';
import type { Zeitplan } from './zeitplan';

export type Ablaufzeile = {
	/** Eindeutig in der Liste: Ein Schritt kann zwei laufende Uhren haben. */
	schluessel: string;
	/** Id des Schritts, `essen` für das Essen. */
	id: string;
	art: 'laeuft' | 'kommt' | 'essen';
	/** Zeitpunkt in ms: bei `laeuft` das Ende, sonst der Anfang. */
	um: number;
};

/** So viele kommende Schritte stehen höchstens da. */
const VORSCHAU = 2;

/** Laufen zwei Schritte übereinander? Nur dann sagt die Uhr mehr als die Reihenfolge. */
export const hat_nebeneinander = (p: Zeitplan) =>
	p.zeilen.some((a, i) => p.zeilen.some((b, j) => i < j && a.von_s < b.bis_s && b.von_s < a.bis_s));

export function kochablauf(o: {
	schritte: readonly EntfalteterSchritt[];
	plan: Zeitplan;
	/** Stelle des Schritts auf dem Schirm. -1: noch bei den Zutaten. */
	stelle: number;
	/** Seit wann er dort steht. */
	seit: number;
	essen: number | null;
	timer: readonly { id: string; schritt: string; ende: number | null; fertig: boolean }[];
}): Ablaufzeile[] {
	const { schritte, plan, stelle } = o;
	const hier = schritte[stelle]?.id;
	const laufend = o.timer
		// Einen Schritt, den es nicht mehr gibt, kann diese Liste nicht benennen. Seine Uhr steht oben.
		.filter((t) => t.ende !== null && !t.fertig && t.schritt !== hier && schritte.some((s) => s.id === t.schritt))
		.map((t): Ablaufzeile => ({ schluessel: `timer-${t.id}`, id: t.schritt, art: 'laeuft', um: t.ende! }))
		.sort((a, b) => a.um - b.um);
	if (laufend.length === 0 && !hat_nebeneinander(plan)) return [];

	const von = (i: number) => (plan.zeilen[i]?.von_s ?? 0) * 1000;
	const nach_schritt = o.seit - von(Math.max(0, stelle));
	const beginn = o.essen === null ? nach_schritt : Math.max(o.essen - plan.gesamt_s * 1000, nach_schritt);
	const kommend = plan.zeilen
		.map((z, i): Ablaufzeile & { i: number } => ({ i, schluessel: z.id, id: z.id, art: 'kommt', um: beginn + z.von_s * 1000 }))
		.filter((z) => z.i > stelle && !laufend.some((l) => l.id === z.id))
		.sort((a, b) => a.um - b.um || a.i - b.i)
		.slice(0, VORSCHAU)
		.map(({ i: _, ...z }) => z);
	return [...laufend, ...kommend, { schluessel: 'essen', id: 'essen', art: 'essen', um: beginn + plan.gesamt_s * 1000 }];
}
