/**
 * Die Läden, in denen man einkauft (2026-12-04). Wie die Kategorien eine
 * feste Liste im Code: Ein neuer Laden ist eine Zeile hier, keine
 * Verwaltungsseite. `ort` geht über die Schnittstelle mit hinaus (für
 * eine Erinnerung am Laden). `schluessel` steht in `lebensmittel.laden`, in der
 * Adresse (`/liste?laden=aldi`) und in der Schnittstelle.
 *
 * Ein Lebensmittel ohne Laden gibt es überall – das ist der Normalfall.
 * Zugeordnet wird nur, was es nur in einem der beiden gibt.
 */
export const laeden = [
	{ schluessel: 'edeka', name: 'EDEKA', ort: 'EDEKA' },
	{ schluessel: 'aldi', name: 'ALDI', ort: 'ALDI' }
] as const;

export type Laden = (typeof laeden)[number];

export const ist_laden = (wert: unknown): wert is Laden['schluessel'] =>
	laeden.some((l) => l.schluessel === wert);

export const laden_von = (schluessel: string | null | undefined): Laden | undefined =>
	laeden.find((l) => l.schluessel === schluessel);

/** Gehört ein Posten mit diesem Laden auf den Zettel für `filter`? Ohne Filter: alles. */
export const gilt_fuer = (posten_laden: string | null, filter: string | null | undefined) =>
	!filter || !posten_laden || posten_laden === filter;

/**
 * „Milch von ALDI“, „2 l Milch bei Aldi“, „Parmesan @edeka“ (2026-12-06):
 * Der Laden am Ende der Eingabe wird abgetrennt und gilt für das
 * Lebensmittel, wie die Zuordnung im Menü. Nur mit Vorwort oder `@`,
 * damit ein Name, der zufällig auf „aldi“ endet, ein Name bleibt.
 * Vorher landete „Milch von aldi“ als eigener Posten auf der Liste.
 */
const vorworte = ['bei', 'beim', 'von', 'vom', 'im', 'für', 'fuer', 'aus dem', 'aus der', 'aus'];

export function laden_abtrennen(text: string): { rest: string; laden: Laden['schluessel'] | null } {
	const namen = laeden.flatMap((l) => [l.schluessel, l.name.toLowerCase()]);
	const muster = new RegExp(
		`(?:\\s+(?:${vorworte.join('|')})\\s+|\\s*@\\s*)(${namen.join('|')})\\s*[.!]?\\s*$`,
		'i'
	);
	const treffer = text.match(muster);
	if (!treffer || treffer.index === undefined) return { rest: text, laden: null };
	const rest = text.slice(0, treffer.index).trim();
	// „bei ALDI“ allein ist kein Posten.
	if (!rest) return { rest: text, laden: null };
	const laden = laeden.find((l) => [l.schluessel, l.name.toLowerCase()].includes(treffer[1].toLowerCase()));
	return { rest, laden: laden?.schluessel ?? null };
}
