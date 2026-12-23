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
		['Im Ofen bei 180 °C Umluft 20 Minuten backen', '20 Minuten bei 180 °C Umluft im Ofen backen.', true],
		['Linsen und Brühe rein, 20 min köcheln lassen auf kleiner Hitze', 'Linsen und Brühe hineingeben, 20 min auf kleiner Hitze köcheln lassen.', true],
		['Einen Esslöffel Öl dann dazu tun', 'Einen Esslöffel Öl dazugeben.', true],
		// So hat claude-opus-5-6 es am 2026-12-23 vorgeschlagen.
		['Zwiebel und Karotten klein schneiden und im Öl anbraten so 5 min', 'Zwiebel und Karotten klein schneiden. Im Öl so 5 min anbraten.', true],
		['Linsen und Brühe rein, 20 min köcheln lassen auf kleiner Hitze', 'Linsen und Brühe hineingeben. Auf kleiner Hitze 20 min köcheln lassen.', true],
		['Pürieren dann noch Zitronensaft dazu', 'Pürieren. Dann noch Zitronensaft dazugeben.', true],
		['Mit salz und pfeffer dann würzen', 'Mit Salz und Pfeffer würzen.', true],
		['Zwiebeln klein schneiden', 'Zwiebeln kleinschneiden und dazugeben.', true],
		['Schneide dann die Zwiebeln', 'Zwiebeln schneiden.', true],
		['Kartoffeln 20 Minuten, Bohnen dann 5 Minuten kochen', 'Kartoffeln 20 Minuten und Bohnen 5 Minuten kochen.', true]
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
		['ausgeschriebene Menge weg', 'Einen Esslöffel Öl dazugeben.', 'Öl dazugeben.'],
		['ausgeschriebene Menge anders', 'Zwei Esslöffel Öl dazugeben.', 'Drei Esslöffel Öl dazugeben.'],
		['ausgeschriebene Einheit anders', 'Einen Esslöffel Öl dazugeben.', 'Einen Teelöffel Öl dazugeben.'],
		['Zahlwort jenseits von zwölf', 'Dreizehn Kugeln formen.', 'Kugeln formen.'],
		['„eine“ weg', 'Eine Zwiebel schneiden.', 'Zwiebel schneiden.'],
		['„etwas“ weg', 'Etwas Salz dazugeben.', 'Salz dazugeben.'],
		['Zutat weg, die nur im Satz steht', 'Mit Salz und Pfeffer würzen.', 'Mit Salz würzen.'],
		['dasselbe klein geschrieben', 'mit salz und pfeffer würzen', 'Mit Salz würzen.'],
		['Zutat am Satzanfang getauscht', 'Zimt dazugeben.', 'Kümmel dazugeben.'],
		['Butter ist kein Butterschmalz', 'In Butter anbraten.', 'In Butterschmalz anbraten.'],
		['Zeiten getauscht', 'Kartoffeln 20 Minuten und Bohnen 5 Minuten kochen.', 'Kartoffeln 5 Minuten und Bohnen 20 Minuten kochen.'],
		['Zutaten getauscht', 'Kartoffeln 20 Minuten und Bohnen 5 Minuten kochen.', 'Bohnen 20 Minuten und Kartoffeln 5 Minuten kochen.'],
		['Zeit gehört zu etwas anderem', 'Zwiebeln 5 Minuten anbraten, Tomaten dazugeben, umrühren.', 'Zwiebeln anbraten, Tomaten dazugeben, 5 Minuten umrühren.'],
		['Mengen getauscht', '100 g Mehl und 50 g Zucker mischen.', '50 g Mehl und 100 g Zucker mischen.'],
		['Menge springt zur anderen Zutat', 'Zwei Äpfel und Birnen schälen.', 'Äpfel und zwei Birnen schälen.'],
		['dasselbe am Komma', '2 Äpfel, Birnen und Quitten schälen.', 'Äpfel, 2 Birnen und Quitten schälen.'],
		['Zeiten zweier Zutaten vertauscht, die das Rezept nicht kennt', 'Reis 20 Minuten kochen. Bohnen 10 Minuten kochen.', 'Bohnen 20 Minuten kochen. Reis 10 Minuten kochen.'],
		['Reis und Bohnen mitten im Satz vertauscht', 'Den Reis 20 Minuten kochen und die Bohnen 10 Minuten kochen.', 'Die Bohnen 20 Minuten kochen und den Reis 10 Minuten kochen.'],
		['Zeit wandert in den anderen Teilsatz', 'Den Reis kochen und die Bohnen 10 Minuten kochen.', 'Den Reis 10 Minuten kochen und die Bohnen kochen.'],
		['Zeit gilt plötzlich für beides', 'Reis kochen, Bohnen 10 Minuten kochen.', 'Reis und Bohnen kochen, 10 Minuten.'],
		['Temperatur gehört zum anderen Schritt', 'Brot bei 220 °C backen, Kuchen backen.', 'Brot backen, Kuchen bei 220 °C backen.'],
		['andere Tätigkeit', 'Zwiebeln anbraten.', 'Zwiebeln dünsten.'],
		['wie es getan wird, weg', 'Vorsichtig unterheben.', 'Unterheben.'],
		['hinein und heraus', 'Blech aus dem Ofen nehmen.', 'Blech in den Ofen nehmen.'],
		['vorher und nachher', 'Vor dem Backen einstechen.', 'Nach dem Backen einstechen.'],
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
