/**
 * Nachgekocht und verglichen (lib/aufnahme_vergleich.ts): Alles, worin die
 * Kopie abweicht, ist eine Zeile. Alle Zeilen übernommen heißt, das Rezept
 * ist wie die Kopie, keine übernommen, es bleibt, wie es war.
 */
import { describe, expect, it } from 'vitest';
import { neue_lage, type Aufnahme } from '#lib/aufnahme';
import { geaendertes_bestaetigen } from '#lib/fraglich';
import { abweichungen_uebernehmen, gemessenes_einsetzen, vergleich_stand, vergleichen, type Vorlage } from '#lib/aufnahme_vergleich';
import { schritt_einfuegen, schritt_entfernen, schritt_verschieben, gleichzeitig_setzen, warten_auf } from '#lib/rezept_bearbeiten';
import { alle_zutaten, hat_kreis, neue_zutat, neuer_schritt, neues_dokument, vorgaenger, type Rezeptdokument } from '#lib/rezept_dokument';

const rezept = (): Rezeptdokument => ({
	...neues_dokument('Eintopf'),
	schritte: [
		neuer_schritt({ text: 'Zwiebeln schneiden.', zutaten: [neue_zutat({ name: 'Zwiebeln', menge: 2, einheit: 'Stück' }), neue_zutat({ name: 'Knoblauch', menge: 1, einheit: 'Stück' })] }),
		neuer_schritt({ text: 'Bohnen einweichen.', dauer_s: 3600, laeuft_allein: true, zutaten: [neue_zutat({ name: 'Bohnen', menge: 300, einheit: 'g' })] }),
		neuer_schritt({ text: 'Alles schmoren.', dauer_s: 5400, grad: 160, platz: 'ofen', laeuft_allein: true }),
		neuer_schritt({ text: 'Abschmecken.' })
	],
	zutaten: [neue_zutat({ name: 'Salz' })]
});
/** Die Kopie für die Aufnahme, mit eigenen Ids. */
function nachkochen(r: Rezeptdokument, wie: (d: Rezeptdokument) => Rezeptdokument | void, lage: Partial<Aufnahme['lage']> = {}): { a: Aufnahme; vorlage: Vorlage } {
	const ids = new Map<string, string>();
	const neu = (id: string) => {
		if (!ids.has(id)) ids.set(id, crypto.randomUUID());
		return ids.get(id)!;
	};
	const zutat = <Z extends { id: string }>(z: Z) => ({ ...z, id: neu(z.id) });
	const kopie: Rezeptdokument = {
		...structuredClone(r),
		bildId: r.bildId && neu(r.bildId),
		schritte: r.schritte.map((s) => ({ ...s, id: neu(s.id), nach: s.nach?.map(neu) ?? null, bildId: s.bildId && neu(s.bildId), zutaten: s.zutaten.map(zutat) })),
		zutaten: r.zutaten.map(zutat)
	};
	const vorlage = { faktor: 1, dokument: structuredClone(kopie) };
	const dokument = wie(kopie) ?? kopie;
	return { a: { dokument, lage: { ...neue_lage('nachkochen', Object.fromEntries([...ids].map(([x, y]) => [y, x]))), phase: 'durchsehen', ...lage } }, vorlage };
}
/** Ohne Ids, zum Vergleichen von Kopie und Rezept. */
const inhalt = (d: Rezeptdokument) => {
	const stelle = new Map(d.schritte.map((s, i) => [s.id, i]));
	const zutat = ({ id: _, ...z }: Rezeptdokument['zutaten'][number]) => z;
	/** Alles, was davor fertig sein muss, auch über andere. */
	const davor = (i: number): number[] => [...new Set(warten_auf(d.schritte)[i].flatMap((x) => [stelle.get(x)!, ...davor(stelle.get(x)!)]))].sort();
	return {
		...d,
		schritte: d.schritte.map(({ id: _, nach: __, ...s }, i) => ({ ...s, davor: davor(i), zutaten: s.zutaten.map(zutat) })),
		zutaten: d.zutaten.map(zutat)
	};
};
const alle = (r: Rezeptdokument, a: Aufnahme, v: Vorlage) => new Set(vergleichen(r, a, v).map((x) => x.id));

/** Je Zeile: was in der Kopie anders wird und wie die Zeile heißt. */
const AENDERUNGEN: [string, (d: Rezeptdokument) => Rezeptdokument | void][] = [
	['Name', (d) => void (d.titel = 'Bohneneintopf')],
	['Beschreibung', (d) => void (d.beschreibung = 'Schmeckt aufgewärmt besser.')],
	['Quelle', (d) => void (d.quelle = 'Oma')],
	['Portionen', (d) => void (d.portionen = 6)],
	['Dauer', (d) => void (d.dauer_minuten = 90)],
	['Reihenfolge der Schritte', (d) => schritt_verschieben(d, 1, 0)],
	['Zeitplan', (d) => gleichzeitig_setzen(d, d.schritte[1].id, true)],
	['Text', (d) => void (d.schritte[0].text = 'Zwiebeln und Knoblauch fein würfeln.')],
	['Überschrift', (d) => void (d.schritte[2].abschnitt = 'Schmoren')],
	['Ablauf', (d) => void (d.schritte[3].platz = 'herd')],
	['Hitze', (d) => void (d.schritte[2].grad = 200)],
	['Rezept darin', (d) => void (d.schritte[3].unterrezept = { id: crypto.randomUUID(), faktor: 2 })],
	['Zeit', (d) => void (d.schritte[2].dauer_s = 7200)],
	['Zutat', (d) => void (d.schritte[0].zutaten[1].name = 'Schalotte')],
	['Zwiebeln', (d) => void (d.schritte[0].zutaten[0].menge = 3)],
	['Ersatz für Bohnen', (d) => void (d.schritte[1].zutaten[0].ersatz = 'Linsen')],
	['Knoblauch mit Portionen umrechnen', (d) => void (d.schritte[0].zutaten[1].skaliert = false)],
	['Knoblauch im Schritt', (d) => void d.schritte[2].zutaten.push(d.schritte[0].zutaten.pop()!)],
	['Salz im Schritt', (d) => void d.schritte[3].zutaten.push(d.zutaten.pop()!)],
	['Reihenfolge der Zutaten', (d) => void d.schritte[0].zutaten.reverse()],
	['Pfeffer', (d) => void d.schritte[3].zutaten.push(neue_zutat({ name: 'Pfeffer' }))],
	['Bohnen', (d) => void d.schritte[1].zutaten.pop()],
	['Schritt', (d) => schritt_entfernen(d, d.schritte[1].id)],
	['Schritt', (d) => schritt_einfuegen(d, neuer_schritt({ text: 'Öl erhitzen.', zutaten: [neue_zutat({ name: 'Öl', menge: 2, einheit: 'EL' })] }), 1)],
	// Neben einem anderen, und mit einer Zutat, die vorher woanders stand.
	['Schritt', (d) => {
		const s = neuer_schritt({ text: 'Knoblauch hacken.', zutaten: [d.schritte[0].zutaten.pop()!] });
		return gleichzeitig_setzen(schritt_einfuegen(d, s, 1), s.id, true);
	}],
	['Schritt', (d) => gleichzeitig_setzen(schritt_einfuegen(d, neuer_schritt({ text: 'Brühe ansetzen.' }), 1), d.schritte[1].id, true)]
];

describe('Jede Änderung an der Kopie', () => {
	it.each(AENDERUNGEN)('%s ist genau eine Zeile, und nur gewählt kommt sie ins Rezept', (name, wie) => {
		const r = rezept();
		const { a, vorlage } = nachkochen(r, wie);
		const zeilen = vergleichen(r, a, vorlage);
		expect(zeilen.map((x) => x.name)).toEqual([name]);
		expect(zeilen[0].alt).not.toBe(zeilen[0].neu);
		expect(abweichungen_uebernehmen(r, a, vorlage, new Set())).toEqual(r);
		const neu = abweichungen_uebernehmen(r, a, vorlage, alle(r, a, vorlage));
		expect(inhalt(neu)).toEqual(inhalt(a.dokument));
		// Steht es im Rezept inzwischen auch so, gibt es nichts mehr zu wählen.
		if (!['Schritt', 'Pfeffer'].includes(name)) expect(vergleichen(neu, a, vorlage)).toEqual([]);
	});

	it.each(AENDERUNGEN)('%s: Ohne die Zeile bleiben alle Vermerke „bitte nachsehen“, mit ihr nur die an anderen Stellen', (_, wie) => {
		const r = rezept();
		const alles = (d: Rezeptdokument) => ['titel', 'portionen', ...d.schritte.flatMap((s) => [s.id, ...s.zutaten.map((z) => z.id)]), ...d.zutaten.map((z) => z.id)];
		r.fraglich = alles(r);
		const { a, vorlage } = nachkochen(r, (d) => {
			d.fraglich = alles(d);
			const davor = structuredClone(d);
			const neu = wie(d) ?? d;
			// Wie es Editor und Aufnahme tun. Was neu ist, war auch schlecht zu lesen.
			return geaendertes_bestaetigen(davor, { ...neu, fraglich: alles(neu) });
		});
		vorlage.dokument.fraglich = alles(vorlage.dokument);
		expect(abweichungen_uebernehmen(r, a, vorlage, new Set())).toEqual(r);
		const neu = abweichungen_uebernehmen(r, a, vorlage, alle(r, a, vorlage));
		// Dieselben Stellen wie in der Kopie, unter den Ids des Rezepts.
		const stellen = (d: Rezeptdokument) => alles(d).map((id) => d.fraglich.includes(id));
		expect(stellen(neu)).toEqual(stellen(a.dokument));
		expect(neu.fraglich).toHaveLength(a.dokument.fraglich.length);
	});

	it('ein in der Kopie bestätigter Vermerk geht auch am Rezept, ein dort schon bestätigter kommt nicht zurück', () => {
		const r = rezept();
		const [eins, zwei] = r.schritte;
		r.fraglich = [eins.id];
		const { a, vorlage } = nachkochen(r, () => {});
		const [k1, k2] = vorlage.dokument.schritte.map((s) => s.id);
		vorlage.dokument.fraglich = [k1, k2];
		a.dokument.fraglich = [k2];
		expect(abweichungen_uebernehmen(r, a, vorlage, new Set()).fraglich).toEqual([]);
		a.dokument.fraglich = [k1, k2];
		expect(abweichungen_uebernehmen(r, a, vorlage, new Set()).fraglich).toEqual([eins.id]);
		expect(zwei.id).not.toBe(eins.id);
	});

	it('mehrere zugleich, in jeder Auswahl brauchbar, alle zusammen wie die Kopie', () => {
		let n = 1;
		const zufall = () => (n = (n * 48_271) % 2_147_483_647) / 2_147_483_647;
		for (let lauf = 0; lauf < Number(process.env.LAEUFE ?? 600); lauf++) {
			const r = rezept();
			const { a, vorlage } = nachkochen(r, (d) => {
				for (let i = 0; i < 4; i++) {
					const [, wie] = AENDERUNGEN[Math.floor(zufall() * AENDERUNGEN.length)];
					// Was es nach der vorigen nicht mehr gibt, lässt sich nicht noch einmal ändern.
					try {
						d = wie(d) ?? d;
					} catch (f) {
						if (!(f instanceof TypeError)) throw f;
					}
				}
				for (const s of d.schritte) s.zutaten = s.zutaten.filter(Boolean);
				d.zutaten = d.zutaten.filter(Boolean);
				return d;
			});
			const ids = [...alle(r, a, vorlage)];
			expect(new Set(ids).size).toBe(ids.length);
			expect(abweichungen_uebernehmen(r, a, vorlage, new Set())).toEqual(r);
			const [ganz, soll] = [abweichungen_uebernehmen(r, a, vorlage, new Set(ids)), a.dokument].map(inhalt);
			// Woran eine umgezogene Zutat in ihrem neuen Schritt steht, ist nicht festgelegt.
			const sortiert = (d: typeof ganz) => ({ ...d, schritte: d.schritte.map((s) => ({ ...s, zutaten: s.zutaten.map((z) => JSON.stringify(z)).sort() })), zutaten: d.zutaten.map((z) => JSON.stringify(z)).sort() });
			expect(sortiert(ganz), `Lauf ${lauf}`).toEqual(sortiert(soll));
			const halb = abweichungen_uebernehmen(r, a, vorlage, new Set(ids.filter(() => zufall() < 0.5)));
			const zutaten = alle_zutaten(halb).map((z) => z.id);
			expect(new Set(zutaten).size).toBe(zutaten.length);
			expect(hat_kreis(vorgaenger(halb.schritte))).toBe(false);
			expect(halb.schritte.every((s) => s.nach?.every((x) => halb.schritte.some((y) => y.id === x)) ?? true)).toBe(true);
		}
	});
});

describe('Womit gekocht wurde', () => {
	it('zählt, nicht was inzwischen im Rezept steht', () => {
		const r = rezept();
		const { a, vorlage } = nachkochen(r, (d) => void (d.schritte[1].zutaten[0].gemessen = 705));
		Object.assign(r.schritte[1].zutaten[0], { menge: 3, einheit: 'EL' });
		const [x] = vergleichen(r, a, vorlage);
		expect([x.alt, x.neu]).toEqual(['3 EL', '700 g']);
		expect(abweichungen_uebernehmen(r, a, vorlage, new Set([x.id])).schritte[1].zutaten[0]).toMatchObject({ menge: 700, einheit: 'g' });
		// Genau nach Vorlage gewogen ist nichts anders, auch wenn das Rezept jetzt etwas anderes sagt.
		const { a: b, vorlage: v } = nachkochen(rezept(), (d) => void (d.schritte[1].zutaten[0].gemessen = 300));
		expect(vergleichen({ ...rezept(), schritte: [] }, b, v)).toEqual([]);
	});

	it('was im Rezept inzwischen gelöscht ist, kommt nur wieder, wenn es anders war und jemand es wählt', () => {
		const r = rezept();
		const { a, vorlage } = nachkochen(r, (d) => {
			d.schritte[0].zutaten[1].menge = 4;
			d.schritte[2].grad = 200;
		});
		r.schritte.splice(1, 2);
		r.schritte[0].zutaten.pop();
		const zeilen = vergleichen(r, a, vorlage);
		expect(zeilen.map((x) => [x.art, x.name, x.schritt])).toEqual([['zutat_neu', 'Knoblauch', 'Zwiebeln schneiden'], ['schritt_neu', 'Schritt', 'Alles schmoren']]);
		const neu = abweichungen_uebernehmen(r, a, vorlage, alle(r, a, vorlage));
		expect(neu.schritte.map((s) => [s.text, s.grad, s.zutaten.map((z) => z.menge)])).toEqual([['Zwiebeln schneiden.', null, [2, 4]], ['Alles schmoren.', 200, []], ['Abschmecken.', null, []]]);
	});

	it('eine eingetragene Zeit geht der Uhr vor, auch dieselbe wie im Rezept', () => {
		const r = rezept();
		const wie = (d: Rezeptdokument) => void (d.schritte[2].dauer_gemessen_s = 9000);
		const { a, vorlage } = nachkochen(r, wie);
		expect(vergleichen(r, a, vorlage)).toMatchObject([{ art: 'zeit', alt: '1 Std. 30 Min.', neu: '2 Std. 30 Min.' }]);
		a.lage.von_hand = [a.dokument.schritte[2].id];
		expect(vergleichen(r, a, vorlage)).toEqual([]);
		expect(gemessenes_einsetzen(a.dokument, vorlage.dokument, a.lage).schritte[2].dauer_s).toBe(5400);
	});

	it('der Stand ändert sich mit Rezept, Kopie und jeder Zeile', () => {
		const r = rezept();
		const staende = [1, 2].flatMap((v) => {
			const { a, vorlage } = nachkochen(r, (d) => void (d.schritte[2].grad = 180 + v));
			const zeilen = vergleichen(r, a, vorlage);
			return [vergleich_stand(v, 1, zeilen), vergleich_stand(1, v + 5, zeilen), vergleich_stand(9, 9, zeilen)];
		});
		expect(new Set(staende).size).toBe(6);
	});
});

it('Ein geänderter Satz kommt mit den Zahlen des Rezepts zurück', () => {
	const r: Rezeptdokument = { ...neues_dokument('Biskuit'), schritte: [neuer_schritt({ text: '3 Eier trennen.', zutaten: [neue_zutat({ name: 'Eier', menge: 3 })] })] };
	// Gekocht für drei statt vier, gerundet mit 2,5 Eiern.
	const weniger = (d: Rezeptdokument, text: string) => void Object.assign(d.schritte[0], { text, zutaten: [{ ...d.schritte[0].zutaten[0], menge: 2.5 }] });
	const { a, vorlage } = nachkochen(r, (d) => weniger(d, '2,5 Eier trennen und salzen.'));
	weniger(vorlage.dokument, '2,5 Eier trennen.');
	vorlage.faktor = 0.75;
	expect(vergleichen(r, a, vorlage)).toMatchObject([{ art: 'text', alt: '3 Eier trennen.', neu: '3 Eier trennen und salzen.' }]);
	expect(abweichungen_uebernehmen(r, a, vorlage, alle(r, a, vorlage)).schritte[0]).toMatchObject({ text: '3 Eier trennen und salzen.', zutaten: [{ menge: 3 }] });
});
