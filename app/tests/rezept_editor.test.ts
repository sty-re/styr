/**
 * Der Rezepteditor ohne Browser (2026-12-23): Verlauf, laufendes Sichern,
 * Zusammenführen bei 409, Nachholen ohne Netz, dazu die Handgriffe am
 * Dokument. Der Server ist hier einer aus Pappe.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RezeptEditor, SICHERN_NACH_MS } from '#lib/rezept_editor.svelte';
import { zusammenfuehren } from '#lib/rezept_abgleich';
import {
	gleichzeitig_setzen,
	im_plan_einhaengen,
	ist_gleichzeitig,
	satz_uebernehmen,
	schritt_aendern,
	schritt_einfuegen,
	schritt_entfernen,
	schritt_teilen,
	schritt_verbinden,
	schritt_verdoppeln,
	schritt_verschieben,
	verb_setzen,
	zeit_setzen,
	zutat_setzen,
	zwei_fotos
} from '#lib/rezept_bearbeiten';
import { neue_zutat, neuer_schritt, neues_dokument, vorgaenger, type Rezeptdokument } from '#lib/rezept_dokument';
import { kopf_vergleichen } from '#lib/rezept_unterschied';
import { ablauf_ableiten, eigene_verben, kurz_verb, verb_finden } from '#lib/verben';
import { zeitplan, zeitplan_mit_rezepten } from '#lib/zeitplan';
import { anleitung_lesen } from '#lib/anleitung';
import type { Datensatz } from '#lib/rezept_ablage';
import { Bereich, Server, Tab, geraet, kopie, seite_html } from './browser_pappe';

const dok = (...texte: string[]): Rezeptdokument => ({ ...neues_dokument('Suppe'), schritte: texte.map((text) => neuer_schritt({ text })) });
const texte = (d: Rezeptdokument) => d.schritte.map((s) => s.text);
const text = (d: Rezeptdokument, i: number, t: string) => schritt_aendern(d, d.schritte[i].id, { text: t });

const REZEPT = crypto.randomUUID();
const ANNA = 'anna';
/** Ein Editor in einem Tab, am echten Server aus Pappe (tests/browser_pappe.ts). */
function aufbau(d = dok('Zwiebeln schneiden.', 'Anbraten.', 'Köcheln.'), { entwurf = false, mit_locks = true, verkleinern }: { entwurf?: boolean; mit_locks?: boolean; verkleinern?: (b: Blob) => Promise<Blob> } = {}) {
	const server = new Server(REZEPT, d, entwurf);
	const g = geraet(server, { mit_locks });
	const tab = new Tab(g);
	const gesagt: string[] = [];
	const oeffnen = (in_tab = tab) => {
		const b = { wer: ANNA, rezept: REZEPT, id: crypto.randomUUID() };
		const los = in_tab.seite.festhalten(b);
		const editor = new RezeptEditor(kopie(server.stand), { leitung: in_tab.seite.leitung_fuer(REZEPT, ANNA), ablage: in_tab.seite.ablage_fuer(b), sagen: (t) => gesagt.push(t), verkleinern });
		return { editor, zu: async () => (await editor.schliessen(), los()) };
	};
	const im_geraet = () => g.db.alles<Datensatz>('bearbeitungen');
	return { server, g, tab, oeffnen, ...oeffnen(), gesagt, im_geraet, fotos_im_geraet: () => g.db.alles('fotos').length };
}

// netz.ts braucht SvelteKit im Browser. Hier zählt nur, was davon die Leitung benutzt.
vi.mock('#lib/netz', () => ({ offline: () => false, am_netz: (f: unknown) => f instanceof TypeError }));
vi.mock('#lib/pfad', () => ({ pfad: (p: string) => p }));

vi.setConfig({ testTimeout: 3000 });
beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('IDBKeyRange', Bereich);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
const warten = (ms = SICHERN_NACH_MS + 50) => vi.advanceTimersByTimeAsync(ms);

describe('Verlauf', () => {
	it('geht Schritt für Schritt zurück und wieder vor', async () => {
		const { editor, server } = aufbau();
		editor.aendern((d) => text(d, 0, 'A'));
		editor.aendern((d) => text(d, 1, 'B'));
		editor.rueckgaengig();
		expect(texte(editor.dok)).toEqual(['A', 'Anbraten.', 'Köcheln.']);
		editor.wiederholen();
		expect(texte(editor.dok)).toEqual(['A', 'B', 'Köcheln.']);
		editor.rueckgaengig();
		editor.rueckgaengig();
		expect(editor.kann_zurueck).toBe(false);
		editor.aendern((d) => text(d, 2, 'C'));
		expect(editor.kann_vor).toBe(false);
		await warten();
		expect(texte(server.stand.dokument)).toEqual(['Zwiebeln schneiden.', 'Anbraten.', 'C']);
	});
	it('fasst Tippen zusammen, bis das Feld verlassen ist', () => {
		const { editor } = aufbau();
		for (const t of ['K', 'Ko', 'Koc']) editor.aendern((d) => text(d, 0, t), 'text');
		editor.gruppe_beenden();
		editor.aendern((d) => text(d, 0, 'Kochen'), 'text');
		editor.rueckgaengig();
		expect(editor.dok.schritte[0].text).toBe('Koc');
		editor.rueckgaengig();
		expect(editor.dok.schritte[0].text).toBe('Zwiebeln schneiden.');
	});
	it('zählt nicht, was das Textfeld selbst zurückgenommen hat', () => {
		const { editor } = aufbau();
		editor.aendern((d) => text(d, 0, 'Zwiebeln schneiden. X'), 'text');
		editor.aendern((d) => text(d, 0, 'Zwiebeln schneiden.'), 'text');
		expect(editor.kann_zurueck).toBe(false);
	});
	it('behält beim Zurückgehen, was der Server ergänzt hat', async () => {
		const { editor } = aufbau();
		const id = editor.dok.schritte[1].id;
		editor.aendern((d) => zutat_setzen(d, id, neue_zutat({ name: 'Öl', menge: 2, einheit: 'EL' })));
		editor.aendern((d) => text(d, 0, 'A'));
		await warten();
		editor.rueckgaengig();
		expect(editor.dok.schritte[1].zutaten[0].lebensmittelId).not.toBeNull();
	});
});

describe('Sichern', () => {
	it('schickt nie zwei Anfragen zugleich und am Ende den letzten Stand', async () => {
		const { editor, server, tab, im_geraet } = aufbau();
		tab.hin = 2000;
		editor.aendern((d) => text(d, 0, 'A'));
		await warten();
		editor.aendern((d) => text(d, 0, 'AB'));
		await warten();
		editor.aendern((d) => text(d, 0, 'ABC'));
		expect(im_geraet()).toHaveLength(1);
		await warten(10_000);
		// Zwei Anfragen, die zweite kannte die Antwort der ersten.
		expect(server.stand.version).toBe(3);
		expect(server.anfragen).toHaveLength(2);
		expect(server.stand.dokument.schritte[0].text).toBe('ABC');
		expect(editor.zustand).toBe('gesichert');
		expect(im_geraet()).toEqual([]);
	});
	it('nimmt beim Tippen das Leerzeichen am Ende nicht weg', async () => {
		const { editor } = aufbau();
		editor.aendern((d) => text(d, 0, 'Zwiebeln '));
		await warten();
		expect(editor.dok.schritte[0].text).toBe('Zwiebeln ');
	});
	it('nennt im gebauten Satz den Namen, den das Lebensmittel schon hat', async () => {
		const { editor } = aufbau(neues_dokument('X'));
		const s = verb_setzen(neuer_schritt({ zutaten: [neue_zutat({ name: 'Zwiebel' })] }), verb_finden('Schneiden')!);
		editor.aendern((d) => ({ ...d, schritte: [s] }));
		expect(texte(editor.dok)).toEqual(['Zwiebel schneiden.']);
		await warten();
		expect(texte(editor.dok)).toEqual(['Zwiebeln schneiden.']);
	});
	it('sagt, warum der Server ablehnt, und versucht es nach der nächsten Änderung wieder', async () => {
		const { editor, tab } = aufbau();
		tab.statt = () => new Response('{"fehler":"So nicht."}', { status: 400, headers: { 'x-styr': '1' } });
		editor.aendern((d) => text(d, 0, 'A'));
		await warten(60_000);
		expect([editor.zustand, editor.fehler]).toEqual(['abgelehnt', 'So nicht.']);
		tab.statt = null;
		editor.aendern((d) => text(d, 0, 'AB'));
		await warten();
		expect(editor.zustand).toBe('gesichert');
	});
});

describe('Jemand anderes war schneller', () => {
	it('führt Änderungen an verschiedenen Schritten zusammen, auch im Verlauf', async () => {
		const { editor, server, gesagt } = aufbau();
		server.fremd((d) => text(d, 2, 'Eine Stunde köcheln.'));
		editor.aendern((d) => text(d, 0, 'Zwiebeln würfeln.'));
		await warten();
		const beides = ['Zwiebeln würfeln.', 'Anbraten.', 'Eine Stunde köcheln.'];
		expect(texte(editor.dok)).toEqual(beides);
		expect(texte(server.stand.dokument)).toEqual(beides);
		editor.rueckgaengig();
		expect(texte(editor.dok)).toEqual(['Zwiebeln schneiden.', 'Anbraten.', 'Eine Stunde köcheln.']);
		expect([server.fassungen.size, gesagt]).toEqual([0, []]);
	});
	it('zeigt bei demselben Schritt den fremden Stand und behält den eigenen als Fassung', async () => {
		const { editor, server, gesagt } = aufbau();
		server.fremd((d) => text(d, 0, 'Zwiebeln hacken.'));
		editor.aendern((d) => text(d, 0, 'Zwiebeln würfeln.'));
		await warten();
		expect(texte(editor.dok)[0]).toBe('Zwiebeln hacken.');
		expect(texte([...server.fassungen.values()][0].dokument)[0]).toBe('Zwiebeln würfeln.');
		expect(gesagt).toEqual(['Clara hat gerade dasselbe geändert. Dein Stand liegt unter Fassungen.']);
		expect([editor.zustand, editor.kann_zurueck]).toEqual(['gesichert', false]);
	});
	it('erkennt Streit auch beim Löschen, Umsortieren und bei Zutaten', () => {
		const b = dok('A', 'B', 'C');
		const streit = (m: Rezeptdokument, f: Rezeptdokument) => zusammenfuehren(b, m, f).streit;
		expect(streit(schritt_entfernen(b, b.schritte[1].id), text(b, 1, 'B2'))).toBe(true);
		expect(streit(schritt_entfernen(b, b.schritte[1].id), text(b, 0, 'A2'))).toBe(false);
		expect(streit(schritt_verschieben(b, 0, 2), schritt_verschieben(b, 0, 1))).toBe(true);
		const mit = (d: Rezeptdokument, i: number, name: string) => zutat_setzen(d, d.schritte[i].id, neue_zutat({ name }));
		expect(streit(mit(b, 0, 'Salz'), mit(b, 1, 'Öl'))).toBe(false);
		expect(streit(mit(b, 0, 'Salz'), mit(b, 0, 'Öl'))).toBe(true);
	});
	it('setzt neue Schritte beider an ihre Stelle', () => {
		const b = dok('A', 'B');
		const m = { ...b, schritte: [b.schritte[0], neuer_schritt({ text: 'mein' }), b.schritte[1]] };
		const f = { ...b, schritte: [b.schritte[1], neuer_schritt({ text: 'fremd' }), b.schritte[0]] };
		const e = zusammenfuehren(b, m, f);
		expect(e.streit).toBe(false);
		expect(texte(e.dokument)).toEqual(['B', 'fremd', 'A', 'mein']);
	});
});

describe('Im Gerät', () => {
	it('liegt gleich nach jeder Änderung, lange vor der Anfrage', async () => {
		const { editor, server, im_geraet } = aufbau();
		editor.aendern((d) => text(d, 0, 'A'));
		expect(editor.gemerkt).toBe(false);
		await warten(5);
		expect([editor.gemerkt, im_geraet()[0].stand.dokument.schritte[0].text, server.anfragen]).toEqual([true, 'A', []]);
	});
	it('geht hoch, sobald das Netz da ist', async () => {
		const { editor, server, tab, im_geraet } = aufbau();
		tab.netz = false;
		editor.aendern((d) => text(d, 0, 'A'));
		await warten();
		expect(editor.zustand).toBe('ohne_netz');
		expect(im_geraet()).toHaveLength(1);
		tab.netz = true;
		await warten(30_000);
		expect(texte(server.stand.dokument)[0]).toBe('A');
		expect([editor.zustand, im_geraet()]).toEqual(['gesichert', []]);
	});
	it('hält Text und Foto in einem Zug: Passt eins nicht hinein, gilt beides nicht als gemerkt', async () => {
		const { editor, tab, g, im_geraet } = aufbau();
		tab.netz = false;
		editor.aendern((d) => text(d, 0, 'A'));
		await warten(5);
		g.db.platz = 20_000;
		editor.foto_setzen(null, new Blob([new Uint8Array(50_000)]));
		await warten();
		expect([editor.gemerkt, editor.ablage_geht, editor.sauber]).toEqual([false, false, false]);
		// Was vorher dalag, ist noch ganz da.
		expect(im_geraet()[0].stand.dokument).toMatchObject({ bildId: null, schritte: [{ text: 'A' }, {}, {}] });
		g.db.platz = Infinity;
		editor.aendern((d) => text(d, 0, 'AB'));
		await warten(5);
		expect([editor.gemerkt, editor.ablage_geht]).toEqual([true, true]);
	});
	it('sagt, wenn der Browser gar nichts ablegt', async () => {
		const { editor, tab, g } = aufbau();
		[tab.netz, g.db.gesperrt] = [false, true];
		editor.foto_setzen(null, new Blob(['x']));
		await warten();
		expect([editor.zustand, editor.ablage_geht, editor.gemerkt]).toEqual(['ohne_netz', false, false]);
		// Ist es oben, gibt es nichts mehr zu fragen.
		tab.netz = true;
		await warten(30_000);
		expect([editor.sauber, editor.gemerkt]).toEqual([true, true]);
	});
	it('sichert ein Foto erst im Dokument, wenn es oben ist, und bis dahin bleibt das alte', async () => {
		const { editor, server, tab, im_geraet, fotos_im_geraet } = aufbau();
		editor.foto_setzen(null, new Blob(['alt']));
		await warten();
		const altes = server.stand.dokument.bildId;
		expect(altes).toBe(editor.dok.bildId);
		tab.statt = (weg) => (weg.includes('schrittbild') ? seite_html(502) : null);
		editor.foto_setzen(null, new Blob(['neu']));
		editor.aendern((d) => text(d, 0, 'A'));
		await warten();
		expect(server.stand.dokument).toMatchObject({ bildId: altes, schritte: [{ text: 'A' }, {}, {}] });
		expect([editor.foto(editor.dok.bildId)?.zustand, fotos_im_geraet()]).toEqual(['wartet', 1]);
		tab.statt = null;
		await warten(30_000);
		expect(server.stand.dokument.bildId).toBe(editor.dok.bildId);
		expect([server.ohne_bytes, im_geraet(), fotos_im_geraet()]).toEqual([[], [], 0]);
	});
});

/* Die Funde aus den Prüfungen vom 2026-12-23, jeder einzeln. Dasselbe in zufälliger Folge: rezept_editor_zwei.test.ts. */
describe('Nichts verschwindet spurlos', () => {
	it('nimmt in die Fassung auf, was während des Streits getippt wurde', async () => {
		const { editor, server, tab } = aufbau();
		server.fremd((d) => text(d, 0, 'Zwiebeln hacken.'));
		tab.hin = 1000;
		editor.aendern((d) => text(d, 0, 'A'));
		await warten();
		editor.aendern((d) => text(d, 0, 'A und mehr'));
		await warten(1000);
		editor.aendern((d) => text(d, 0, 'A und noch mehr'));
		await warten(20_000);
		expect([...server.fassungen.values()].map((f) => f.dokument.schritte[0].text)).toEqual(['A und noch mehr']);
		expect(texte(editor.dok)[0]).toBe('Zwiebeln hacken.');
	});
	it('nennt in der Fassung ein Foto, das noch unterwegs ist, und schickt es nach', async () => {
		const { editor, server, tab } = aufbau();
		server.fremd((d) => text(d, 0, 'Zwiebeln hacken.'));
		tab.hin = 3000;
		editor.aendern((d) => text(d, 0, 'A'));
		editor.foto_setzen(editor.dok.schritte[0].id, new Blob(['x']));
		const bild = editor.dok.schritte[0].bildId;
		await warten(60_000);
		const [{ dokument }] = server.fassungen.values();
		expect([dokument.schritte[0].text, dokument.schritte[0].bildId, server.ohne_bytes]).toEqual(['A', bild, []]);
	});
	it('legt einen aufgeräumten leeren Entwurf auch dann wieder an, wenn nur ein Foto dazukam', async () => {
		const { editor, server, im_geraet } = aufbau(neues_dokument(), { entwurf: true });
		server.loeschen();
		editor.foto_setzen(null, new Blob(['x']));
		await warten();
		expect([server.stand.dokument.bildId, server.ohne_bytes, editor.zustand, editor.sauber, im_geraet()]).toEqual([editor.dok.bildId, [], 'gesichert', true, []]);
	});
	it('schickt für die Fassung auch ein Foto noch einmal, das mit dem gelöschten Rezept verschwunden ist', async () => {
		const { editor, server, tab } = aufbau();
		tab.statt = (weg) => (weg.includes('schrittbild') ? null : seite_html(504));
		editor.aendern((d) => text(d, 0, 'A'));
		editor.foto_setzen(editor.dok.schritte[0].id, new Blob(['x']));
		const bild = editor.dok.schritte[0].bildId!;
		await warten();
		expect(server.fotos.has(bild)).toBe(true);
		// Das Rezept geht, samt Foto. Ein anderer Tab legt es wieder an und schreibt hinein.
		server.loeschen();
		server.wieder_anlegen();
		server.fremd(() => dok('Ganz anders.'));
		tab.statt = null;
		await warten(60_000);
		const [{ dokument }] = server.fassungen.values();
		expect([dokument.schritte[0].text, dokument.schritte[0].bildId, server.ohne_bytes]).toEqual(['A', bild, []]);
	});
	it('nennt in der Fassung auch das Foto, das schon oben war, während das nächste noch hochlädt', async () => {
		const { editor, server, tab } = aufbau();
		editor.foto_setzen(editor.dok.schritte[0].id, new Blob(['eins']));
		editor.foto_setzen(editor.dok.schritte[1].id, new Blob(['zwei']));
		const [eins, zwei] = editor.dok.schritte.map((s) => s.bildId);
		tab.statt = (weg) => {
			if (weg.includes(eins!) && !server.fotos.has(eins!)) {
				// Nur das zweite Foto braucht lange. Inzwischen hat jemand anderes dieselben Schritte geändert.
				tab.hin = 2500;
				setTimeout(() => (tab.hin = 0), 2);
				server.fremd((d) => ({ ...d, schritte: [neuer_schritt({ text: 'Fremd' })] }));
			}
			return null;
		};
		await warten(60_000);
		const [{ dokument }] = server.fassungen.values();
		expect([dokument.schritte.map((s) => s.bildId), server.ohne_bytes]).toEqual([[eins, zwei, null], []]);
	});

	it.each([
		['noch nicht angekommen', true],
		['schon angekommen, nur die Antwort fehlt', false]
	])('Zurückgenommen, während die Anfrage %s ist: Es gilt, was dasteht', async (_, kommt_spaet) => {
		const { editor, server, tab, im_geraet } = aufbau();
		// Der Editor hat aufgegeben, die Anfrage kommt vielleicht noch an.
		let verspaetet = () => {};
		tab.statt = (weg, init) => {
			if (init.method !== 'PUT') return null;
			verspaetet = () => void server.annehmen(weg, init, ANNA);
			if (!kommt_spaet) verspaetet();
			return seite_html(504);
		};
		editor.aendern((d) => text(d, 0, 'B'));
		await warten();
		tab.statt = null;
		editor.rueckgaengig();
		await warten(5);
		// Dasselbe wie die Basis, aber niemand weiß, was oben gilt: Es bleibt im Gerät.
		expect([editor.sauber, im_geraet().length]).toEqual([false, 1]);
		await warten(30_000);
		verspaetet();
		expect(texte(server.stand.dokument)[0]).toBe('Zwiebeln schneiden.');
		expect([editor.sauber, texte(editor.dok)[0], im_geraet()]).toEqual([true, 'Zwiebeln schneiden.', []]);
	});
	it('zieht auch eine Kopie mit, wenn ihr Lebensmittel in einem anderen aufgegangen ist', () => {
		const kraut = neue_zutat({ name: 'Blaukraut', lebensmittelId: crypto.randomUUID(), menge: 1 });
		const b = dok('A');
		b.schritte[0].zutaten = [kraut];
		const v = schritt_verdoppeln(b, b.schritte[0].id)!;
		const rotkohl = { ...kraut, lebensmittelId: crypto.randomUUID(), name: 'Rotkohl' };
		const f = { ...b, schritte: [{ ...b.schritte[0], zutaten: [rotkohl] }] };
		const e = zusammenfuehren(b, v.dokument, f);
		expect(e.streit).toBe(false);
		expect(e.dokument.schritte.map((s) => [s.zutaten[0].lebensmittelId, s.zutaten[0].name])).toEqual(Array(2).fill([rotkohl.lebensmittelId, 'Rotkohl']));
	});
	it('erkennt die eigene Änderung auch, wenn danach noch jemand anderes gesichert hat', async () => {
		const { editor, server, tab } = aufbau();
		tab.antwort_weg = true;
		editor.aendern((d) => text(d, 0, 'B'));
		await warten();
		server.fremd((d) => text(d, 2, 'Lange köcheln.'));
		editor.rueckgaengig();
		tab.antwort_weg = false;
		await warten(30_000);
		expect(texte(server.stand.dokument)).toEqual(['Zwiebeln schneiden.', 'Anbraten.', 'Lange köcheln.']);
		expect(server.fassungen.size).toBe(0);
	});
	it('ein abgelehntes Foto übersteht Rückgängig und Wiederholen', async () => {
		const { editor, server, tab, fotos_im_geraet } = aufbau();
		tab.statt = (weg) => (weg.includes('schrittbild') ? seite_html(413) : null);
		editor.foto_setzen(null, new Blob(['riesig']));
		const bild = editor.dok.bildId!;
		await warten();
		editor.rueckgaengig();
		await warten();
		expect([editor.sauber, fotos_im_geraet()]).toEqual([true, 0]);
		editor.wiederholen();
		await warten();
		expect(fotos_im_geraet()).toBe(1);
		tab.statt = null;
		editor.foto_nochmal(bild);
		await warten();
		expect([server.stand.dokument.bildId, server.ohne_bytes]).toEqual([bild, []]);
	});
	it('ein abgelehntes Foto übersteht auch einen Streit um seinen Schritt', async () => {
		const { editor, server, tab, im_geraet, fotos_im_geraet } = aufbau();
		tab.statt = (weg) => (weg.includes('schrittbild') ? seite_html(413) : null);
		editor.foto_setzen(editor.dok.schritte[0].id, new Blob(['riesig']));
		const bild = editor.dok.schritte[0].bildId!;
		await warten();
		server.fremd((d) => text(d, 0, 'Fremd'));
		editor.aendern((d) => text(d, 0, 'Meins'));
		await warten();
		// Der Text wird eine Fassung. Das Foto kann dort nicht stehen, also bleibt es am Schritt und im Gerät.
		expect([...server.fassungen.values()].map(({ dokument: f }) => [f.schritte[0].text, f.schritte[0].bildId])).toEqual([['Meins', null]]);
		expect(editor.dok.schritte[0]).toMatchObject({ text: 'Fremd', bildId: bild });
		expect([editor.foto(bild)?.zustand, im_geraet().length, fotos_im_geraet()]).toEqual(['fehler', 1, 1]);
		tab.statt = null;
		editor.foto_nochmal(bild);
		await warten();
		expect([server.stand.dokument.schritte[0].bildId, server.ohne_bytes, im_geraet()]).toEqual([bild, [], []]);
	});
	it('hat der andere dort selbst ein Foto gemacht, bekommt das abgelehnte einen eigenen Schritt', async () => {
		const { editor, server, tab } = aufbau();
		tab.statt = (weg) => (weg.includes('schrittbild') ? seite_html(413) : null);
		editor.foto_setzen(editor.dok.schritte[0].id, new Blob(['riesig']));
		const bild = editor.dok.schritte[0].bildId!;
		await warten();
		const fremdes = crypto.randomUUID();
		server.fotos.set(fremdes, { bytes: new ArrayBuffer(1), wer: 'Clara' });
		server.fremd((d) => schritt_aendern(d, d.schritte[0].id, { bildId: fremdes }));
		editor.aendern((d) => text(d, 0, 'Meins'));
		await warten();
		expect(editor.dok.schritte.map((s) => s.bildId)).toEqual([fremdes, bild, null, null]);
	});
	it('ein abgelehntes Foto betrifft nur sich selbst, und es steht da, welches', async () => {
		const { editor, server, tab, gesagt, im_geraet, fotos_im_geraet } = aufbau();
		editor.foto_setzen(editor.dok.schritte[1].id, new Blob(['gut']));
		editor.foto_setzen(null, new Blob(['riesig']));
		const [gutes, riesig] = [editor.dok.schritte[1].bildId, editor.dok.bildId];
		tab.statt = (weg) => (weg.includes(riesig!) ? seite_html(413) : null);
		editor.aendern((d) => text(d, 0, 'A'));
		await warten(3000);
		expect(server.stand.dokument).toMatchObject({ bildId: null, schritte: [{ text: 'A' }, { bildId: gutes }, {}] });
		expect(gesagt).toEqual(['Das Titelbild ließ sich nicht hochladen: Das ist zu groß.']);
		expect([editor.foto(riesig)?.zustand, im_geraet().length, fotos_im_geraet()]).toEqual(['fehler', 1, 2]);
		// Weggenommen ist die Sache erledigt.
		editor.aendern((d) => ({ ...d, bildId: null }));
		await warten();
		expect([editor.sauber, im_geraet().length]).toEqual([true, 0]);
	});
});

describe('Fertig', () => {
	it('macht aus einem fremden Stand kein fertiges Rezept', async () => {
		const { editor, server } = aufbau(dok('A'), { entwurf: true });
		server.fremd((d) => text(d, 0, 'Fremd'));
		editor.aendern((d) => text(d, 0, 'Meins'));
		const fertig = editor.veroeffentlichen();
		await warten();
		expect([await fertig, server.stand.entwurf, editor.entwurf]).toEqual([false, true, true]);
		// Jetzt steht der fremde Stand da. Wer noch einmal tippt, meint den.
		const nochmal = editor.veroeffentlichen();
		await warten();
		expect([await nochmal, server.stand.entwurf]).toEqual([true, false]);
	});
	it('zeigt erst, was jemand anderes dazugeschrieben hat, auch ohne Streit', async () => {
		const { editor, server, gesagt } = aufbau(undefined, { entwurf: true });
		server.fremd((d) => text(d, 2, 'Ungesehen.'));
		editor.aendern((d) => text(d, 0, 'Meins.'));
		const fertig = editor.veroeffentlichen();
		await warten();
		expect([await fertig, server.stand.entwurf]).toEqual([false, true]);
		expect(texte(editor.dok)).toEqual(['Meins.', 'Anbraten.', 'Ungesehen.']);
		expect(gesagt).toEqual(['Clara hat inzwischen etwas geändert. Sieh es dir an und tippe noch einmal auf „Fertig“.']);
		// Eigenes geht trotzdem gleich hoch, nur eben als Entwurf.
		expect(texte(server.stand.dokument)[0]).toBe('Meins.');
		void editor.veroeffentlichen();
		await warten();
		expect(server.veroeffentlicht.map((v) => texte(v.dokument))).toEqual([['Meins.', 'Anbraten.', 'Ungesehen.']]);
	});
	it('nimmt alle Fotos mit und wird ohne sie nicht fertig', async () => {
		const { editor, server, tab } = aufbau(dok('A'), { entwurf: true });
		editor.foto_setzen(null, new Blob(['x']));
		tab.statt = (weg) => (weg.includes('schrittbild') ? seite_html(503) : null);
		const ohne = editor.veroeffentlichen();
		await warten(1);
		expect([await ohne, server.stand.entwurf]).toEqual([false, true]);
		tab.statt = null;
		const mit = editor.veroeffentlichen();
		await warten(20);
		expect([await mit, server.veroeffentlicht[0].dokument.bildId, server.ohne_bytes]).toEqual([true, editor.dok.bildId, []]);
	});
});

describe('Ein Foto vom Telefon braucht Zeit', () => {
	/** Verkleinern dauert zwei Sekunden. */
	const langsam = (b: Blob) => new Promise<Blob>((r) => setTimeout(() => r(b), 2000));
	it('es hängt sofort am gewählten Schritt, und „Fertig“ wartet darauf', async () => {
		const { editor, server } = aufbau(undefined, { entwurf: true, verkleinern: langsam });
		editor.foto_setzen(editor.dok.schritte[0].id, new Blob(['gross']));
		editor.foto_setzen(null, new Blob(['auch gross']));
		const { bildId, schritte } = editor.dok;
		expect([bildId, schritte[0].bildId].every(Boolean)).toBe(true);
		const fertig = editor.veroeffentlichen();
		await warten(1000);
		expect([server.stand.entwurf, editor.gemerkt, editor.sauber]).toEqual([true, false, false]);
		await warten(5000);
		expect(await fertig).toBe(true);
		expect(server.veroeffentlicht[0].dokument).toMatchObject({ bildId, schritte: [{ bildId: schritte[0].bildId }, {}, {}] });
		expect(server.ohne_bytes).toEqual([]);
	});
	it('was kein Bild ist, verschwindet wieder, auch aus dem Verlauf', async () => {
		const { editor, server, gesagt } = aufbau(undefined, { verkleinern: () => Promise.reject(new Error('kein Bild')) });
		editor.foto_setzen(null, new Blob(['text']));
		await warten();
		expect([editor.dok.bildId, editor.kann_zurueck, editor.sauber, gesagt, server.stand.version]).toEqual([null, false, true, ['Dieses Bild lässt sich nicht lesen.'], 1]);
	});
});

describe('Rückgängig', () => {
	it('nimmt mit Rückgängig nur Eigenes zurück', async () => {
		const { editor, server } = aufbau();
		const neu = neuer_schritt({ text: 'Neu.' });
		editor.aendern((d) => ({ ...d, schritte: [...d.schritte, neu] }));
		await warten();
		// Anna schreibt in den neuen Schritt. Ihn wegzunehmen nähme ihr Wort mit.
		server.fremd((d) => text(d, 3, 'Neu, mit Pfeffer.'));
		void editor.holen();
		await warten();
		expect(texte(editor.dok)[3]).toBe('Neu, mit Pfeffer.');
		expect(editor.kann_zurueck).toBe(false);
		// Eigenes an anderer Stelle geht weiter zurück, Annas Wort bleibt.
		editor.aendern((d) => text(d, 0, 'Zwiebeln würfeln.'));
		editor.rueckgaengig();
		expect(texte(editor.dok)).toEqual(['Zwiebeln schneiden.', 'Anbraten.', 'Köcheln.', 'Neu, mit Pfeffer.']);
	});
	it('nimmt eine umgehängte Zutat an, ohne sie für einen Streit zu halten', () => {
		const alt = neue_zutat({ name: 'Möhren', lebensmittelId: crypto.randomUUID(), menge: 2 });
		const b = { ...dok('A'), zutaten: [alt] };
		const f = { ...b, zutaten: [{ ...alt, lebensmittelId: crypto.randomUUID(), name: 'Karotten' }] };
		const e = zusammenfuehren(b, { ...b, zutaten: [{ ...alt, menge: 3 }] }, f);
		expect(e.streit).toBe(false);
		expect(e.dokument.zutaten[0]).toMatchObject({ name: 'Karotten', menge: 3, lebensmittelId: f.zutaten[0].lebensmittelId });
	});
});

describe('Handgriffe', () => {
	it('liest nur, was jemand neu eingibt', () => {
		let d = dok('100 g Mehl einrühren. Das restliche Mehl zugeben.');
		const id = d.schritte[0].id;
		d = zutat_setzen(d, id, neue_zutat({ name: 'Mehl', menge: 500, einheit: 'g' }));
		const vorher = d.schritte[0].text;
		d = satz_uebernehmen(text(d, 0, `${vorher} 2 Eier dazu.`), id, vorher);
		expect(d.schritte[0].text).toBe('100 g Mehl einrühren. Das restliche Mehl zugeben. Eier dazu.');
		expect(d.schritte[0].zutaten.map((z) => [z.name, z.menge])).toEqual([['Mehl', 500], ['Eier', 2]]);
	});
	it('stellt einen Schritt hinter zwei, die nebeneinander laufen, hinter beide', () => {
		const d = dok('Wasser', 'Nudeln', 'Soße', 'Mischen');
		const an = gleichzeitig_setzen(d, d.schritte[2].id, true);
		const neu = schritt_einfuegen(an, neuer_schritt({ text: 'Abgießen' }), 3);
		expect(vorgaenger(neu.schritte)).toEqual([[], [0], [0], [1, 2], [3]]);
	});
	it('lässt beim Verbinden wählen, welches Foto bleibt', () => {
		const d = dok('A', 'B');
		const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
		[d.schritte[0].bildId, d.schritte[1].bildId] = [a, b];
		const id = d.schritte[1].id;
		expect(zwei_fotos(d, id)).toBe(true);
		expect(schritt_verbinden(d, id, 'hinten')!.dokument.schritte[0].bildId).toBe(b);
		expect(schritt_verbinden(d, id, 'vorn')!.dokument.schritte[0].bildId).toBe(a);
	});
	it('rechnet ein eingesetztes Rezept im Zeitplan mit seinen eigenen Zeiten', () => {
		const anderes = crypto.randomUUID();
		const d = dok('Anrichten');
		d.schritte[0].dauer_s = 300;
		d.schritte.unshift(neuer_schritt({ unterrezept: { id: anderes, faktor: 1 } }));
		// Zwei Stunden schmoren, daneben zehn Minuten schneiden.
		const ablauf = [
			{ id: 'x', dauer_s: 7200, laeuft_allein: true, platz: 'herd', nach: [] },
			{ id: 'y', dauer_s: 600, laeuft_allein: false, platz: null, nach: [] }
		];
		expect(zeitplan_mit_rezepten(d.schritte, (id) => (id === anderes ? ablauf : undefined))).toMatchObject({
			gesamt_s: 7500,
			zeilen: [
				{ von_s: 0, bis_s: 7200, geschaetzt: false },
				{ von_s: 7200, bis_s: 7500 }
			]
		});
	});
	it('lässt den gebauten Satz mit den Zutaten wachsen, bis ihn jemand ändert', () => {
		let d = { ...neues_dokument(), schritte: [verb_setzen(neuer_schritt(), verb_finden('Anbraten')!)] };
		const id = d.schritte[0].id;
		expect(texte(d)).toEqual(['Alles anbraten.']);
		for (const name of ['Zwiebel', 'Hackfleisch']) d = zutat_setzen(d, id, neue_zutat({ name }));
		expect(texte(d)).toEqual(['Zwiebel und Hackfleisch anbraten.']);
		d = zutat_setzen(text(d, 0, 'Alles scharf anbraten.'), id, neue_zutat({ name: 'Öl' }));
		expect(texte(d)).toEqual(['Alles scharf anbraten.']);
	});
	it('macht aus getippten Mengen Zeilen und stellt den Ablauf ein', () => {
		const d = dok('800 g Tomaten dazugeben, 45 Minuten köcheln.');
		const s = satz_uebernehmen(d, d.schritte[0].id, '').schritte[0];
		expect(s).toMatchObject({ text: 'Tomaten dazugeben, 45 Minuten köcheln.', dauer_s: 2700, platz: 'herd', laeuft_allein: true });
		expect(s.zutaten).toMatchObject([{ name: 'Tomaten', menge: 800, einheit: 'g' }]);
		// Die Zeit an der Zeile umgestellt, steht auch im Satz richtig.
		expect(zeit_setzen({ ...d, schritte: [s] }, s.id, 3000).schritte[0].text).toBe('Tomaten dazugeben, 50 Minuten köcheln.');
	});
	it('teilt und verbindet wieder', () => {
		let d = dok('Zwiebeln anbraten und 20 Minuten köcheln.', 'Servieren.');
		const id = d.schritte[0].id;
		d = zutat_setzen(zeit_setzen(d, id, 1200), id, neue_zutat({ name: 'Zwiebeln', menge: 2 }));
		const t = schritt_teilen(d, id, 'Zwiebeln anbraten'.length)!;
		expect(texte(t.dokument)).toEqual(['Zwiebeln anbraten', '20 Minuten köcheln.', 'Servieren.']);
		expect(t.dokument.schritte.map((s) => [s.zutaten.length, s.dauer_s, s.laeuft_allein])).toEqual([[1, null, false], [0, 1200, true], [0, null, false]]);
		const v = schritt_verbinden(t.dokument, t.id)!;
		expect(texte(v.dokument)).toEqual(['Zwiebeln anbraten. 20 Minuten köcheln.', 'Servieren.']);
		expect(v.dokument.schritte[0]).toMatchObject({ dauer_s: 1200, zutaten: [{ menge: 2 }] });
	});
	it('stellt Schritte nebeneinander, und der danach wartet auf beide', () => {
		const d = dok('Wasser', 'Nudeln', 'Soße', 'Mischen');
		const an = gleichzeitig_setzen(d, d.schritte[2].id, true);
		expect(vorgaenger(an.schritte)).toEqual([[], [0], [0], [1, 2]]);
		expect(ist_gleichzeitig(an.schritte, 2)).toBe(true);
		expect(gleichzeitig_setzen(an, d.schritte[2].id, false).schritte.map((s) => s.nach)).toEqual([null, null, null, null]);
		// Gelöscht: Wer darauf wartete, wartet auf das davor.
		expect(vorgaenger(schritt_entfernen(an, d.schritte[2].id).schritte)).toEqual([[], [0], [1, 0]]);
	});
	it('wartet nach dem Umsortieren nie auf etwas, das später kommt', () => {
		const d = dok('A', 'B', 'C');
		d.schritte[2].nach = [d.schritte[0].id];
		expect(vorgaenger(schritt_verschieben(d, 2, 0).schritte)).toEqual([[], [0], [1]]);
	});
	it('hängt einen im Zeitplan gezogenen Schritt an das, was dort fertig wird', () => {
		const d = dok('Köcheln', 'Reis kochen', 'Anrichten');
		d.schritte.forEach((s, i) => Object.assign(s, { dauer_s: [3600, 1200, 300][i], laeuft_allein: i < 2 }));
		// Reis neben das Köcheln, sodass beide zugleich fertig sind.
		const plan = zeitplan(d.schritte);
		const neu = im_plan_einhaengen(d, d.schritte[1].id, 2400, [...plan.zeilen.slice(0, 1), { ...plan.zeilen[1] }, { ...plan.zeilen[2], von_s: 3600, bis_s: 3900 }]);
		expect(vorgaenger(neu.schritte)).toEqual([[], [], [0, 1]]);
		expect(zeitplan(neu.schritte).gesamt_s).toBe(3900);
	});
});

it('eine Fassung zeigt auch, was sich an Quelle, Portionen und Titelbild unterscheidet', () => {
	const heute = { ...dok('A'), quelle: 'Oma', bildId: null };
	const damals = { ...heute, portionen: 2, quelle: null, bildId: crypto.randomUUID() };
	expect(kopf_vergleichen(heute, damals)).toEqual([
		{ name: 'Portionen', heute: '4', damals: '2' },
		{ name: 'Quelle', heute: 'Oma', damals: null },
		{ name: 'Titelbild', heute: null, damals: 'ein anderes' }
	]);
	expect(kopf_vergleichen(heute, heute)).toEqual([]);
});

describe('Platz und Hände aus dem Satz', () => {
	const ab = (t: string, grad: number | null = null) => {
		const a = ablauf_ableiten(t, { grad, hitze: null });
		return [a.platz, a.laeuft_allein];
	};
	it('nimmt das letzte Verb und die Hitze', () => {
		expect(ab('40 Minuten backen, bis der Käse braun ist.', 180)).toEqual(['ofen', true]);
		expect(ab('Zwiebeln anbraten, dann 20 Minuten köcheln lassen.')).toEqual(['herd', true]);
		expect(ab('Zwiebeln anbraten.')).toEqual(['herd', false]);
		expect(ab('Köcheln und dabei ständig rühren.')).toEqual([null, false]);
		expect(ab('Teig 1 Stunde gehen lassen.')).toEqual([null, true]);
		expect(ab('Über Nacht kalt stellen.')).toEqual(['kühlschrank', true]);
		expect(ab('Im Bräter schmoren.', 160)).toEqual(['ofen', true]);
		expect(ab('Nach dem Backen mit Zucker bestreuen.')).toEqual([null, false]);
		expect(ab('In den Ofen schieben.', 200)).toEqual(['ofen', true]);
		// Der Ofen ist belegt, auch wenn danach noch etwas kommt.
		expect(ab('45 Minuten backen, danach 10 Minuten ruhen lassen.')).toEqual(['ofen', true]);
		expect(ab('Goldbraun backen und mit Zucker bestreuen.')).toEqual(['ofen', false]);
		expect(ab('2 Stunden schmoren, dann ziehen lassen.', 150)).toEqual(['ofen', true]);
	});
	it('steht nach dem Import an den Schritten', () => {
		const { schritte } = anleitung_lesen('Zwiebeln würfeln. Bei 180 °C Umluft 40 Minuten backen. 10 Minuten ruhen lassen.', []);
		expect(schritte.map((s) => [s.platz, s.laeuft_allein])).toEqual([[null, false], ['ofen', true], [null, true]]);
	});
	it('lernt Verben, die der Haushalt schreibt', () => {
		expect(eigene_verben(['Krapfen frittieren.', 'Pommes frittieren.', 'Fisch frittieren', 'Zwiebeln schneiden.', 'Einmal wenden.'])).toEqual(['Frittieren']);
		expect(kurz_verb('Zwiebel und Knoblauch würfeln.')).toBe('Würfeln');
	});
});
