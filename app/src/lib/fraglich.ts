/**
 * Was nach dem Lesen eines Fotos oder Textes noch jemand nachsehen soll
 * (`Rezeptdokument.fraglich`). Ein Vermerk nennt einen Schritt oder eine
 * Zutat mit ihrer Id, oder `titel` und `portionen`. Er geht, sobald jemand
 * die Stelle bestätigt oder ändert.
 */
import { gleich } from './rezept_abgleich';
import { alle_zutaten, nur_vorhandenes, type Rezeptdokument, type Zutatzeile } from './rezept_dokument';

/** Fassungen und Datensätze im Gerät von früher kennen das Feld nicht. */
const vermerke = (d: Rezeptdokument): readonly string[] => d.fraglich ?? [];

export const ist_fraglich = (d: Rezeptdokument, was: string): boolean => vermerke(d).includes(was);

export const bestaetigen = (d: Rezeptdokument, was: string): Rezeptdokument =>
	ist_fraglich(d, was) ? { ...d, fraglich: d.fraglich.filter((x) => x !== was) } : d;

/** Die Stelle selbst, ohne das, was an ihr hängt: Eine neue Zutat bestätigt nicht den Satz darüber. */
function stelle(d: Rezeptdokument, was: string): unknown {
	if (was === 'titel') return d.titel;
	if (was === 'portionen') return d.portionen;
	const s = d.schritte.find((x) => x.id === was);
	if (s) return [s.text, s.dauer_s, s.grad, s.hitze];
	const z = alle_zutaten(d).find((x) => x.id === was);
	return z && [z.name, z.menge, z.einheit];
}

/** Nach einer Änderung von `vorher` zu `nachher`: Was sich geändert hat, ist angesehen, und was weg ist, braucht keinen Vermerk. */
export function geaendertes_bestaetigen(vorher: Rezeptdokument, nachher: Rezeptdokument): Rezeptdokument {
	const alt = vermerke(nachher);
	if (alt.length === 0) return nachher;
	const schon = new Set(vermerke(vorher));
	const neu = nur_vorhandenes(nachher, alt).filter((x) => !schon.has(x) || gleich(stelle(vorher, x), stelle(nachher, x)));
	return neu.length === alt.length ? nachher : { ...nachher, fraglich: neu };
}

/** Was schlecht zu lesen war, in Worten, das Erste im Rezept zuerst. */
export function fragliches_in_worten(d: Rezeptdokument): string[] {
	const f = new Set(vermerke(d));
	const zutat = (z: Zutatzeile) => (f.has(z.id) ? [z.name] : []);
	return [
		...(f.has('titel') ? ['Name'] : []),
		...(f.has('portionen') ? ['Portionen'] : []),
		...d.zutaten.flatMap(zutat),
		...d.schritte.flatMap((s, i) => [...(f.has(s.id) ? [`Schritt ${i + 1}`] : []), ...s.zutaten.flatMap(zutat)])
	];
}

/** Wo man nachsehen muss, in der Reihenfolge des Rezepts: `titel` ist die Seite mit Name, Portionen und losen Zutaten. */
export function fragliche_seiten(d: Rezeptdokument): string[] {
	const f = new Set(vermerke(d));
	if (f.size === 0) return [];
	const vorn = f.has('titel') || f.has('portionen') || d.zutaten.some((z) => f.has(z.id));
	return [...(vorn ? ['titel'] : []), ...d.schritte.filter((s) => f.has(s.id) || s.zutaten.some((z) => f.has(z.id))).map((s) => s.id)];
}
