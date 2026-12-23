/**
 * Was man in der Küche tut (2026-12-23). Im Editor und an der Waage
 * beginnt ein Schritt mit einem Verb; Styr macht daraus einen Satz, den
 * man frei ändern kann, und kennt den üblichen Platz dazu.
 */
export type Verb = {
	name: string;
	/** Das Ende des Satzes: „Zwiebel und Knoblauch“ + „schneiden“. */
	satz: string;
	platz: string | null;
	laeuft_allein: boolean;
};

const v = (name: string, platz: string | null = null, laeuft_allein = false, satz = name.toLocaleLowerCase('de')): Verb => ({
	name,
	satz,
	platz,
	laeuft_allein
});

export const VERBEN: readonly Verb[] = [
	v('Schneiden'),
	v('Mischen'),
	v('Kneten'),
	v('Anbraten', 'herd'),
	v('Köcheln', 'herd', true, 'köcheln lassen'),
	v('Backen', 'ofen', true),
	v('Ruhen', null, true, 'ruhen lassen'),
	v('Kochen', 'herd', true),
	v('Dazugeben', 'herd'),
	v('Verrühren'),
	v('Pürieren'),
	v('Abschmecken'),
	v('Schmelzen', 'herd'),
	v('Vorheizen', 'ofen', true),
	v('Kühlen', 'kühlschrank', true, 'kalt stellen'),
	v('Schichten'),
	v('Anrichten')
];

export const verb_finden = (name: string): Verb | null => {
	const n = name.trim().toLocaleLowerCase('de');
	return VERBEN.find((x) => x.name.toLocaleLowerCase('de') === n) ?? null;
};

const gross = (t: string) => t.charAt(0).toLocaleUpperCase('de') + t.slice(1);

/** „Zwiebel, Öl und Hackfleisch anbraten.“, ohne Zutaten „Alles anbraten.“ */
export function satz_bauen(verb: Verb, zutaten: readonly string[]): string {
	if (verb.name === 'Vorheizen') return 'Ofen vorheizen.';
	const namen = [...new Set(zutaten.map((z) => z.trim()).filter(Boolean))];
	const was = namen.length > 1 ? `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}` : (namen[0] ?? 'Alles');
	return gross(`${was} ${verb.satz}.`);
}
