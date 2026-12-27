/**
 * Zutaten, Zeiten und Hitze im Kochschritt (lib/schritt_details.ts, 2026-12-06).
 */
import { describe, expect, it } from 'vitest';
import { angaben_aus_text, dauer_text, schritt_details, zeit_und_hitze, zutat_marke, zutat_teile, type SchrittZutat, berichtigt } from '#lib/schritt_details';

let n = 0;
const z = (bezeichnung: string, menge: number | null = null, einheit: string | null = null): SchrittZutat => ({
	id: String(++n),
	bezeichnung,
	menge,
	einheit
});

const LASAGNE = [
	z('Zucchini', 2, 'Stück'),
	z('Möhren', 0.5, 'kg'),
	z('Paprika', 2, 'Stück'),
	z('Dosentomaten', 2, 'Dosen'),
	z('Blattspinat', 450, 'g'),
	z('Sahne', 200, 'ml'),
	z('Gouda', 200, 'g'),
	z('Lasagneplatten')
];

const namen = (d: ReturnType<typeof schritt_details>) => d.zutaten.map((x) => x.bezeichnung);
const fett = (d: ReturnType<typeof schritt_details>) => d.teile.filter((t) => t.zutat).map((t) => t.text);

describe('Zutaten im Schritt', () => {
	it('findet Hauptwörter, in der Reihenfolge des Textes', () => {
		const d = schritt_details('Zucchini, Möhren und Paprika würfeln und in Olivenöl anbraten.', LASAGNE);
		expect(namen(d)).toEqual(['Zucchini', 'Möhren', 'Paprika']);
		expect(fett(d)).toEqual(['Zucchini', 'Möhren', 'Paprika']);
		expect(d.teile.map((t) => t.text).join('')).toBe('Zucchini, Möhren und Paprika würfeln und in Olivenöl anbraten.');
	});

	it('Namensende und Wortanfang', () => {
		expect(namen(schritt_details('Tomaten dazu.', LASAGNE))).toEqual(['Dosentomaten']);
		expect(namen(schritt_details('Platten und Spinat schichten.', LASAGNE))).toEqual(['Lasagneplatten', 'Blattspinat']);
		const k = [z('Knoblauch', 2, 'Stück')];
		expect(fett(schritt_details('Die Knoblauchzehen hacken.', k))).toEqual(['Knoblauchzehen']);
	});

	it('Einzahl und Mehrzahl', () => {
		expect(namen(schritt_details('Die Zwiebel würfeln.', [z('Zwiebeln', 2, 'Stück')]))).toEqual(['Zwiebeln']);
		expect(namen(schritt_details('Zitrone auspressen.', [z('Zitronen', 1, 'Stück')]))).toEqual(['Zitronen']);
	});

	it('kleingeschriebene Verben sind keine Zutat', () => {
		const d = schritt_details('Kräftig salzen und pfeffern.', [z('Salz, Pfeffer')]);
		expect(d.zutaten).toEqual([]);
		expect(namen(schritt_details('Mit Salz und Pfeffer würzen.', [z('Salz, Pfeffer')]))).toEqual(['Salz, Pfeffer']);
	});

	it('mehrere Wörter: ganzer Name oder das letzte Wort', () => {
		const l = [z('Rote Linsen', 250, 'g')];
		expect(fett(schritt_details('Rote Linsen waschen.', l))).toEqual(['Rote Linsen']);
		expect(fett(schritt_details('Die Linsen abgießen.', l))).toEqual(['Linsen']);
	});

	it('kurze Namen nur ganz', () => {
		const e = [z('Eier', 3, 'Stück'), z('Reis', 250, 'g')];
		expect(namen(schritt_details('Eigelb und Eiweiß trennen.', e))).toEqual([]);
		expect(namen(schritt_details('Die Eier verquirlen, den Reis waschen.', e))).toEqual(['Eier', 'Reis']);
	});

	it('Marke mit Menge, Stück fällt weg', () => {
		expect(zutat_marke(LASAGNE[0])).toBe('2 Zucchini');
		expect(zutat_marke(LASAGNE[1])).toBe('0,5 kg Möhren');
		expect(zutat_marke(LASAGNE[3])).toBe('2 Dosen Dosentomaten');
		expect(zutat_marke(LASAGNE[7])).toBe('Lasagneplatten');
	});
});

describe('Zeiten', () => {
	const zeiten = (t: string) => schritt_details(t, []).zeiten;
	it('Minuten, Stunden, Sekunden', () => {
		expect(zeiten('Dosentomaten dazu, 10 Minuten einkochen.')).toEqual([{ text: '10 Min.', sekunden: 600 }]);
		expect(zeiten('2 Std. schmoren')).toEqual([{ text: '2 Std.', sekunden: 7200 }]);
		expect(zeiten('30 Sekunden mixen')).toEqual([{ text: '30 Sek.', sekunden: 30 }]);
		expect(zeiten('1,5 Stunden gehen lassen')).toEqual([{ text: '1 Std. 30 Min.', sekunden: 5400 }]);
	});
	it('Spannen laufen bis zur ersten Zahl', () => {
		expect(zeiten('10–15 Minuten backen')).toEqual([{ text: '10–15 Min.', sekunden: 600 }]);
		expect(zeiten('10 bis 12 Min. köcheln')).toEqual([{ text: '10–12 Min.', sekunden: 600 }]);
	});
	it('Zahlwörter und die halbe Stunde', () => {
		expect(zeiten('eine Minute rühren')).toEqual([{ text: '1 Min.', sekunden: 60 }]);
		expect(zeiten('fünf Minuten ziehen lassen')).toEqual([{ text: '5 Min.', sekunden: 300 }]);
		expect(zeiten('eine halbe Stunde ruhen')).toEqual([{ text: '30 Min.', sekunden: 1800 }]);
	});
	it('keine Zeit ohne Einheit', () => {
		expect(zeiten('ein paar Minuten warten, 3 Eier dazu')).toEqual([]);
	});
	it('mehrere Zeiten in einem Schritt', () => {
		expect(zeiten('5 Minuten anbraten, dann 20 Minuten köcheln.').map((x) => x.sekunden)).toEqual([300, 1200]);
	});
	it('liest Brüche, statt mitten in ihnen anzufangen', () => {
		const erste = (t: string) => zeiten(t).map((z) => z.sekunden);
		expect(erste('1/2 Stunde ruhen lassen')).toEqual([1800]);
		expect(erste('Teig 3/4 Stunde gehen lassen')).toEqual([2700]);
		expect(erste('1 1/2 Stunden schmoren')).toEqual([5400]);
		expect(erste('½ Stunde ruhen, 1 ½ Stunden schmoren, 2½ Stunden garen')).toEqual([1800, 5400, 9000]);
		// Auf die Minute, nicht 1188 Sekunden.
		expect(erste('1/3 Stunde ziehen lassen')).toEqual([1200]);
		expect(zeiten('1 bis 1 1/2 Stunden garen')).toEqual([{ text: '1–1,5 Std.', sekunden: 3600 }]);
	});
	it('nennt eine Spanne in der Einheit, in der sie dasteht', () => {
		expect(zeiten('45–60 Minuten backen')).toEqual([{ text: '45–60 Min.', sekunden: 2700 }]);
	});
	it('zählt nicht mit, was währenddessen geschieht', () => {
		const dauer = (t: string) => angaben_aus_text(t).dauer_s;
		expect(dauer('30 Minuten backen, nach 15 Minuten wenden')).toBe(1800);
		expect(dauer('40 Minuten köcheln, dabei alle 10 Minuten umrühren')).toBe(2400);
		// Danach geht es weiter, das zählt.
		expect(dauer('Nach 30 Minuten wenden und weitere 20 Minuten backen')).toBe(3000);
		expect(dauer('45 Minuten backen, danach 10 Minuten ruhen lassen')).toBe(3300);
		// Allein ist es die Zeit des Schritts.
		expect(dauer('Nach 10 Minuten Sahne dazugeben')).toBe(600);
		expect(dauer(Array(20).fill('47 Stunden ruhen').join(', '))).toBeNull();
	});
	it.each([
		// Satz, was dort bis zum 27.12.2026 landete, was gilt
		['1/2 Stunde ruhen lassen', [7200, null, null], [1800, null, null]],
		['1 1/2 Stunden schmoren', [7200, null, null], [5400, null, null]],
		['40 Minuten köcheln, alle 10 Minuten umrühren', [3000, null, null], [2400, null, null]],
		['Den Ofen auf 180 °C Ober-/Unterhitze (160 °C Umluft) vorheizen', [null, 180, 'Umluft'], [null, 180, 'Ober-/Unterhitze']],
		['Ofen auf 200 Grad (Umluft 180 Grad) vorheizen', [null, 200, 'Umluft'], [null, 200, null]],
		// Was jemand selbst eingestellt oder entfernt hat, bleibt.
		['1/2 Stunde ruhen lassen', [2400, null, null], [2400, null, null]],
		['1/2 Stunde ruhen lassen', [null, null, null], [null, null, null]],
		['Bei 200 °C Ober-/Unterhitze backen', [null, 200, null], [null, 200, null]],
		['Alle Zutaten in die Form geben und bei 180 °C backen.', [null, 180, 'Ober-/Unterhitze'], [null, 180, 'Ober-/Unterhitze']],
		['Bei 180 °C Umluft 20 Minuten backen', [1200, 180, 'Umluft'], [1200, 180, 'Umluft']]
	] as const)('ältere Schritte: „%s“ %j gilt als %j', (text, [dauer_s, grad, hitze], soll) => {
		const b = berichtigt({ text, dauer_s, grad, hitze });
		expect([b.dauer_s, b.grad, b.hitze]).toEqual(soll);
	});
	it('dauer_text', () => {
		expect(dauer_text(60)).toBe('1 Min.');
		expect(dauer_text(3600)).toBe('1 Std.');
		expect(dauer_text(3900)).toBe('1 Std. 5 Min.');
	});
});

describe('Hitze', () => {
	const hitze = (t: string) => schritt_details(t, []).hitze.map((h) => h.text);
	it('Ofentemperatur mit Art', () => {
		expect(hitze('45 Minuten bei 180 °C Umluft.')).toEqual(['180 °C Umluft']);
		expect(hitze('Bei 200°C backen')).toEqual(['200 °C']);
		expect(hitze('Ofen auf 220 Grad Ober-/Unterhitze vorheizen')).toEqual(['220 °C Ober-/Unterhitze']);
	});
	it.each([
		['Ofen auf 180 °C Ober-/Unterhitze (160 °C Umluft) vorheizen', ['180 °C Ober-/Unterhitze', '160 °C Umluft']],
		['Ofen auf 200 Grad (Umluft 180 Grad) vorheizen', ['200 °C', '180 °C Umluft']],
		['Bei 180 °C Umluft oder 200 °C Ober-/Unterhitze backen', ['180 °C Umluft', '200 °C Ober-/Unterhitze']],
		['Backen (E-Herd: 200 °C/Umluft: 175 °C/Gas: Stufe 3)', ['200 °C', '175 °C Umluft']],
		['Ober-/Unterhitze: 200 °C, Umluft: 180 °C', ['200 °C Ober-/Unterhitze', '180 °C Umluft']],
		['Auf 180 Grad (Ober-/Unterhitze) bzw. 160 Grad (Umluft) vorheizen', ['180 °C Ober-/Unterhitze', '160 °C Umluft']],
		['Im Umluftofen bei 160 °C backen', ['160 °C Umluft']],
		['10 Minuten bei 200 °C Umluft backen, dann auf 160 °C stellen', ['200 °C Umluft', '160 °C Umluft']]
	])('gibt jeder Temperatur ihre Betriebsart: %s', (satz, soll) => {
		expect(hitze(satz)).toEqual(soll);
	});
	it('schreibt an den Schritt die erste, mit ihrer eigenen Art', () => {
		expect(angaben_aus_text('Ofen auf 180 °C Ober-/Unterhitze (160 °C Umluft) vorheizen')).toMatchObject({ grad: 180, hitze: 'Ober-/Unterhitze' });
	});
	it('Herdstufe', () => {
		expect(hitze('Bei mittlerer Hitze anbraten.')).toEqual(['mittlere Hitze']);
		expect(hitze('Auf starker Hitze scharf anbraten')).toEqual(['starke Hitze']);
	});
	it('keine Grade ohne Einheit', () => {
		expect(hitze('180 g Mehl')).toEqual([]);
	});
});

describe('Große Zahlen im Kochmodus', () => {
	it('Zutat: Zahl, Einheit und Name getrennt', () => {
		expect(zutat_teile(LASAGNE[1])).toEqual({ zahl: '0,5', einheit: 'kg', name: 'Möhren' });
		expect(zutat_teile(LASAGNE[3])).toEqual({ zahl: '2', einheit: 'Dosen', name: 'Dosentomaten' });
		expect(zutat_teile(z('Tomaten', 1, 'Dose'))).toEqual({ zahl: '1', einheit: 'Dose', name: 'Tomaten' });
	});
	it('Stück fällt weg, ohne Menge bleibt nur der Name', () => {
		expect(zutat_teile(LASAGNE[0])).toEqual({ zahl: '2', einheit: null, name: 'Zucchini' });
		expect(zutat_teile(z('Eier', 3))).toEqual({ zahl: '3', einheit: null, name: 'Eier' });
		expect(zutat_teile(LASAGNE[7])).toEqual({ zahl: null, einheit: null, name: 'Lasagneplatten' });
	});
	it('Ofentemperatur trägt Grad und Art einzeln, die Herdstufe nicht', () => {
		const hitze = (t: string) => schritt_details(t, []).hitze;
		expect(hitze('45 Minuten bei 180 °C Umluft.')).toEqual([{ text: '180 °C Umluft', grad: 180, art: 'Umluft' }]);
		expect(hitze('Bei 200°C backen')).toEqual([{ text: '200 °C', grad: 200 }]);
		expect(hitze('Bei mittlerer Hitze anbraten.')).toEqual([{ text: 'mittlere Hitze' }]);
	});
});
