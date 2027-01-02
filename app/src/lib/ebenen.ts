/** In Styr ist jeder Bereich eine Liste. Darunter liegen etwa Rezept und Rezepteditor. */
import { ohne_basis } from './pfad';

export const ort = (u: URL) => ohne_basis(u.pathname);
export const ebene = (pfad: string) => pfad.split('/').filter(Boolean).length;

export function ohne_bewegung(von: string, nach: string): boolean {
	// Die Rezeptliste bleibt in der geteilten Ansicht stehen. Im niedrigen Fenster fehlt die Spalte.
	return von.startsWith('/rezepte') && nach.startsWith('/rezepte') && matchMedia('(min-width: 1100px) and (min-height: 500px)').matches;
}
