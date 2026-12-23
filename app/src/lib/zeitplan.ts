/**
 * Der Zeitplan eines Rezepts (2026-12-23): Wann beginnt welcher Schritt,
 * damit alles zusammen fertig ist?
 *
 * Gerechnet wird vom Essen zurück. Jeder Schritt liegt so spät wie
 * möglich, damit nichts kalt wird oder unnötig wartet. Es gelten:
 *
 * - Ein Schritt endet, bevor beginnt, was auf ihn wartet (`nach`).
 * - Man hat zwei Hände: Schritte, die nicht allein laufen, liegen nie
 *   übereinander.
 * - Im Ofen läuft eines nach dem anderen. Der Herd hat mehrere Platten.
 *
 * Ohne Zeitangabe zählt ein Schritt fünf Minuten und gilt als geschätzt.
 */
import { hat_kreis, vorgaenger, type Rezeptschritt } from './rezept_dokument';

export const SCHAETZUNG_S = 300;

export type Planschritt = Pick<Rezeptschritt, 'id' | 'dauer_s' | 'laeuft_allein' | 'platz' | 'nach'>;
export type Planzeile = { id: string; von_s: number; bis_s: number; geschaetzt: boolean };
export type Zeitplan = {
	/** In der Reihenfolge der Schritte, in Sekunden seit dem Anfang. */
	zeilen: Planzeile[];
	gesamt_s: number;
	/** Wie lange man selbst zu tun hat. */
	selbst_s: number;
};

type Belegt = { von: number; bis: number };

/** Das späteste Ende bis `bis`, bei dem `dauer` in keine der belegten Zeiten fällt. */
function spaetestes_ende(bis: number, dauer: number, belegt: Belegt[]): number {
	let ende = bis;
	for (let geschoben = true; geschoben; ) {
		geschoben = false;
		for (const b of belegt)
			if (ende - dauer < b.bis && ende > b.von) {
				ende = b.von;
				geschoben = true;
			}
	}
	return ende;
}

export function zeitplan(schritte: readonly Planschritt[]): Zeitplan {
	let vor = vorgaenger(schritte);
	// Kann nach `dokument_pruefen()` nicht sein; ein Plan der Reihe nach ist besser als keiner.
	if (hat_kreis(vor)) vor = schritte.map((_, i) => (i > 0 ? [i - 1] : []));
	const danach: number[][] = schritte.map(() => []);
	vor.forEach((v, i) => v.forEach((j) => danach[j].push(i)));

	const haende: Belegt[] = [];
	const ofen: Belegt[] = [];
	const lage: (Belegt | undefined)[] = schritte.map(() => undefined);
	const dauer = (i: number) => schritte[i].dauer_s ?? SCHAETZUNG_S;

	for (let offen = schritte.length; offen > 0; offen--) {
		// Von allen, deren Nachfolger schon liegen, der mit dem spätesten Ende.
		let beste = -1;
		let ende = -Infinity;
		for (let i = schritte.length - 1; i >= 0; i--) {
			if (lage[i] || danach[i].some((j) => !lage[j])) continue;
			const belegt = [...(schritte[i].laeuft_allein ? [] : haende), ...(schritte[i].platz === 'ofen' ? ofen : [])];
			const e = spaetestes_ende(Math.min(0, ...danach[i].map((j) => lage[j]!.von)), dauer(i), belegt);
			if (e > ende) {
				beste = i;
				ende = e;
			}
		}
		const b = { von: ende - dauer(beste), bis: ende };
		lage[beste] = b;
		if (!schritte[beste].laeuft_allein) haende.push(b);
		if (schritte[beste].platz === 'ofen') ofen.push(b);
	}

	const anfang = Math.min(0, ...lage.map((l) => l!.von));
	return {
		zeilen: schritte.map((s, i) => ({
			id: s.id,
			von_s: lage[i]!.von - anfang,
			bis_s: lage[i]!.bis - anfang,
			geschaetzt: s.dauer_s === null
		})),
		gesamt_s: 0 - anfang,
		selbst_s: haende.reduce((summe, b) => summe + b.bis - b.von, 0)
	};
}

/* --- Rezepte im Rezept ----------------------------------------------- */

/** Der Ablauf eines Rezepts, das an einem Schritt steht, entfaltet. `nach` nennt nur Schritte darin. */
export type Ablaufschritt = Omit<Planschritt, 'nach'> & { nach: string[] };

/**
 * Der Zeitplan für den Editor: Ein Schritt, der für ein anderes Rezept
 * steht, dauert so lange wie dieses, mit allem, was darin nebeneinander
 * läuft. Gerechnet wird wie beim Kochen über alle Schritte einzeln, gezeigt
 * wird ein Block vom ersten Anfang bis zum letzten Ende.
 */
export function zeitplan_mit_rezepten(schritte: readonly Rezeptschritt[], ablauf_von: (rezeptId: string) => readonly Ablaufschritt[] | undefined): Zeitplan {
	const innen = schritte.map((s) => (s.unterrezept && ablauf_von(s.unterrezept.id)) || []);
	if (innen.every((a) => a.length === 0)) return zeitplan(schritte);

	const kennung = (i: number, id: string) => `${schritte[i].id}/${id}`;
	/** Text, Zutaten oder ein Foto neben dem Rezept: Das ist ein eigener Schritt danach. */
	const eigenes = (s: Rezeptschritt) => !!s.text || s.zutaten.length > 0 || s.bildId !== null;
	const enden = (i: number): string[] => {
		if (innen[i].length === 0 || eigenes(schritte[i])) return [schritte[i].id];
		const erwartet = new Set(innen[i].flatMap((x) => x.nach));
		return innen[i].filter((x) => !erwartet.has(x.id)).map((x) => kennung(i, x.id));
	};
	let vor = vorgaenger(schritte);
	if (hat_kreis(vor)) vor = schritte.map((_, i) => (i > 0 ? [i - 1] : []));
	const einzeln = schritte.flatMap((s, i): (Planschritt & { gruppe: number })[] => {
		const davor = vor[i].flatMap(enden);
		if (innen[i].length === 0) return [{ ...s, nach: davor, gruppe: i }];
		const erwartet = new Set(innen[i].flatMap((x) => x.nach));
		return [
			...innen[i].map((x) => ({
				...x,
				id: kennung(i, x.id),
				nach: x.nach.length > 0 ? x.nach.map((n) => kennung(i, n)) : davor,
				gruppe: i
			})),
			...(eigenes(s) ? [{ ...s, nach: innen[i].filter((x) => !erwartet.has(x.id)).map((x) => kennung(i, x.id)), gruppe: i }] : [])
		];
	});
	const plan = zeitplan(einzeln);
	return {
		...plan,
		zeilen: schritte.map((s, i) => {
			const eigene = plan.zeilen.filter((_, j) => einzeln[j].gruppe === i);
			return {
				id: s.id,
				von_s: Math.min(...eigene.map((z) => z.von_s)),
				bis_s: Math.max(...eigene.map((z) => z.bis_s)),
				geschaetzt: eigene.some((z) => z.geschaetzt)
			};
		})
	};
}
