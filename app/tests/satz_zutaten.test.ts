/**
 * Mengen aus einem Satz an die Zutatzeilen (lib/satz_zutaten.ts, 2026-12-27).
 * Die Sätze stehen in saetze.ts, dort lassen sich leicht welche dazuschreiben.
 * Einzelne Fälle mit Erklärung stehen in rezept_editor.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { satz_teilen, satz_uebernehmen, schritt_aendern, schritt_teilen, schritt_verbinden } from '#lib/rezept_bearbeiten';
import { neue_zutat, neuer_schritt, neues_dokument, type Rezeptdokument, type Zutatzeile } from '#lib/rezept_dokument';
import { satz_lesen } from '#lib/satz_lesen';
import { SAETZE } from './saetze';

const zeilen_lesen = (text: string): Zutatzeile[] =>
	text.trim() === '' || text === 'nichts'
		? []
		: text.split(' + ').map((x) => {
				const [menge, einheit, ...name] = x.trim().split(' ');
				return neue_zutat({ menge: menge === '–' ? null : Number(menge), einheit: einheit === '·' ? null : einheit, name: name.join(' ') });
			});

/** Wie viel es je Zutat ist. Ob „1000 g“ oder „1 kg“ dasteht, und in welcher Zeile, ist hier gleich. */
function zusammen(zeilen: readonly Zutatzeile[]): string[] {
	const aus = new Map<string, number>();
	for (const z of zeilen) {
		const [mal, einheit] = z.einheit === 'kg' ? [1000, 'g'] : z.einheit === 'l' ? [1000, 'ml'] : [1, z.einheit ?? 'Stück'];
		const name = z.name.toLowerCase();
		if (z.menge === null) aus.set(`${name} ohne Menge`, 1);
		else aus.set(`${name} in ${einheit}`, Math.round(((aus.get(`${name} in ${einheit}`) ?? 0) + z.menge * mal) * 1000) / 1000);
	}
	return [...aus].map(([was, wie_viel]) => `${wie_viel} ${was}`).sort();
}

const saetze = SAETZE.trim()
	.split('\n')
	.map((z) => z.split('|').map((x) => x.trim()));

describe('Alltägliche Sätze', () => {
	it.each(saetze)('%s, „%s“ → „%s“: %s', (da, vorher, danach, soll) => {
		const s = neuer_schritt({ text: vorher, zutaten: zeilen_lesen(da) });
		const d = { ...neues_dokument('Probe'), schritte: [s] };
		const e = satz_uebernehmen(schritt_aendern(d, s.id, { text: danach }), s.id, vorher).schritte[0];
		if (soll === '?') {
			expect(zusammen(e.zutaten)).toEqual(zusammen(zeilen_lesen(da)));
			expect(e.text).toMatch(/\d/);
		} else expect(soll.split(' oder ').map((x) => zusammen(zeilen_lesen(x)))).toContainEqual(zusammen(e.zutaten));
	});
});

it('An keiner Stelle geteilt und wieder verbunden geht etwas verloren, und nichts zählt doppelt', () => {
	const im_ganzen = (d: Rezeptdokument) => zusammen(d.schritte.flatMap((s) => s.zutaten));
	const luecken = (text: string) => [...text.matchAll(/(?<=\S)\s+(?=\S)/g)].map((m) => m.index);
	const falsch: string[] = [];
	let geteilt = 0;
	for (const [da, vorher, danach] of saetze) {
		const s = neuer_schritt({ text: vorher, zutaten: zeilen_lesen(da) });
		const getippt = schritt_aendern({ ...neues_dokument('Probe'), schritte: [s] }, s.id, { text: danach });
		const gelesen = satz_uebernehmen(getippt, s.id, vorher);
		const soll = im_ganzen(gelesen).join();
		const pruefen = (was: string, d: Rezeptdokument) => {
			// Auch wenn danach jemand an jedem Schritt weitertippt.
			const weiter = d.schritte.reduce((x, { id, text }) => satz_uebernehmen(schritt_aendern(x, id, { text: `${text.replace(/[.\s]+$/, '')}. Umrühren.` }), id, text), d);
			// „Mit 2 EL. Umrühren.“ gibt es nur hier: mitten in einer Menge geteilt.
			const halbe_menge = d.schritte.some((x) => /[\d½¼¾]\s*\p{L}*\.?$/u.test(x.text));
			for (const [wann, x] of [['', d], ...(halbe_menge ? [] : [[', weitergetippt', weiter] as const])] as const)
				if (im_ganzen(x).join() !== soll) falsch.push(`${was}${wann}: ${soll} wird ${im_ganzen(x).join()}: ${x.schritte.map((y) => y.text).join(' | ')}`);
		};
		pruefen('gelesen', gelesen);
		for (const wo of luecken(gelesen.schritte[0].text)) {
			const t = schritt_teilen(gelesen, s.id, wo);
			if (!t) continue;
			geteilt++;
			pruefen('geteilt', t.dokument);
			pruefen('verbunden', schritt_verbinden(t.dokument, t.id)!.dokument);
		}
		for (const wo of luecken(danach)) {
			const t = satz_teilen(getippt, s.id, wo, vorher);
			if (t) pruefen('Enter', t.dokument);
		}
	}
	expect(falsch).toEqual([]);
	expect(geteilt).toBeGreaterThan(3000);
});

const lesen = (zutaten: Zutatzeile[], vorher: string, danach: string) => {
	const s = neuer_schritt({ text: vorher, zutaten });
	return satz_uebernehmen(schritt_aendern({ ...neues_dokument('Probe'), schritte: [s] }, s.id, { text: danach }), s.id, vorher).schritte[0];
};

it('Ein Halbsatz gestrichen und wieder hingeschrieben: Danach ist alles wie vorher', () => {
	const falsch: string[] = [];
	let geprueft = 0;
	/** Ob die neue Zeile „Kartoffel“ oder „Kartoffeln“ heißt, ist gleich. */
	const einzahl = (zeilen: readonly Zutatzeile[]) => zusammen(zeilen).map((x) => x.replace('kartoffeln', 'kartoffel')).sort().join();
	for (const satz of new Set(saetze.map(([, , danach]) => danach))) {
		const fertig = lesen([], '', satz);
		const teile = fertig.text.split(/(?<=[,;.])\s+/);
		// Nur, wo Mengen im Satz geblieben sind.
		if (teile.length < 2 || satz_lesen(fertig.text).zutaten.length === 0) continue;
		for (const weg of teile) {
			const kurz = teile.filter((x) => x !== weg).join(' ').replace(/[,;]$/, '');
			const ohne = lesen(fertig.zutaten, fertig.text, kurz.charAt(0).toUpperCase() + kurz.slice(1));
			geprueft++;
			for (const z of satz_lesen(ohne.text).zutaten) if (!ohne.zutaten.some((x) => x.name.toLowerCase().startsWith(z.name.toLowerCase().slice(0, 2)))) falsch.push(`${ohne.text}: ${z.name} hat keine Zeile mehr`);
			const zurueck = lesen(ohne.zutaten, ohne.text, fertig.text).zutaten;
			if (einzahl(zurueck) !== einzahl(fertig.zutaten)) falsch.push(`${fertig.text}: ${zusammen(fertig.zutaten)} wird ohne „${weg}“ und zurück ${zusammen(zurueck)}`);
		}
	}
	// Vom offenen Rest weiß nach dem Streichen niemand mehr, wie viel er war.
	expect(falsch.filter((x) => !x.startsWith('200 g Mehl verrühren, das restliche Mehl unterkneten, noch 100 g'))).toEqual([]);
	expect(geprueft).toBeGreaterThan(100);
});

it('Ist eine Zahl weg, bleibt die Zeile, und ist sie doppelt so groß, wächst sie genau darum oder gar nicht', () => {
	const zahl = /(?<![\p{L}\d.,\/–-])(\d+)( ?(?:(?:g|kg|ml|l|EL|TL|Prisen?|Bund|Zehen?|Dosen?) )?)(?=\p{Lu})/gu;
	const falsch: string[] = [];
	const n = { geprueft: 0, gewachsen: 0 };
	for (const satz of new Set(saetze.flatMap(([, vorher, danach]) => [vorher, danach]))) {
		const fertig = lesen([], '', satz);
		const vorhin = zusammen(fertig.zutaten);
		// Wie aus einem Import, mit allen Zahlen im Text, und wie getippt.
		for (const text of new Set([satz, fertig.text]))
			for (const m of text.matchAll(zahl)) {
				n.geprueft++;
				const [davor, dahinter] = [text.slice(0, m.index), text.slice(m.index + m[0].length)];
				const ohne = zusammen(lesen(fertig.zutaten, text, davor + dahinter).zutaten);
				if (ohne.join() !== vorhin.join()) falsch.push(`${text}: ${vorhin} wird ohne die ${m[1]} ${ohne}`);
				const doppelt = zusammen(lesen(fertig.zutaten, text, `${davor}${Number(m[1]) * 2}${m[2]}${dahinter}`).zutaten);
				const [alt, neu] = [vorhin.filter((x) => !doppelt.includes(x)), doppelt.filter((x) => !vorhin.includes(x))];
				if (alt.length === 0 && neu.length === 0) continue;
				n.gewachsen++;
				const mehr = parseFloat(neu[0]) - parseFloat(alt[0]);
				if (alt.length !== 1 || neu.length !== 1 || ![1, 1000].includes(Math.round(mehr / Number(m[1])))) falsch.push(`${text}: ${vorhin} wird mit ${Number(m[1]) * 2} ${doppelt}`);
			}
	}
	expect(falsch).toEqual([]);
	expect(n.geprueft).toBeGreaterThan(700);
	expect(n.gewachsen).toBeGreaterThan(500);
});
