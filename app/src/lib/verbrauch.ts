/**
 * „Was ist verbraucht?“ nach dem Kochen (2026-12-14): was Server
 * (lib/server/verbrauch.ts) und Blatt (VerbrauchBlatt.svelte) gemeinsam
 * brauchen.
 */
import { menge_zeigen } from './menge';

/** Eine Vorratszeile, aus der genommen werden kann, in der Reihenfolge des Entnehmens. */
export type Lager = { ort: string | null; /** Name des Orts (lib/server/verbrauch.ts). */ wo?: string; menge: number };
export type VerbrauchPosten = {
	lebensmittelId: string;
	name: string;
	einheit: string;
	/** Was im Rezept steht. */
	rezept: number;
	lager: Lager[];
};
export type Verbrauch = {
	id: string;
	titel: string;
	posten: VerbrauchPosten[];
	/** Im Vorrat, aber mit einer Einheit, die Styr nicht umrechnet, oder ohne Menge im Rezept. */
	unklar: { lebensmittelId: string; name: string }[];
};

const runden = (x: number) => Math.round(x * 1000) / 1000;

export const bestand = (lager: Lager[]) => runden(lager.reduce((s, l) => s + l.menge, 0));

/** Wie viel aus welcher Zeile: der Reihe nach, nie mehr als da ist. */
export function verteilen<T extends { menge: number }>(lager: T[], menge: number): { aus: T; menge: number }[] {
	const teile: { aus: T; menge: number }[] = [];
	let offen = menge;
	for (const l of lager) {
		const n = runden(Math.min(offen, l.menge));
		if (!(n > 0)) continue;
		teile.push({ aus: l, menge: n });
		offen = runden(offen - n);
	}
	return teile;
}

/** „danach 250 g“, „Küche, danach 0,25 l“, „danach leer · im Rezept 750 g“. */
export function danach_text(p: VerbrauchPosten, menge: number | null): string {
	const alles = bestand(p.lager);
	if (menge === null || menge <= 0) return `bleibt bei ${menge_zeigen(alles, p.einheit)}`;
	const teile = verteilen(p.lager, menge);
	// Liegt es an mehreren Orten, zählt der Rest dort, wo genommen wird.
	const rest = runden(teile.reduce((s, t) => s + t.aus.menge - t.menge, 0));
	const orte = [...new Set(teile.map((t) => t.aus.wo ?? 'Sonstiges'))].join(' und ');
	const danach = `danach ${rest > 0 ? menge_zeigen(rest, p.einheit) : 'leer'}`;
	return (
		(p.lager.length > 1 ? `${orte}, ${danach}` : danach) +
		(menge !== p.rezept ? ` · im Rezept ${menge_zeigen(p.rezept, p.einheit)}` : '')
	);
}
