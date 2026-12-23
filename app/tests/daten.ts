/**
 * Ein glaubwuerdiger Haushalt: was in einer Familie wirklich im Schrank
 * steht und in Rezepten vorkommt. Alles laeuft ueber die echten
 * Wege, nicht ueber direktes Einfuegen – so wird auch
 * die Zerlegung ("500 g Mehl") und das Finden-oder-Anlegen mitgetestet.
 */
import { aktion, rezept_aus_text } from './hilfe';
import { actions as vorratAktionen } from '../src/routes/vorrat/+page.server';

/** Was im Schrank liegt: [Eingabe, Ort]. */
export const vorratsliste: [string, string][] = [
	['1 l Milch', 'kueche'],
	['10 Eier', 'kueche'],
	['250 g Butter', 'kueche'],
	['200 g Käse', 'kueche'],
	['500 g Mehl', 'hwr'],
	['500 g Spaghetti', 'hwr'],
	['2 Dosen Tomaten', 'hwr'],
	['1 kg Zucker', 'hwr'],
	['1 kg Kartoffeln', 'Keller'],
	['3 Zwiebeln', 'Keller'],
	['500 g Hackfleisch', 'tiefkuehler'],
	['1 Packung Salz', 'hwr']
];

export type Rezeptvorgabe = { titel: string; zutaten: string[]; anleitung: string };

export const rezepte: Rezeptvorgabe[] = [
	{
		titel: 'Pfannkuchen',
		zutaten: ['250 g Mehl', '500 ml Milch', '3 Eier', '1 EL Zucker', '20 g Butter'],
		anleitung: 'Teig rühren, 15 Minuten ruhen lassen, portionsweise ausbacken.'
	},
	{
		titel: 'Spaghetti Bolognese',
		zutaten: ['400 g Spaghetti', '500 g Hackfleisch', '2 Dosen Tomaten', '2 Zwiebeln'],
		anleitung: 'Zwiebeln und Hack anbraten, Tomaten dazu, 20 Minuten köcheln.'
	},
	{
		titel: 'Rührei',
		zutaten: ['4 Eier', '50 ml Milch', '10 g Butter'],
		anleitung: 'Eier mit Milch verquirlen und in Butter stocken lassen.'
	},
	{
		titel: 'Kartoffelauflauf',
		zutaten: ['1 kg Kartoffeln', '200 g Käse', '200 ml Sahne', '2 Zwiebeln'],
		anleitung: 'Kartoffeln scheiben, schichten, mit Sahne übergießen, 45 Minuten backen.'
	},
	{
		titel: 'Linsensuppe',
		zutaten: ['300 g Linsen', '2 Karotten', '2 Zwiebeln', '1 l Gemüsebrühe'],
		anleitung: 'Gemüse würfeln, mit Linsen in der Brühe 30 Minuten weich kochen.'
	},
	{
		titel: 'Tomatensalat',
		zutaten: ['4 Tomaten', '2 Zwiebeln', '2 EL Öl'],
		anleitung: 'Tomaten und Zwiebel schneiden, mit Öl anmachen.'
	}
];

export async function vorrat_anlegen() {
	for (const [eingabe, ort] of vorratsliste) {
		await aktion(vorratAktionen, 'hinzufuegen', { eingabe, ort });
	}
}

/** Legt alle Rezepte mit ihren Zutaten und der Zubereitung an. */
export async function rezepte_anlegen(auswahl: Rezeptvorgabe[] = rezepte) {
	for (const r of auswahl) await rezept_aus_text(r);
}
