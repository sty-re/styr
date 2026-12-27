import { describe, expect, it } from 'vitest';
import { schritt_aendern, zutat_setzen } from '#lib/rezept_bearbeiten';
import { neue_zutat, neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { Satzgedaechtnis } from '#lib/satz_gedaechtnis';

function aufbau(text: string, zeilen: string) {
	const zutaten = zeilen.split(' + ').filter(Boolean).map((z) => z.split(' ')).map(([menge, einheit, name]) => neue_zutat({ name, menge: Number(menge), einheit }));
	let d: Rezeptdokument = { ...neues_dokument(), schritte: [neuer_schritt({ text, zutaten })] };
	const { id } = d.schritte[0];
	const g = new Satzgedaechtnis();
	const zeigen = () => `${d.schritte[0].text} {${d.schritte[0].zutaten.map((z) => `${z.menge} ${z.einheit} ${z.name}`).join(' + ')}}`;
	return {
		tippen(neu: string) {
			const vorher = d.schritte[0].text;
			d = g.lesen(schritt_aendern(d, id, { text: neu }), id, vorher);
			return zeigen();
		},
		zeile(i: number, anders: object) {
			d = zutat_setzen(d, id, { ...d.schritte[0].zutaten[i], ...anders });
			return zeigen();
		},
		get zutaten() {
			return d.schritte[0].zutaten;
		}
	};
}

describe('Wieder der Satz von eben', () => {
	it.each([
		// Zeilen, Satz, vertippt. Danach steht wieder der erste da.
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, 50 g Honig darüberstreuen'],
		['8 Stück Eier', '4 Eier erwärmen', '4 Eigelb erwärmen'],
		['380 g Mehl + 30 g Zucker', 'Zucker unterheben, 240 g Mehl zugeben, 140 g Mehl sieben', '30 g Mehl unterheben, 240 g Mehl zugeben, 140 g Mehl sieben'],
		['500 g Mehl', '200 g Mehl verrühren, das restliche Mehl unterkneten', '200 g Dinkelmehl verrühren, das restliche Mehl unterkneten'],
		['500 g Mehl', 'Mehl sieben.', '500 g Dinkelmehl sieben.'],
		['500 g Mehl', 'Mehl sieben.', '']
	])('gelten auch seine Zeilen wieder: %s, „%s“', (zeilen, satz, vertippt) => {
		const a = aufbau(satz, zeilen);
		const vorher = a.zutaten;
		a.tippen(vertippt);
		expect(a.tippen(satz)).toBe(`${satz} {${zeilen}}`);
		expect(a.zutaten.map((z) => z.id)).toEqual(vorher.map((z) => z.id));
	});
	it('auch mit anderem Punkt am Ende', () => {
		const a = aufbau('100 g Zucker schlagen, 50 g Zucker darüberstreuen', '150 g Zucker');
		a.tippen('100 g Zucker schlagen, 50 g Honig darüberstreuen');
		expect(a.tippen('100 g Zucker  schlagen, 50 g Zucker darüberstreuen.')).toBe('100 g Zucker schlagen, 50 g Zucker darüberstreuen. {150 g Zucker}');
	});
	it('berichtigt jemand dabei eine Menge, bleibt sie berichtigt', () => {
		const a = aufbau('Mehl sieben', '200 g Mehl');
		expect(a.tippen('300 g Mehl sieben')).toBe('Mehl sieben {300 g Mehl}');
		expect(a.tippen('Mehl sieben.')).toBe('Mehl sieben. {300 g Mehl}');
		expect(a.tippen('500 g Dinkelmehl sieben.')).toBe('Dinkelmehl sieben. {500 g Dinkelmehl}');
		expect(a.tippen('Mehl sieben.')).toBe('Mehl sieben. {300 g Mehl}');

		const b = aufbau('Mehl sieben', '200 g Mehl');
		b.tippen('Mehl sieben, 100 g Butter schmelzen');
		b.tippen('300 g Mehl sieben, Butter schmelzen');
		expect(b.tippen('Mehl sieben')).toContain('300 g Mehl');

		// Zwei Änderungen in einem Zug, und nur eine davon wieder zurück.
		const c = aufbau('Mehl sieben, Zucker zugeben', '200 g Mehl + 100 g Zucker');
		c.tippen('300 g Mehl sieben, 100 g Honig zugeben');
		expect(c.tippen('Mehl sieben, Zucker zugeben')).toContain('300 g Mehl');
	});
	it('nur nicht der leere: Wer den Satz löscht, behält die Zeilen', () => {
		const a = aufbau('', '');
		expect(a.tippen('500 g Mehl sieben')).toBe('Mehl sieben {500 g Mehl}');
		expect(a.tippen('')).toBe(' {500 g Mehl}');
	});
	it('hat jemand inzwischen eine Zeile geändert, gilt die', () => {
		const a = aufbau('100 g Zucker schlagen, 50 g Zucker darüberstreuen', '150 g Zucker');
		a.tippen('100 g Zucker schlagen, 50 g Honig darüberstreuen');
		a.zeile(1, { menge: 70 });
		expect(a.tippen('100 g Zucker schlagen, 50 g Zucker darüberstreuen')).toContain('70 g Honig');
	});
	it('das Lebensmittel, das der Server inzwischen eingetragen hat, bleibt', () => {
		const satz = '100 g Zucker schlagen, 50 g Zucker darüberstreuen';
		const a = aufbau(satz, '150 g Zucker');
		a.tippen('100 g Zucker schlagen, 50 g Honig darüberstreuen');
		a.zeile(0, { lebensmittelId: 'zucker' });
		a.zeile(1, { lebensmittelId: 'honig' });
		expect(a.tippen(satz)).toBe(`${satz} {150 g Zucker}`);
		expect(a.zutaten[0].lebensmittelId).toBe('zucker');
	});
});
