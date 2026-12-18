/**
 * Die obersten Bereiche von Styr.
 *
 * Fünf, die Grenze aus tab-bars.md: "aim for a default list of five or
 * fewer to preserve continuity between compact and regular view sizes".
 * Ein sechster Bereich ginge nicht mehr ohne "Mehr"-Tab, und "Avoid
 * overflow tabs" gilt. Einstellungen gehören deshalb nicht hierher,
 * sondern an die Plakette im Seitenkopf – eine Tab-Leiste navigiert,
 * sie handelt nicht.
 *
 * Seit dem 2026-12-06 steht **Heute** vorn, und die Aufgaben sind ganz
 * entfernt (Entscheidung: Die vier Bereiche ums Essen greifen
 * ineinander, die Aufgaben gehörten zu keinem davon).
 *
 * Die Reihenfolge danach (2026-12-14, Entwurf „A“): Was gibt es
 * (Essen), was brauchen wir (Liste), was haben wir (Vorrat), und am
 * Rand das Nachschlagewerk (Rezepte). Die Liste steht in der Mitte, weil
 * man sie unterwegs mit einer Hand bedient. Hervorgehoben ist sie nicht:
 * Ein gefüllter Knopf in der Mitte hieße „Neu“ und sähe immer gewählt aus.
 */
export type Bereich = {
	pfad: string;
	name: string;
	symbol: 'heute' | 'liste' | 'vorrat' | 'essen' | 'rezepte';
};

export const bereiche: Bereich[] = [
	{ pfad: '/heute', name: 'Heute', symbol: 'heute' },
	{ pfad: '/essen', name: 'Essen', symbol: 'essen' },
	{ pfad: '/liste', name: 'Liste', symbol: 'liste' },
	{ pfad: '/vorrat', name: 'Vorrat', symbol: 'vorrat' },
	{ pfad: '/rezepte', name: 'Rezepte', symbol: 'rezepte' }
];
