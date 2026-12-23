/**
 * „Was ist das?“ (2026-12-23): Etwas liegt auf der Waage, und Styr rät den
 * Namen. Rein und ohne Datenbank; was Styr weiß, sammelt
 * lib/server/aufnahme_wissen.ts.
 *
 * In dieser Reihenfolge zählt: wie nah das Gewicht an üblichen Mengen
 * dieses Lebensmittels liegt, was mit den schon genannten Zutaten oft
 * zusammen vorkommt, was in g oder kg im Vorrat liegt, was gerade gekauft
 * oder angebrochen wurde. Beim Nachkochen steht davor, was das Rezept noch
 * verlangt.
 */
import { falten } from './eingabe';
import { VERBEN } from './verben';

export type Kandidat = {
	name: string;
	/** Mengen dieses Lebensmittels in Rezepten, in g. */
	mengen_g: number[];
	/** In welchen Rezepten es steht. */
	rezepte: string[];
	/** Im Vorrat in g oder kg, als g. null: nicht da oder anders gezählt. */
	vorrat_g: number | null;
	/** Vor so vielen Tagen gekauft oder zuletzt etwas davon genommen. null: lange her. */
	tage_her: number | null;
};

export type Lage = {
	/** Was gerade auf der Waage liegt. null: es wird getippt, nicht gewogen. */
	g: number | null;
	/** Namen, die in dieser Aufnahme schon vorkommen. */
	genannt: readonly string[];
	/** Was gerade eben gewogen wurde: steht nie vorn. */
	zuletzt?: string | null;
	/** Beim Nachkochen: was noch fehlt, das Nächste zuerst. */
	erwartet?: readonly { name: string; g: number | null }[];
};

const VORSCHLAEGE = 8;

/** 1 bei gleichem Gewicht, bei 30 % daneben noch gut halb so viel, beim Doppelten fast nichts. */
const naehe = (g: number, menge: number) => Math.exp(-((Math.log(g / menge) / 0.4) ** 2));

export function namen_vorschlagen(kandidaten: readonly Kandidat[], lage: Lage, hoechstens = VORSCHLAEGE): string[] {
	const genannt = new Set(lage.genannt.map(falten));
	const rezepte_mit_genannten = new Set(kandidaten.filter((k) => genannt.has(falten(k.name))).flatMap((k) => k.rezepte));

	const bewertet = kandidaten.map((k) => {
		let punkte = 0;
		if (lage.g !== null && lage.g > 0 && k.mengen_g.length > 0) {
			const nah = k.mengen_g.filter((m) => m > 0).map((m) => naehe(lage.g!, m));
			// Die beste Menge zählt am meisten, wie oft sie vorkommt ein wenig.
			punkte += 4 * (0.8 * Math.max(0, ...nah) + (0.2 * nah.reduce((a, b) => a + b, 0)) / Math.max(nah.length, 1));
		}
		if (rezepte_mit_genannten.size > 0)
			punkte += (2 * k.rezepte.filter((r) => rezepte_mit_genannten.has(r)).length) / rezepte_mit_genannten.size;
		// Mehr wiegen, als da war, geht nicht. Ein Rest von 10 % ist ungenau gezählt.
		if (k.vorrat_g !== null && k.vorrat_g > 0) punkte += lage.g !== null && lage.g > k.vorrat_g * 1.1 ? 0.2 : 1;
		if (k.tage_her !== null) punkte += 0.7 * Math.exp(-k.tage_her / 7);
		if (genannt.has(falten(k.name))) punkte *= 0.4;
		return { name: k.name, punkte };
	});

	const erwartet = (lage.erwartet ?? [])
		.map((e, i) => ({ name: e.name, punkte: (lage.g !== null && e.g ? 3 * naehe(lage.g, e.g) : 0) + 1 / (i + 1) }))
		.sort((a, b) => b.punkte - a.punkte);

	const namen: string[] = [];
	const schon = new Set<string>();
	for (const x of [
		...erwartet,
		...bewertet.filter((x) => x.punkte > 0).sort((a, b) => b.punkte - a.punkte || a.name.localeCompare(b.name, 'de'))
	]) {
		const f = falten(x.name);
		if (schon.has(f)) continue;
		schon.add(f);
		namen.push(x.name);
	}
	// Dasselbe zweimal hintereinander wiegt kaum jemand.
	if (lage.zuletzt && namen.length > 1 && falten(namen[0]) === falten(lage.zuletzt)) namen.splice(1, 0, namen.shift()!);
	return namen.slice(0, hoechstens);
}

/** Suche für die Bildschirmtastatur: Wortanfänge zuerst, was oft vorkommt vor Seltenem. */
export function namen_suchen(kandidaten: readonly Kandidat[], suche: string, hoechstens = VORSCHLAEGE): string[] {
	const s = falten(suche.trim());
	if (!s) return [];
	const stelle = (name: string) => {
		const f = falten(name);
		return f.startsWith(s) ? 0 : f.split(/[\s-]+/).some((w) => w.startsWith(s)) ? 1 : f.includes(s) ? 2 : 3;
	};
	return kandidaten
		.map((k) => ({ name: k.name, wo: stelle(k.name), oft: k.rezepte.length }))
		.filter((x) => x.wo < 3)
		.sort((a, b) => a.wo - b.wo || b.oft - a.oft || a.name.localeCompare(b.name, 'de'))
		.slice(0, hoechstens)
		.map((x) => x.name);
}

/* --- „Und jetzt?“ ----------------------------------------------------- */

/** Was nach einem Handgriff oft kommt. */
const DANACH: Record<string, string[]> = {
	Schneiden: ['Anbraten', 'Dazugeben', 'Mischen'],
	Mischen: ['Kneten', 'Backen', 'Ruhen'],
	Verrühren: ['Dazugeben', 'Backen', 'Kochen'],
	Kneten: ['Ruhen', 'Backen'],
	Ruhen: ['Kneten', 'Backen', 'Schneiden'],
	Anbraten: ['Dazugeben', 'Köcheln', 'Schneiden'],
	Dazugeben: ['Köcheln', 'Verrühren', 'Abschmecken'],
	Köcheln: ['Abschmecken', 'Schneiden', 'Kochen'],
	Kochen: ['Abschmecken', 'Mischen'],
	Schichten: ['Backen'],
	Vorheizen: ['Mischen', 'Schneiden'],
	Backen: ['Anrichten', 'Ruhen'],
	Abschmecken: ['Anrichten']
};
/** Die sechs, die immer gleich zu sehen sind, wenn sonst nichts dafür spricht. */
const UEBLICH = ['Schneiden', 'Mischen', 'Anbraten', 'Köcheln', 'Kneten', 'Backen'];

/** Verben, das wahrscheinlichste zuerst. `gezaehlt`: wie oft der Haushalt mit diesen Zutaten was getan hat. */
export function verben_vorschlagen(davor: string | null, gezaehlt: ReadonlyMap<string, number> = new Map()): string[] {
	const summe = [...gezaehlt.values()].reduce((a, b) => a + b, 0);
	const danach = DANACH[davor ?? ''] ?? [];
	const punkte = (name: string) => {
		const d = danach.indexOf(name);
		const u = UEBLICH.indexOf(name);
		return (summe > 0 ? (3 * (gezaehlt.get(name) ?? 0)) / summe : 0) + (d >= 0 ? 1.2 - d * 0.3 : 0) + (u >= 0 ? 0.5 - u * 0.05 : 0) - (name === davor ? 1 : 0);
	};
	return VERBEN.map((v, i) => ({ name: v.name, p: punkte(v.name), i }))
		.sort((a, b) => b.p - a.p || a.i - b.i)
		.map((x) => x.name);
}
