/**
 * Tage zählen (styr-intern #30). Die übrigen Fälle aus der Prüfung vom
 * 2026-12-05 galten dem Lesen von Terminen in Aufgaben und sind mit den
 * Aufgaben am 2026-12-06 gegangen.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { ab_heute, abschnitt_anfang, kurztag, tage_bis, woche_ab, tag_in_berlin } from '#lib/termine';

/** Wie die Tage in der Datenbank: UTC-Mitternacht. */
const tag = (text: string) => new Date(`${text}T00:00:00.000Z`);

describe('Tage zählen in jeder Zeitzone (styr-intern #30)', () => {
	const vorher = process.env.TZ;
	afterEach(() => {
		process.env.TZ = vorher;
	});

	it.each(['America/New_York', 'Europe/Berlin', 'Pacific/Auckland'])('%s', (zone) => {
		process.env.TZ = zone;
		// Abends um acht, örtlich am 6. Dezember.
		const jetzt = new Date(2026, 11, 6, 20, 0);
		expect(tage_bis(tag('2026-12-06'), jetzt)).toBe(0);
		expect(tage_bis(tag('2026-12-07'), jetzt)).toBe(1);
		expect(tage_bis(tag('2026-12-05'), jetzt)).toBe(-1);
		// Und kurz nach Mitternacht.
		const nachts = new Date(2026, 11, 7, 0, 30);
		expect(tage_bis(tag('2026-12-07'), nachts)).toBe(0);
	});
});

describe('Abschnitte im Essensplan ab heute (2026-12-13)', () => {
	const HEUTE = '2026-12-13'; // ein Sonntag

	it.each([
		['2026-12-13', '2026-12-13'],
		['2026-12-19', '2026-12-13'],
		['2026-12-20', '2026-12-20'],
		['2026-12-12', '2026-12-06'],
		['2026-12-06', '2026-12-06'],
		['2026-12-05', '2026-11-29'],
		// Über den Jahreswechsel und die Sommerzeit hinweg.
		['2027-01-01', '2026-12-27'],
		['2026-10-25', '2026-10-25'],
		['2027-03-28', '2027-03-28']
	])('%s liegt im Abschnitt ab %s', (tag_text, anfang) => {
		expect(abschnitt_anfang(tag_text, HEUTE)).toBe(anfang);
		expect(woche_ab(anfang)).toContain(tag_text);
	});

	it('lässt vergangene Tage weg, heute nicht', () => {
		expect(ab_heute(woche_ab('2026-12-10'), HEUTE)).toEqual(['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']);
		expect(ab_heute(woche_ab('2026-12-06'), HEUTE)).toEqual([]);
	});

	it('schreibt den Tag kurz mit Wochentag', () => {
		expect(kurztag('2026-12-19')).toBe('Sa, 19.12.');
	});
});

describe('tag_in_berlin', () => {
	it('ist der Berliner Kalendertag, immer als JJJJ-MM-TT', () => {
		expect(tag_in_berlin(new Date('2026-12-21T23:30:00Z'))).toBe('2026-12-22');
		expect(tag_in_berlin(new Date('2026-07-01T21:59:00Z'))).toBe('2026-07-01');
		expect(tag_in_berlin(new Date('2026-07-01T22:00:00Z'))).toBe('2026-07-02');
	});
});
