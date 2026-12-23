/** „Sätze glätten“ (lib/saetze_glaetten.ts): Durch kommt nur, was genau dasselbe sagt. */
import { describe, expect, it } from 'vitest';
import { sagt_dasselbe, vorschlaege_annehmen, vorschlaege_pruefen } from '#lib/saetze_glaetten';
import { neue_zutat, neuer_schritt, neues_dokument } from '#lib/rezept_dokument';

const zutaten = [{ id: 'z', name: 'Zwiebeln' }, { id: 't', name: 'Tomaten' }, { id: 'o', name: 'Olivenöl' }, { id: 'p', name: 'Petersilie' }];
const geht = (alt: string, neu: string) => sagt_dasselbe(alt, neu, zutaten);

describe('Sagt dasselbe', () => {
	it.each([
		['die zwiebeln dann noch schneiden und so in Olivenöl anbraten für 5 min', 'Zwiebeln schneiden und 5 min in Olivenöl anbraten.', false],
		['Die Zwiebeln dann schneiden und in Olivenöl für 5 Minuten anbraten', 'Zwiebeln schneiden und 5 Minuten in Olivenöl anbraten.', true],
		['Tomaten dazu tun, 45 Minuten köcheln.', 'Die Tomaten dazugeben und 45 Minuten köcheln.', true],
		['Tomaten dazu tun, 45 Minuten köcheln.', 'Dann die Tomaten dazutun. 45 Minuten köcheln.', true],
		['Im Ofen bei 180 °C Umluft 20 Minuten backen', '20 Minuten bei 180 °C Umluft im Ofen backen.', true]
	])('%s → %s: %s', (alt, neu, soll) => expect(geht(alt, neu)).toBe(soll));

	it.each([
		['andere Zeit', 'Tomaten 45 Minuten köcheln.', 'Tomaten 40 Minuten köcheln.'],
		['Zeit weg', 'Tomaten 45 Minuten köcheln.', 'Tomaten köcheln.'],
		['andere Schreibweise der Zeit', 'Tomaten eine halbe Stunde köcheln.', 'Tomaten 30 Minuten köcheln.'],
		['andere Temperatur', 'Bei 180 °C backen.', 'Bei 200 °C backen.'],
		['andere Hitze', 'Zwiebeln bei mittlerer Hitze anbraten.', 'Zwiebeln bei starker Hitze anbraten.'],
		['Menge dazu', 'Zwiebeln schneiden.', '2 Zwiebeln schneiden.'],
		['Zahlwort dazu', 'Zwiebeln schneiden.', 'Zwei Zwiebeln schneiden.'],
		['Zutat dazu, die das Rezept kennt', 'Tomaten dazugeben.', 'Tomaten und Petersilie dazugeben.'],
		['Zutat dazu, die es nicht kennt', 'Tomaten dazugeben.', 'Tomaten und Basilikum dazugeben.'],
		['neue Zutat am Satzanfang', 'Tomaten dazugeben.', 'Tomaten dazugeben. Basilikum darüber.'],
		['Zutat weg', 'Zwiebeln und Tomaten anbraten.', 'Zwiebeln anbraten.'],
		['Verneinung weg', 'Tomaten nicht umrühren.', 'Tomaten umrühren.'],
		['Deckel weg', 'Zugedeckt köcheln.', 'Köcheln.'],
		['Umbruch', 'Tomaten dazugeben.', 'Tomaten\ndazugeben.'],
		['HTML', 'Tomaten dazugeben.', 'Tomaten <b>dazugeben</b>.'],
		['leer', 'Tomaten dazugeben.', ' ']
	])('verwirft: %s', (_, alt, neu) => expect(geht(alt, neu)).toBe(false));
});

it('Vorschläge gelten nur für den Satz, zu dem sie gemacht sind, und ändern sonst nichts', () => {
	const a = neuer_schritt({ text: 'Tomaten dazu tun, 45 Minuten köcheln', dauer_s: 2700, platz: 'herd', zutaten: [neue_zutat({ name: 'Tomaten', menge: 800, einheit: 'g' })] });
	const b = neuer_schritt({ text: 'Umrühren.' });
	const c = neuer_schritt({ text: 'Servieren' });
	const d = { ...neues_dokument('Soße'), schritte: [a, b, c] };
	const e = vorschlaege_pruefen(d, new Map([[a.id, 'Tomaten dazugeben, 45 Minuten köcheln.'], [b.id, '10 Minuten umrühren.'], [c.id, 'Servieren.'], ['fremd', 'Hallo.']]));
	expect(e).toEqual({ vorschlaege: [{ id: a.id, alt: a.text, neu: 'Tomaten dazugeben, 45 Minuten köcheln.' }], verworfen: 1 });
	expect(vorschlaege_annehmen(d, e.vorschlaege).schritte[0]).toEqual({ ...a, text: 'Tomaten dazugeben, 45 Minuten köcheln.' });
	const inzwischen = { ...d, schritte: [{ ...a, text: 'Etwas Eigenes.' }, b, c] };
	expect(vorschlaege_annehmen(inzwischen, e.vorschlaege)).toEqual(inzwischen);
});
