/** Lesen lassen im Editor (lib/vorleser.svelte.ts): Weiterschreiben, Abbrechen und Scheitern, während das Modell liest. */
import { beforeEach, describe, expect, it } from 'vitest';
import { abschrift_auswerten } from '#lib/gelesen';
import { rezept_leer } from '#lib/rezept_bearbeiten';
import { neuer_schritt, neues_dokument } from '#lib/rezept_dokument';
import { RezeptEditor, type Ablage, type Leitung } from '#lib/rezept_editor.svelte';
import type { Editorleitung } from '#lib/rezept_leitung';
import { Vorleser } from '#lib/vorleser.svelte';
import { PFANNKUCHEN } from './ki_anbieter';

type Antwort = Awaited<ReturnType<Editorleitung['vorlesen']>>;
let editor: RezeptEditor;
let vorleser: Vorleser;
let antworten: (a: Antwort) => void;
let gesagt: string[];
let gefragt: unknown[];

const rezept = () => abschrift_auswerten({ ...PFANNKUCHEN, fraglich: [], zutaten: PFANNKUCHEN.zutaten.map((z) => ({ ...z, schritt: z.schritt && z.schritt - 1 })) });
beforeEach(() => {
	gesagt = [];
	gefragt = [];
	const nie = () => new Promise<never>(() => {});
	const leitung: Leitung = { sichern: nie, lesen: nie, behalten: nie, hochladen: nie, wieder_anlegen: nie };
	const ablage: Ablage = { schreiben: async () => 'da' };
	editor = new RezeptEditor({ version: 1, entwurf: true, dokument: neues_dokument() }, { leitung, ablage });
	vorleser = new Vorleser(
		editor,
		{
			vorlesen: (was, signal) => {
				gefragt.push(was);
				return new Promise<Antwort>((fertig) => {
					antworten = fertig;
					signal.addEventListener('abort', () => fertig({ art: 'netz' }));
				});
			}
		},
		{ warum: (a) => (a.art === 'abgelehnt' ? a.fehler : 'Keine Verbindung.'), sagen: (t) => void gesagt.push(t) }
	);
});

const TEXT = 'Rührei\n3 Eier\n1 EL Butter\n\nEier verquirlen.\nStocken lassen.';
const texte = () => editor.dok.schritte.map((s) => s.text);

it('setzt das Rezept in einem Zug ein, und ein Rückgängig gibt das leere zurück', async () => {
	const lauf = vorleser.fotos([new Blob(['x'])]);
	expect(vorleser.laeuft).toBe(true);
	antworten({ art: 'da', rezept: rezept() });
	expect(await lauf).toMatchObject({ erster: editor.dok.schritte[0].id, fraglich: 2, unberuehrt: true });
	expect([vorleser.laeuft, editor.dok.titel, editor.dok.schritte.length]).toEqual([false, 'Pfannkuchen', 3]);
	editor.rueckgaengig();
	expect(rezept_leer(editor.dok)).toBe(true);
	expect([editor.kann_zurueck, editor.dok.fraglich]).toEqual([false, []]);
});

it('lässt stehen, was währenddessen jemand schreibt, und nimmt beim Rückgängig nur das Gelesene weg', async () => {
	const lauf = vorleser.fotos([new Blob(['x'])]);
	editor.aendern((d) => ({ ...d, titel: 'Mein Name' }), 'titel');
	editor.aendern((d) => ({ ...d, schritte: [neuer_schritt({ text: 'Schürze an.' })] }), 'text');
	antworten({ art: 'da', rezept: rezept() });
	expect(await lauf).toMatchObject({ unberuehrt: false });
	expect(editor.dok.titel).toBe('Mein Name');
	expect(texte()[0]).toBe('Schürze an.');
	expect(texte()).toHaveLength(4);
	editor.rueckgaengig();
	expect([editor.dok.titel, texte()]).toEqual(['Mein Name', ['Schürze an.']]);
});

describe('Ging es nicht', () => {
	it('mit Fotos bleibt alles, wie es war, und es steht da, warum', async () => {
		const lauf = vorleser.fotos([new Blob(['x'])]);
		antworten({ art: 'abgelehnt', fehler: 'Darauf war kein Rezept zu erkennen.' });
		expect(await lauf).toBeNull();
		expect(gesagt).toEqual(['Darauf war kein Rezept zu erkennen. Die Fotos sind noch da.']);
		expect(editor.kann_zurueck).toBe(false);
	});

	it('mit Text teilt ihn Styr selbst auf', async () => {
		const lauf = vorleser.text(TEXT, null);
		antworten({ art: 'netz' });
		await lauf;
		expect([editor.dok.titel, texte()]).toEqual(['Rührei', ['Eier verquirlen.', 'Stocken lassen.']]);
		expect(gesagt).toEqual(['Keine Verbindung. Styr hat den Text selbst aufgeteilt.']);
	});
});

it('Abbrechen: Fotos kommen nicht mehr, Text teilt Styr selbst auf, beides ohne Meldung', async () => {
	const fotos = vorleser.fotos([new Blob(['x'])]);
	vorleser.abbrechen();
	expect([await fotos, vorleser.laeuft, rezept_leer(editor.dok)]).toEqual([null, false, true]);
	const text = vorleser.text(TEXT, null);
	vorleser.abbrechen();
	await text;
	expect(editor.dok.titel).toBe('Rührei');
	expect(gesagt).toEqual([]);
});

it('ohne Modell fragt niemand, und der Text kommt hinter den Schritt, an dem man ist', async () => {
	const [a, b] = [neuer_schritt({ text: 'Eins.' }), neuer_schritt({ text: 'Zwei.' })];
	editor.aendern((d) => ({ ...d, titel: 'Da', schritte: [a, b] }));
	await vorleser.text('Drei.\nVier.\nFünf.', a.id, { selbst: true });
	expect([texte(), editor.dok.titel, gefragt]).toEqual([['Eins.', 'Drei.', 'Vier.', 'Fünf.', 'Zwei.'], 'Da', []]);
});

it('verlangt der Server einen neuen Hinweis, ändert sich nichts, und niemand teilt den Text heimlich selbst auf', async () => {
	const foto = vorleser.fotos([new Blob(['x'])]);
	antworten({ art: 'hinweis' });
	const text = foto.then((e) => (expect(e).toBe('hinweis'), vorleser.text(TEXT, null, { gesprochen: true })));
	await new Promise((f) => setTimeout(f));
	antworten({ art: 'hinweis' });
	expect(await text).toBe('hinweis');
	expect([rezept_leer(editor.dok), gesagt, vorleser.laeuft]).toEqual([true, [], false]);
});

it('Diktate kommen in der Reihenfolge ins Rezept, in der sie gesagt sind, auch wenn das erste lange gelesen wird', async () => {
	const erstes = vorleser.der_reihe_nach(() => vorleser.text(TEXT, null, { gesprochen: true }));
	let gesagt2 = false;
	const zweites = vorleser.der_reihe_nach(async () => {
		gesagt2 = true;
		editor.aendern((d) => ({ ...d, schritte: [...d.schritte, neuer_schritt({ text: 'Danach servieren.' })] }));
	});
	const drittes = vorleser.der_reihe_nach(() => vorleser.text('Eins.\nZwei.\nDrei.', null, { gesprochen: true }));
	await new Promise((f) => setTimeout(f));
	expect([gefragt.length, gesagt2, texte()]).toEqual([1, false, []]);
	antworten({ art: 'da', rezept: rezept() });
	await Promise.all([erstes, zweites]);
	expect(texte().at(-1)).toBe('Danach servieren.');
	expect(texte()).toHaveLength(4);
	// Bricht jemand das laufende ab, ist das nächste dran, und keins hält die anderen auf.
	expect(gefragt).toHaveLength(2);
	const viertes = vorleser.der_reihe_nach(async () => Promise.reject(new Error('x')));
	vorleser.abbrechen();
	await drittes;
	await expect(viertes).rejects.toThrow('x');
	expect(await vorleser.der_reihe_nach(async () => 5)).toBe(5);
});
