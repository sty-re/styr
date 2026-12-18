/**
 * Die Reihenfolge entspricht dem Weg durch den Laden, nicht dem
 * Alphabet: Obst und Gemuese liegen vorn, Tiefkuehl zuletzt, damit
 * nichts auftaut. Die Einkaufsliste wird genau so sortiert.
 */
export const kategorien = [
	{ schluessel: 'obst-gemuese', name: 'Obst & Gemüse' },
	{ schluessel: 'backwaren', name: 'Backwaren' },
	{ schluessel: 'molkerei', name: 'Kühlregal' },
	{ schluessel: 'fleisch-fisch', name: 'Fleisch & Fisch' },
	{ schluessel: 'vorratsschrank', name: 'Vorratsschrank' },
	{ schluessel: 'suessigkeiten', name: 'Süßigkeiten' },
	{ schluessel: 'getraenke', name: 'Getränke' },
	{ schluessel: 'haushalt', name: 'Haushalt' },
	{ schluessel: 'tiefkuehl', name: 'Tiefkühl' },
	{ schluessel: 'sonstiges', name: 'Sonstiges' }
] as const;

/**
 * Süßigkeiten kauft man nach Lust, nicht nach Bestand (Entscheidung vom 2026-12-13):
 * Sie stehen nie unter „Braucht Nachschub“, und die Station setzt sie
 * nicht von selbst auf die Liste. Von Hand geht es weiter.
 */
export const ohne_nachschub = (schluessel: string) => schluessel === 'suessigkeiten';

export const kategorie_name = (schluessel: string) =>
	kategorien.find((k) => k.schluessel === schluessel)?.name ?? 'Sonstiges';

export const kategorie_rang = (schluessel: string) => {
	const i = kategorien.findIndex((k) => k.schluessel === schluessel);
	return i === -1 ? kategorien.length : i;
};
