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
	satz_teilen,
	schritt_teilen,
	schritt_verbinden,
	schritt_verdoppeln,
	schritt_verschieben,
	schritt_zurueckholen,
	verb_setzen,
	verbindbar,
	zeit_setzen,
	zutat_setzen,
	zwei_fotos
} from '#lib/rezept_bearbeiten';
import { HOECHSTENS, neue_zutat, neuer_schritt, neues_dokument, vorgaenger, type Rezeptdokument } from '#lib/rezept_dokument';
import { kopf_vergleichen } from '#lib/rezept_unterschied';
import { stelle_danach } from '#lib/satz_lesen';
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
	it('nimmt mit, was still zur letzten Änderung dazukam, und sichert es auch', async () => {
		const { editor, server } = aufbau();
		editor.aendern((d) => text(d, 0, 'Speck anbraten'), 'text');
		editor.ergaenzen({ ...editor.dok, schritte: editor.dok.schritte.map((s, i) => (i === 0 ? { ...s, platz: 'herd' } : s)) });
		await warten();
		expect(server.stand.dokument.schritte[0].platz).toBe('herd');
		editor.rueckgaengig();
		expect([texte(editor.dok)[0], editor.dok.schritte[0].platz, editor.kann_zurueck]).toEqual(['Zwiebeln schneiden.', null, false]);
		editor.wiederholen();
		expect([texte(editor.dok)[0], editor.dok.schritte[0].platz]).toEqual(['Speck anbraten', 'herd']);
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

describe('Eine Fassung gilt wieder', () => {
	it('und „Rückgängig“ im Hinweis nimmt genau das zurück, auch wenn danach jemand getippt hat', async () => {
		const { editor, server } = aufbau();
		editor.ersetzen({ ...kopie(server.stand), version: server.stand.version, dokument: text(server.stand.dokument, 0, 'Von früher.') });
		editor.aendern((d) => text(d, 0, 'Von früher. Und mehr.'), 'text');
		editor.fassung_zuruecknehmen();
		expect(texte(editor.dok)[0]).toBe('Zwiebeln schneiden.');
		// Das Getippte ist nicht weg.
		editor.rueckgaengig();
		expect(texte(editor.dok)[0]).toBe('Von früher. Und mehr.');
	});
	it('und behält dabei, was inzwischen jemand anderes geändert hat', async () => {
		const { editor, server } = aufbau();
		editor.ersetzen({ ...kopie(server.stand), dokument: kopie(server.stand.dokument) });
		editor.aendern((d) => text(d, 0, 'Getippt.'));
		await warten();
		server.fremd((d) => text(d, 2, 'Von Clara.'));
		void editor.holen();
		await warten();
		editor.fassung_zuruecknehmen();
		expect(texte(editor.dok)).toEqual(['Zwiebeln schneiden.', 'Anbraten.', 'Von Clara.']);
	});
});

describe('Verdrängt', () => {
	it('zählt, wenn ein fremder Stand Eigenes vom Schirm nimmt, und sonst nicht', async () => {
		const { editor, server } = aufbau();
		editor.aendern((d) => text(d, 0, 'Meins.'));
		server.fremd((d) => text(d, 2, 'Von Clara.'));
		await warten();
		expect(editor.verdraengt).toBe(0);
		editor.aendern((d) => text(d, 0, 'Meins, noch einmal.'));
		server.fremd((d) => text(d, 0, 'Auch von Clara.'));
		await warten();
		expect([texte(editor.dok)[0], editor.verdraengt]).toEqual(['Auch von Clara.', 1]);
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
	const mehl = (menge: number, einheit = 'g') => neue_zutat({ name: 'Mehl', menge, einheit });
	const getippt = (vorher: string, jetzt: string, ...zutaten: ReturnType<typeof mehl>[]) => {
		const d = { ...neues_dokument(), schritte: [neuer_schritt({ text: jetzt, zutaten })] };
		return satz_uebernehmen(d, d.schritte[0].id, vorher).schritte[0].zutaten.map((z) => `${z.menge} ${z.einheit} ${z.name}`);
	};
	const satz_nach = (vorher: string, jetzt: string, ...zutaten: ReturnType<typeof mehl>[]) => {
		const d = { ...neues_dokument(), schritte: [neuer_schritt({ text: jetzt, zutaten })] };
		return satz_uebernehmen(d, d.schritte[0].id, vorher).schritte[0].text;
	};
	it('zählt dieselbe Zutat zusammen, statt die erste Menge zu ersetzen', () => {
		expect(getippt('', '100 g Zucker unterrühren, dann 50 g Zucker aufstreuen')).toEqual(['150 g Zucker']);
		expect(getippt('Mehl sieben', 'Mehl sieben, noch 100 g Mehl dazu', mehl(500))).toEqual(['600 g Mehl']);
		expect(getippt('Mehl sieben', 'Mehl sieben und mit 2 EL Mehl bestäuben', mehl(500))).toEqual(['500 g Mehl', '2 EL Mehl']);
		// Von der Zeile, nicht aus dem Satz.
		expect(getippt('Alles kneten', 'Alles kneten und 2 EL Mehl dazu', mehl(500))).toEqual(['500 g Mehl', '2 EL Mehl']);
	});
	it('zählt nichts doppelt, wenn erst die Zutaten dastanden und dann der Satz dazukommt', () => {
		expect(getippt('', '500 g Mehl in eine Schüssel geben', mehl(500))).toEqual(['500 g Mehl']);
		expect(getippt('Alles verkneten', '500 g Mehl verkneten', mehl(500))).toEqual(['500 g Mehl']);
		expect(getippt('Alles verkneten', 'Alles verkneten: 500 g Mehl', mehl(500))).toEqual(['500 g Mehl']);
		expect(getippt('', '0,5 kg Mehl in eine Schüssel geben', mehl(500))).toEqual(['500 g Mehl']);
		expect(getippt('', '3 Eier verquirlen', neue_zutat({ name: 'Eier', menge: 3 }))).toEqual(['3 null Eier']);
		// Anders als eingetragen: Es gilt, was zuletzt jemand schrieb.
		expect(getippt('', '400 g Mehl sieben', mehl(500))).toEqual(['400 g Mehl']);
		expect(getippt('', 'Etwas Butter und 400 g Mehl', neue_zutat({ name: 'Mehl' }))).toEqual(['400 g Mehl']);
		// Ein zweites Mal im selben Satz ist wirklich mehr.
		expect(getippt('', '500 g Mehl kneten, mit 50 g Mehl bestäuben', mehl(500))).toEqual(['550 g Mehl']);
		expect(getippt('', '500 g Mehl kneten, mit 2 EL Mehl bestäuben', mehl(500))).toEqual(['500 g Mehl', '2 EL Mehl']);
	});
	it.each([
		// Angehängt kommt dazu, auch wenn dazwischen noch etwas dazukam.
		['500 g Mehl', 'Alles kneten.', 'Alles kneten. Noch 100 g Mehl dazu.', '600 g Mehl'],
		['500 g Mehl', 'Teig kneten.', 'Teig kneten und mit 50 g Mehl bestäuben.', '550 g Mehl'],
		['500 g Mehl', 'Teig kneten.', 'Teig kneten, dann 300 g Mehl unterheben.', '800 g Mehl'],
		['500 g Mehl', 'Teig kneten.', 'Teig kneten, dazu 500 g Mehl nehmen und mit 50 g Mehl bestäuben.', '550 g Mehl'],
		['500 g Mehl', 'Teig kneten', 'Teig 5 Minuten kneten, noch 50 g Mehl dazu', '550 g Mehl'],
		['500 g Mehl', 'Mehl sieben.', '500 g Mehl sieben und mit 50 g Mehl bestäuben.', '550 g Mehl'],
		// Viel weniger als an der Zeile: Unklar, die Menge bleibt im Satz. Etwas anderes in derselben Größenordnung ist eine Berichtigung.
		['500 g Mehl', 'Alles verkneten', '50 g Mehl verkneten', '500 g Mehl', '50 g Mehl verkneten'],
		['500 g Mehl', 'Alles verkneten', '600 g Mehl verkneten', '600 g Mehl'],
		// Zusammen dieselbe Menge: Es ist schon alles da.
		['150 g Zucker', 'Schlagen', '100 g Zucker mit den Eiern schlagen, 50 g Zucker darüberstreuen', '150 g Zucker'],
		['100 g Zucker + 50 g Zucker', 'Schlagen', '100 g Zucker mit den Eiern schlagen, 50 g Zucker darüberstreuen', '100 g Zucker + 50 g Zucker'],
		['200 g Butter + 1 EL Butter', 'Form fetten', '200 g Butter schmelzen, mit 1 EL Butter die Form fetten', '200 g Butter + 1 EL Butter'],
		['1 l Milch', 'Aufkochen', '500 ml Milch aufkochen, dann 500 ml Milch dazu', '1 l Milch'],
		['1 l Milch', 'Aufkochen', '500 ml Milch aufkochen', '500 ml Milch'],
		['1 Packung Butter', 'Schmelzen', '250 g Butter schmelzen', '1 Packung Butter', '250 g Butter schmelzen'],
		// Der erste Satz an einem Schritt, die Zutaten standen schon da: Es gilt, was er nennt, auch wenn es weniger ist.
		['500 g Mehl', '', '200 g Mehl sieben', '200 g Mehl'],
		['500 g Mehl', '', '50 g Mehl anrühren, dann 400 g Mehl dazugeben', '450 g Mehl'],
		['200 g Zucker', '', '50 g Zucker mit dem Eiweiß schlagen, 100 g Zucker mit dem Eigelb', '150 g Zucker'],
		['250 g Butter', '', '100 g Butter schmelzen, 100 g Butter kalt unterheben', '200 g Butter'],
		['1 l Milch', '', '200 ml Milch mit der Stärke verrühren, 700 ml Milch aufkochen', '900 ml Milch'],
		['1 l Milch', '', '400 ml Milch aufkochen', '400 ml Milch'],
		['1 l Milch', '', '0,5 l Milch aufkochen, 200 ml Milch mit der Stärke verrühren', '0.5 l Milch + 200 ml Milch'],
		// Zwei Zeilen derselben Zutat: Jede Nennung findet ihre.
		['200 g Butter + 1 EL Butter', '', '250 g Butter schmelzen, mit 2 EL Butter die Form fetten', '250 g Butter + 2 EL Butter'],
		['200 g Butter + 1 EL Butter', '', 'Mit 2 EL Butter die Form fetten, 200 g Butter schmelzen', '200 g Butter + 2 EL Butter'],
		['200 g Butter + 1 EL Butter', '', '250 g Butter schmelzen', '250 g Butter + 1 EL Butter'],
		['100 g Zucker + 50 g Zucker', '', '120 g Zucker schlagen, 60 g Zucker darüberstreuen', '120 g Zucker + 60 g Zucker'],
		['100 g Zucker + 50 g Zucker', '', '100 g Zucker schlagen, 60 g Zucker darüberstreuen', '100 g Zucker + 60 g Zucker'],
		['200 g Butter + 1 EL Butter', 'Butter schmelzen.', 'Butter schmelzen, 1 EL Butter in die Form.', '200 g Butter + 1 EL Butter'],
		['200 g Butter + 1 EL Butter', 'Butter schmelzen, mit', 'Butter schmelzen, mit 2 EL Butter die Form fetten', '200 g Butter + 2 EL Butter'],
		['100 g Zucker + 50 g Zucker', 'Zucker schlagen,', 'Zucker schlagen, 60 g Zucker darüber', '100 g Zucker + 60 g Zucker'],
		// Ein Teil von dem, was an der Zeile steht.
		['500 g Mehl', '', '200 g Mehl mit dem Wasser verrühren, das restliche Mehl unterkneten', '500 g Mehl'],
		['1 l Milch', '', '100 ml Milch mit dem Puddingpulver verrühren, restliche Milch aufkochen', '1 l Milch'],
		['500 g Mehl', 'Mehl sieben.', '50 g Mehl abnehmen, übriges Mehl sieben.', '500 g Mehl'],
		['1 l Milch', 'Milch aufkochen.', 'Milch aufkochen, 200 ml Milch zurückbehalten.', '1 l Milch'],
		// Zwei Nennungen, eine Zeile: Mit einer Zahl an der zweiten bleibt die erste stehen.
		['500 g Mehl', 'Mehl sieben und mit Mehl bestäuben', 'Mehl sieben und mit 50 g Mehl bestäuben', '550 g Mehl'],
		['500 g Mehl', 'Mehl sieben und mit Mehl bestäuben', '500 g Mehl sieben und mit Mehl bestäuben', '500 g Mehl'],
		['500 g Mehl', 'Mehl sieben.', 'Mehl sieben, noch 500 g Mehl dazu', '1000 g Mehl'],
		// Teilen sich mehrere Mengen eine Zeile, bleiben sie im Satz: Nur dort steht, wie viel wohin gehört.
		['150 g Zucker', '', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen'],
		['200 g Zucker', '', '60 g Zucker zum Eigelb, 120 g Zucker zum Eiweiß', '180 g Zucker', '60 g Zucker zum Eigelb, 120 g Zucker zum Eiweiß'],
		['500 g Mehl', 'Mehl sieben.', 'Mehl sieben und mit 50 g Mehl bestäuben.', '550 g Mehl', 'Mehl sieben und mit 50 g Mehl bestäuben.'],
		['200 g Zucker', '', '100 g Zucker schlagen, noch 50 g Zucker dazu, mit 50 g Zucker bestreuen', '200 g Zucker'],
		['500 g Mehl', 'Eier schlagen. Mehl unterheben.', 'Eier schlagen. 50 g Mehl auf die Fläche streuen. Mehl unterheben.', '550 g Mehl'],
		['500 g Mehl', 'Hefe auflösen, Mehl sieben.', 'Hefe auflösen, 50 g Mehl unterrühren, Mehl sieben.', '550 g Mehl'],
		// Und ändert jemand sie dort, zieht die Zeile mit.
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker unterrühren', '100 g Zucker schlagen, 50 g Zucker unterrühren, mit 50 g Zucker bestreuen', '200 g Zucker'],
		['200 g Zucker', '50 g Zucker unterrühren, 50 g Zucker darüberstreuen, 100 g Zucker schlagen', '100 g Zucker schlagen, 50 g Zucker unterrühren, 50 g Zucker darüberstreuen', '200 g Zucker'],
		['210 g Zucker', '100 g Zucker schlagen, 60 g Zucker unterrühren, mit 50 g Zucker bestreuen', '100 g Zucker schlagen, 50 g Zucker unterrühren, mit 50 g Zucker bestreuen', '200 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, 60 g Zucker darüberstreuen', '160 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, 50 g Zucker darüberstreuen, noch 30 g Zucker dazu', '180 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen', '100 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', 'Zucker schlagen', '150 g Zucker'],
		['550 g Mehl', 'Mehl sieben und mit 50 g Mehl bestäuben.', 'Mehl sieben und mit 80 g Mehl bestäuben.', '580 g Mehl'],
		['500 g Mehl', '200 g Mehl verrühren, das restliche Mehl unterkneten.', '250 g Mehl verrühren, das restliche Mehl unterkneten.', '500 g Mehl'],
		['500 g Erdbeeren', 'Erdbeeren waschen. 400 g Erdbeeren pürieren.', 'Erdbeeren waschen. 300 g Erdbeeren pürieren.', '500 g Erdbeeren'],
		// Der neue Satz spricht vom Rest, oder eine Zahl ist weg und das Wort steht noch da: Die Zeile bleibt.
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, den restlichen Zucker darüberstreuen', '150 g Zucker'],
		['500 g Mehl', '500 g Mehl sieben', '200 g Mehl verrühren, das restliche Mehl unterkneten', '500 g Mehl'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, Zucker darüberstreuen', '150 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', 'Den Zucker abwiegen, 50 g Zucker darüberstreuen', '150 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, 50 g darüberstreuen', '150 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g und 50 g Zucker getrennt abwiegen', '150 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, 50–60 g Zucker darüberstreuen', '150 g Zucker'],
		['500 g Mehl', '500 g Mehl sieben', 'Mehl sieben, 100 g Mehl unterkneten', '500 g Mehl'],
		['500 g Mehl', 'Mehl abwiegen, 50 g Mehl unterrühren, das restliche Mehl unterkneten', 'Mehl abwiegen, 80 g Mehl unterrühren', '500 g Mehl'],
		// Noch einmal genannt ist nicht noch einmal so viel.
		['100 g Zucker', '100 g Zucker schlagen', '100 g Zucker schlagen, davon 20 g Zucker darüberstreuen', '100 g Zucker'],
		['200 g Zucker', '200 g Zucker schmelzen.', '200 g Zucker schmelzen. Sobald die 200 g Zucker geschmolzen sind, rühren.', '200 g Zucker'],
		['200 g Zucker', '200 g Zucker abwiegen.', '200 g Zucker abwiegen. Die 200 g Zucker dazugeben.', '200 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, 50 g Zucker darüberstreuen, dann alle 150 g Zucker mischen', '150 g Zucker'],
		['4 Stück Paprika', '4 Paprika entkernen', '4 Paprika entkernen, 2 Paprika würfeln, 2 Paprika in Streifen schneiden', '4 Stück Paprika'],
		['4 Stück Eier', '3 Eier verquirlen, 1 Ei aufheben', '4 Eier verquirlen, davon 1 Ei aufheben', '4 Stück Eier'],
		// Jede Menge hat ihre eigene Zeile: Es ändert sich genau die.
		['100 g Butter + 2 EL Butter', '100 g Butter schmelzen, 2 EL Butter zum Einfetten', '100 g Butter schmelzen, 20 g Butter zum Einfetten', '100 g Butter + 20 g Butter'],
		['1 kg Mehl + 200 g Mehl', '1 kg Mehl sieben, 200 g Mehl zum Bestäuben', '1 kg Mehl sieben, 300 g Mehl zum Bestäuben', '1 kg Mehl + 300 g Mehl'],
		['50 g Zucker + 100 g Zucker', '50 g Zucker schlagen, 100 g Zucker darüberstreuen', '50 g Zucker schlagen, 40 g Zucker darüberstreuen', '50 g Zucker + 40 g Zucker'],
		['50 g Zucker + 100 g Zucker', '50 g Zucker schlagen, 100 g Zucker darüberstreuen', '50 g Zucker schlagen', '50 g Zucker'],
		['600 g Kartoffeln + 1 Stück Kartoffeln', '600 g Kartoffeln kochen, 1 Kartoffel zerdrücken', '600 g Kartoffeln kochen, 2 Kartoffeln zerdrücken', '600 g Kartoffeln + 2 Stück Kartoffeln'],
		['100 g Zucker + 50 g Zucker', '150 g Zucker schlagen', '180 g Zucker schlagen', '180 g Zucker'],
		['200 g Mehl', '200 g Mehl sieben, mit 50 g Mehl bestäuben', '250 g Mehl sieben, mit 50 g Mehl bestäuben', '250 g Mehl'],
		['1 kg Mehl', '800 g Mehl sieben, 200 g Mehl unterkneten', '800 g Mehl sieben, 300 g Mehl unterkneten', '1.1 kg Mehl'],
		// Bekommt auch die erste Nennung eine Zahl, sagt der Satz alles.
		['500 g Mehl', 'Mehl sieben, davon 50 g Mehl abnehmen', '600 g Mehl sieben, davon 50 g Mehl abnehmen', '600 g Mehl'],
		['550 g Mehl', 'Mehl kneten, noch 50 g Mehl dazu', '600 g Mehl kneten, noch 50 g Mehl dazu', '650 g Mehl'],
		// Kommt etwas dazu, das nicht zur Zeile passt, bekommt es eine eigene.
		['500 g Mehl', '500 g Mehl kneten', '50 g Mehl aufstreuen, 500 g Mehl kneten', '550 g Mehl'],
		['150 g Butter', '100 g Butter schmelzen, 50 g Butter unterrühren', '100 g Butter schmelzen, 50 g Butter unterrühren, mit 1 EL Butter einfetten', '150 g Butter + 1 EL Butter'],
		['600 g Kartoffeln', '600 g Kartoffeln kochen.', '600 g Kartoffeln kochen, noch 1 Kartoffel dazu.', '600 g Kartoffeln + 1 Stück Kartoffeln'],
		['1 l Milch', '1 l Milch aufkochen', '1 l Milch aufkochen, 100 ml Milch mit der Stärke verrühren', '1 l Milch + 100 ml Milch'],
		['550 g Mehl', '50 g Mehl auf die Fläche streuen, Mehl kneten.', '80 g Mehl auf die Fläche streuen, Mehl kneten.', '580 g Mehl'],
		['550 g Mehl', '50 g Mehl auf die Fläche streuen, Mehl kneten.', '50 g Mehl auf die Fläche streuen, 600 g Mehl kneten.', '650 g Mehl'],
		['200 g Mehl', '200 g Mehl sieben, Mehl unterheben', '200 g Mehl sieben, 200 g Mehl unterheben', '200 g Mehl'],
		// Und was dazukam, geht mit seinem Halbsatz wieder ab.
		['550 g Mehl', 'Mehl kneten, mit 50 g Mehl bestäuben.', 'Mehl kneten.', '500 g Mehl'],
		['550 g Mehl', '50 g Mehl auf die Fläche streuen, Mehl kneten.', 'Mehl kneten.', '500 g Mehl'],
		['500 g Mehl + 3 EL Mehl', 'Mehl kneten, mit 3 EL Mehl bestäuben.', 'Mehl kneten.', '500 g Mehl'],
		['50 g Mehl', 'Mehl sieben, 50 g Mehl unterheben', 'Mehl sieben', '50 g Mehl'],
		['500 g Erdbeeren', 'Erdbeeren waschen. 400 g Erdbeeren pürieren.', 'Erdbeeren waschen.', '500 g Erdbeeren'],
		['1 l Milch', 'Milch aufkochen, 200 ml Milch zurückbehalten.', 'Milch aufkochen.', '1 l Milch'],
		// Heißt sie jetzt anders, zieht die Zeile mit, statt dass beide dastehen.
		['550 g Mehl', 'Mehl kneten, mit 50 g Mehl bestäuben.', 'Mehl kneten, mit 50 g Puderzucker bestäuben.', '500 g Mehl + 50 g Puderzucker'],
		['100 g Rohrzucker + 50 g Zucker', 'Rohrzucker schlagen, 50 g Zucker darüberstreuen', 'Rohrzucker schlagen, 50 g Rohrzucker darüberstreuen', '150 g Rohrzucker'],
		['100 g Zucker', '100 g Zucker schlagen, Honig dazu', '100 g Honig schlagen, Honig dazu', '100 g Honig'],
		['60 g Rohrzucker + 120 g Zucker', '60 g Rohrzucker zum Eigelb, 120 g Zucker zum Eiweiß', '60 g Rohrzucker zum Eigelb, 120 g Rohrzucker zum Eiweiß', '180 g Rohrzucker'],
		['500 g Mehl + 100 g Butter', '500 g Mehl mit 100 g Butter verkneten. Butter kalt stellen.', '500 g Mehl mit 100 g Margarine verkneten. Butter kalt stellen.', '500 g Mehl + 100 g Margarine'],
		['200 g Butter', 'Butter schmelzen', '200 g Margarine schmelzen', '200 g Margarine', 'Margarine schmelzen'],
		['200 g Butter + 500 g Mehl', 'Butter schmelzen, die Butter kühlen, Mehl sieben', '50 g Margarine schmelzen, die Margarine kühlen, Mehl sieben', '50 g Margarine + 500 g Mehl'],
		['250 g Mehl + 250 g Dinkelmehl', 'Dinkelmehl sieben, 250 g Mehl unterkneten', '250 g Mehl sieben, 250 g Mehl unterkneten', '500 g Mehl + 250 g Dinkelmehl'],
		['200 g Butter + 30 g Öl', 'Butter schmelzen, Öl erhitzen', '200 g Öl schmelzen, Öl erhitzen', '200 g Butter + 30 g Öl'],
		['200 g Schokolade + 50 g Nougat', 'Schokolade hacken, davon Nougat beiseitelegen', 'Schokolade hacken, davon 50 g Schokolade beiseitelegen', '200 g Schokolade + 50 g Nougat'],
		['480 g Mehl + 260 g Zucker', 'Zucker zugeben, Mehl sieben', '260 g Mehl zugeben, Mehl sieben', '740 g Mehl + 260 g Zucker'],
		['200 g Butter', 'Butter schmelzen, Butter kühlen', '200 g Margarine schmelzen, Butter kühlen', '200 g Butter + 200 g Margarine'],
		['200 g Butter', 'Butter schmelzen', 'Butter und 200 g Margarine schmelzen', '200 g Butter + 200 g Margarine'],
		['200 g Butter', 'Butter schmelzen', '3 Eier trennen', '200 g Butter + 3 null Eier'],
		// Gibt es die andere schon, kommt die Menge dort dazu, auch wenn der Satz nicht sagt, dass sie dazukommt.
		['420 g Butter + 30 g Mehl', 'Mehl zugeben, 400 g Butter sieben, 20 g Butter abwiegen', 'Mehl zugeben, 400 g Mehl sieben, 20 g Butter abwiegen', '20 g Butter + 430 g Mehl'],
		['400 g Butter + 30 g Mehl', 'Mehl zugeben, 300 g Butter sieben, 100 g Butter schmelzen', 'Mehl zugeben, 300 g Mehl sieben, 100 g Mehl schmelzen', '430 g Mehl'],
		['200 g Butter + 30 g Mehl', 'Mehl zugeben, 200 g Butter schmelzen, davon 50 g Butter abnehmen', 'Mehl zugeben, 200 g Butter schmelzen, davon 50 g Mehl abnehmen', '200 g Butter + 30 g Mehl'],
		['200 g Butter + 30 g Mehl', 'Mehl zugeben, 200 g Butter schmelzen, 50 g Butter sieben', 'Mehl zugeben, 200 g Butter schmelzen, 50 g Mehl sieben', '200 g Butter + 30 g Mehl'],
		['60 g Zucker + 280 g Mehl', 'Noch 280 g Mehl dazu, 60 g Zucker sieben', 'Noch 280 g Zucker dazu, 60 g Zucker sieben', '340 g Zucker'],
		['640 g Mehl + 60 g Zucker', 'Noch 280 g Mehl dazu, Zucker sieben, 360 g Mehl abwiegen', 'Noch 280 g Mehl dazu, Zucker sieben, 360 g Zucker abwiegen', '280 g Mehl + 420 g Zucker'],
		// Und wieder zurück. Was umzieht, geht dort ab, woher es kommt, auch neben einem Rest.
		['250 g Mehl + 100 g Zucker', 'Mehl sieben, 100 g Zucker schlagen, 50 g Mehl karamellisieren', 'Mehl sieben, 100 g Zucker schlagen, 50 g Zucker karamellisieren', '200 g Mehl + 150 g Zucker'],
		['500 g Mehl', '200 g Mehl verrühren, das restliche Mehl unterkneten', '200 g Dinkelmehl verrühren, das restliche Mehl unterkneten', '300 g Mehl + 200 g Dinkelmehl'],
		['500 g Mehl', '200 g Mehl verrühren, 100 g Mehl sieben, das restliche Mehl unterkneten', '200 g Mehl verrühren, 100 g Dinkelmehl sieben, das restliche Mehl unterkneten', '400 g Mehl + 100 g Dinkelmehl'],
		['500 g Erdbeeren', 'Erdbeeren waschen. 400 g Erdbeeren pürieren.', 'Erdbeeren waschen. 400 g Himbeeren pürieren.', '100 g Erdbeeren + 400 g Himbeeren'],
		['100 g Mehl', 'Mehl sieben, 200 g Mehl unterkneten', 'Mehl sieben, 200 g Zucker unterkneten', '100 g Mehl + 200 g Zucker'],
		// Spricht der Satz dort vom Rest, von der Hälfte oder von denselben, ist es in der Zeile schon enthalten.
		['500 g Mehl + 150 g Zucker', '100 g Zucker schlagen, 50 g Zucker mit der Hefe verrühren, das restliche Mehl unterkneten', '100 g Zucker schlagen, 50 g Mehl mit der Hefe verrühren, das restliche Mehl unterkneten', '500 g Mehl + 100 g Zucker'],
		['500 g Mehl + 300 g Butter', 'Die Hälfte vom Mehl sieben, 50 g Butter schmelzen, 250 g Butter unterheben', 'Die Hälfte vom Mehl sieben, 50 g Butter schmelzen, 250 g Mehl unterheben', '500 g Mehl + 50 g Butter'],
		['200 g Zucker + 200 g Butter', 'Zucker schmelzen. Sobald die Butter geschmolzen ist, rühren.', 'Zucker schmelzen. Sobald die 200 g Zucker geschmolzen sind, rühren.', '200 g Zucker + 200 g Butter'],
		['500 g Mehl + 200 g Butter', 'Butter schmelzen, Mehl unterheben', '50 g Mehl schmelzen, Mehl unterheben', '500 g Mehl + 200 g Butter'],
		['500 g Mehl + 50 g Butter', 'Mehl sieben. Butter zum Bestäuben aufheben.', 'Mehl sieben. 50 g Mehl zum Bestäuben aufheben.', '500 g Mehl + 50 g Butter'],
		['500 g Mehl + 250 g Butter', 'Die Hälfte vom Mehl sieben, Butter unterheben', 'Die Hälfte vom Mehl sieben, 250 g Mehl unterheben', '500 g Mehl + 250 g Butter'],
		['500 g Mehl + 200 g Butter', '200 g Mehl schmelzen, Mehl unterheben', '200 g Butter schmelzen, Mehl unterheben', '500 g Mehl + 200 g Butter'],
		['200 g Butter', 'Butter in der Pfanne erhitzen', '2 EL Öl in der Pfanne erhitzen', '200 g Butter + 2 EL Öl'],
		// Gleich viel hier und dort: Keine der beiden verschwindet.
		['200 g Butter + 200 g Mehl', 'Butter unterheben, Mehl sieben', '200 g Mehl unterheben, Mehl sieben', '200 g Butter + 200 g Mehl'],
		['3 Stück Eier + 3 Stück Eigelb', 'Eier verquirlen, Eigelb unterrühren', 'Eier verquirlen, 3 Eier unterrühren', '3 Stück Eier + 3 Stück Eigelb'],
		// Zwei Zahlen in einem Zug, und zwei Zeilen am Ziel.
		['200 g Mehl + 150 g Zucker', 'Mehl sieben, 100 g Zucker schlagen, 50 g Zucker karamellisieren', 'Mehl sieben, 150 g Zucker schlagen, 50 g Mehl karamellisieren', '250 g Mehl + 150 g Zucker'],
		['580 g Mehl + 100 g Zucker', 'Mehl kneten, 50 g Mehl unterheben, 30 g Mehl darüberstreuen, Zucker zugeben', 'Mehl kneten, 60 g Mehl unterheben, 30 g Zucker darüberstreuen, Zucker zugeben', '560 g Mehl + 130 g Zucker'],
		['250 g Mehl + 30 g Mehl + 100 g Zucker', 'Mehl sieben, 100 g Zucker schlagen, 50 g Mehl karamellisieren', 'Mehl sieben, 100 g Zucker schlagen, 50 g Zucker karamellisieren', '200 g Mehl + 30 g Mehl + 150 g Zucker'],
		// Steht sie schon am Schritt, nur nannte der Satz sie nicht, ist es dieselbe Menge, und keine Zeile verschwindet.
		['500 g Mehl + 200 g Butter + 3 Stück Eier', 'Butter schaumig schlagen.', '3 Eier schaumig schlagen.', '500 g Mehl + 200 g Butter + 3 Stück Eier'],
		['200 g Butter + 200 g Zucker', '200 g Butter schaumig rühren.', '200 g Zucker schaumig rühren.', '200 g Butter + 200 g Zucker', 'Zucker schaumig rühren.'],
		['200 g Butter + 100 g Schokolade', 'Butter schmelzen', '100 g Schokolade schmelzen', '200 g Butter + 100 g Schokolade'],
		['100 g Butter + 100 g Schokolade', 'Butter schmelzen', '100 g Schokolade schmelzen', '100 g Butter + 100 g Schokolade'],
		['200 g Butter + 300 g Schokolade', 'Butter schmelzen', '100 g Schokolade schmelzen', '200 g Butter + 300 g Schokolade'],
		['150 g Zucker + 50 g Mehl', '100 g Zucker schlagen, 50 g Zucker karamellisieren', '100 g Zucker schlagen, 50 g Mehl karamellisieren', '100 g Zucker + 50 g Mehl'],
		// Der Satz nannte nur einen Teil davon: Die Zeile bleibt, das Neue kommt dazu.
		['500 g Mehl', '250 g Mehl unterrühren', '4 Eier unterrühren', '500 g Mehl + 4 null Eier'],
		['500 g Mehl', '250 g Mehl unterrühren', '250 g Zucker unterrühren', '500 g Mehl + 250 g Zucker'],
		['500 g Mehl', 'Mehl sieben, 200 g Mehl kneten', 'Eier trennen, 4 Eier kneten', '500 g Mehl + 4 null Eier'],
		['500 g Mehl', '500 g Mehl sieben', '4 Eier sieben', '4 Stück Eier'],
		// „Die Milch“ sind dieselben 100 ml, nicht der ganze Liter. Und „die 100 g Mehl“ kommen nirgends dazu, also geht auch nichts ab.
		['1 l Milch', '100 ml Milch erhitzen, bis die Milch kocht', '100 ml Sahne erhitzen, bis die Sahne kocht', '1 l Milch + 100 ml Sahne'],
		['1 l Milch', '100 ml Milch erhitzen, bis die Milch kocht', '100 ml Sahne erhitzen, bis die Milch kocht', '1 l Milch + 100 ml Sahne'],
		['50 g Stärke', 'Alles kneten, 50 g Stärke sieben', 'Stärke kneten, 50 g Mehl sieben', '50 g Stärke + 50 g Mehl'],
		['100 g Mehl + 400 g Zucker', '100 g Mehl rösten, die 100 g Zucker schmelzen, noch 50 g Zucker dazu', '100 g Mehl rösten, die 100 g Mehl schmelzen, noch 50 g Zucker dazu', '100 g Mehl + 400 g Zucker'],
		['100 g Mehl + 200 g Zucker', 'Mit 100 g Zucker bestreuen, 100 g Zucker mit Mehl verrühren', 'Mit 100 g Mehl bestreuen, 100 g Zucker mit Mehl verrühren', '200 g Mehl + 100 g Zucker'],
		['340 g Stärke + 490 g Zucker', '230 g Zucker schlagen, 110 g Stärke verrühren', '230 g Stärke schlagen, 110 g Stärke verrühren', '340 g Stärke + 490 g Zucker'],
		['200 g Mehl + 100 g Zucker', 'Mehl sieben, 100 g Zucker schlagen, die 100 g Zucker schmelzen', 'Mehl sieben, 100 g Zucker schlagen, die 100 g Mehl schmelzen', '200 g Mehl + 100 g Zucker'],
		['200 g Zucker + 200 g Butter', 'Zucker schmelzen. Sobald die 200 g Butter geschmolzen sind, rühren.', 'Zucker schmelzen. Sobald die 200 g Zucker geschmolzen sind, rühren.', '200 g Zucker + 200 g Butter'],
		// Umgestellt und dabei etwas Neues: Jede behält ihre Zeile, das Neue bekommt eine.
		['500 g Mehl + 100 g Butter', 'Butter und Mehl verkneten', '80 g Honig und Butter verkneten', '500 g Mehl + 100 g Butter + 80 g Honig'],
		['400 g Mehl + 50 g Stärke', '50 g Stärke sieben, Mehl kneten', '50 g Grieß sieben, Stärke kneten', '400 g Mehl + 50 g Stärke + 50 g Grieß'],
		['200 g Butter', 'Butter schlagen, 50 g Butter unterrühren', 'Eier schlagen, 4 Eier unterrühren', '200 g Butter + 4 null Eier'],
		// 2 EL sagen nichts über 200 g am Schritt.
		['200 g Butter + 5 EL Öl', '3 EL Öl erhitzen, 2 EL Öl erwärmen', '3 EL Öl erhitzen, 2 EL Butter erwärmen', '200 g Butter + 3 EL Öl'],
		// An der Zeile steht schon weniger als im Satz: Dann geht sie nicht auch noch weg.
		['100 g Mehl + 200 g Zucker', '100 g Mehl rösten, 50 g Mehl sieben, Zucker schlagen', '100 g Zucker rösten, 50 g Mehl sieben, Zucker schlagen', '100 g Mehl + 200 g Zucker'],
		// Aber weniger, als der Satz nennt, steht nie an der Zeile.
		['30 g Mehl + 50 g Butter', 'Mehl verrühren, 50 g Butter schmelzen', 'Butter verrühren, 50 g Mehl schmelzen', '50 g Mehl + 50 g Butter'],
		['370 g Butter + 180 g Grieß', '290 g Butter schmelzen, 180 g Grieß kneten, Butter sieben', '290 g Butter schmelzen, 180 g Butter kneten, Grieß sieben', '470 g Butter + 180 g Grieß'],
		// Wie viel es ist, ist unklar, wie es heißt, nicht.
		['500 g Mehl', 'Mehl sieben, 200 g Mehl kneten', 'Dinkelmehl sieben, 250 g Dinkelmehl kneten', '500 g Dinkelmehl'],
		['1000 ml Brühe', '200 ml Brühe angießen, rühren, bis die Brühe kocht', '300 ml Brühe angießen, rühren, bis die Brühe kocht', '1000 ml Brühe'],
		// „Die Brühe“ dahinter ist dieselbe. Fehlte das Wort nur kurz, zählt die Menge danach nicht noch einmal.
		['400 ml Brühe', 'Mit 100 ml ablöschen. Sobald die Brühe verkocht ist, weitere 300 ml Brühe angießen.', 'Mit 100 ml Brühe ablöschen. Sobald die Brühe verkocht ist, weitere 300 ml Brühe angießen.', '400 ml Brühe'],
		['500 g Mehl', 'Mehl in eine Schüssel geben. 250 g Mehl mit der Hefe verrühren, 250 g unterkneten.', 'Mehl in eine Schüssel geben. 250 g Mehl mit der Hefe verrühren, 250 g Mehl unterkneten.', '500 g Mehl'],
		// Zwischen zwei, und eine davon wieder weg.
		['390 g Mehl', '380 g Mehl zugeben, Mehl schlagen', '380 g Mehl zugeben, 200 g Mehl unterheben, Mehl schlagen', '590 g Mehl'],
		['590 g Mehl', '380 g Mehl zugeben, 200 g Mehl unterheben, Mehl schlagen', '380 g Mehl zugeben, Mehl schlagen', '390 g Mehl'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Rohrzucker schlagen, 60 g Rohrzucker darüberstreuen', '160 g Rohrzucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, 50 g braunen Zucker darüberstreuen', '100 g Zucker + 50 g Braunen Zucker'],
		['150 g Zucker + 20 g Rohrzucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Rohrzucker schlagen, 50 g Rohrzucker darüberstreuen', '170 g Rohrzucker'],
		['250 g Mehl + 250 g Dinkelmehl', '250 g Dinkelmehl sieben, 250 g Mehl unterkneten', '250 g Mehl sieben, 250 g Mehl unterkneten', '500 g Mehl'],
		['100 g Zucker + 50 g Butter', '100 g Zucker und 50 g Butter mischen', '100 g Honig und 60 g Öl mischen', '100 g Honig + 60 g Öl'],
		['200 g Butter', '200 g kalte Butter würfeln', '200 g Margarine würfeln', '200 g Margarine'],
		['100 g Zucker', '100 g Zucker schlagen. Den Zucker kühlen.', '100 g Honig schlagen. Den Honig kühlen.', '100 g Honig'],
		['2 Stück Rote_Zwiebeln', '2 rote Zwiebeln würfeln', '1 rote Zwiebel würfeln', '1 Stück Rote Zwiebeln'],
		['200 g Zucker', '200 g Zucker schlagen', 'Eier trennen, 100 g Mehl sieben', '200 g Zucker + 100 g Mehl'],
		// Erklärt der Satz die Zeile nicht, zählt nur Eindeutiges.
		['550 g Mehl', 'Mehl kneten, noch 50 g Mehl dazu', 'Mehl kneten. Zum Schluss 80 g Mehl nehmen', '580 g Mehl'],
		['520 g Mehl', 'Mehl sieben, noch 20 g Mehl dazu', 'Mehl sieben, noch 20 g Mehl dazu, davon 5 g Mehl darüberstreuen', '520 g Mehl'],
		['500 g Mehl', '450 g Mehl verkneten', '450 g Mehl verkneten, 80 g Mehl in die Soße', '500 g Mehl'],
		// Umgeschrieben, aber eine Zahl vorher und eine nachher: Es ist dieselbe.
		['100 g Zucker', '100 g Zucker schlagen.', 'Eier trennen. Dann mit 120 g Zucker cremig rühren.', '120 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '50 g Zucker darüberstreuen, 100 g Zucker schlagen', '150 g Zucker'],
		// Gezähltes sagt nichts über Gewogenes: „6 Kartoffeln“ sind keine 6 kg.
		['1 kg Kartoffeln', 'Kartoffeln schälen.', '6 Kartoffeln schälen.', '1 kg Kartoffeln'],
		['800 g Tomaten', '', '4 Tomaten würfeln', '800 g Tomaten'],
		['1 kg Kartoffeln', '', '6 Stück Kartoffeln schälen', '1 kg Kartoffeln'],
		['1 Bund Radieschen', 'Radieschen waschen.', '5 Radieschen in Scheiben schneiden.', '1 Bund Radieschen'],
		['2 Dose Tomaten', '', '3 Tomaten würfeln', '2 Dose Tomaten'],
		['600 g Kartoffeln', 'Kartoffeln kochen.', 'Kartoffeln kochen, noch 1 Kartoffel dazu.', '600 g Kartoffeln + 1 Stück Kartoffel'],
		['500 g Mehl', 'Mehl abwiegen, 50 g Mehl unterrühren, das restliche Mehl unterkneten', 'Mehl abwiegen, 80 g Mehl unterrühren, das restliche Mehl unterkneten', '500 g Mehl'],
		['2 Stück Eier', '1 Ei trennen, noch 1 Ei dazu', '1 Ei trennen, noch 2 Eier dazu', '3 Stück Eier', '1 Ei trennen, noch 2 Eier dazu'],
		['4 Stück Eier', 'Eier aufschlagen, davon 1 Ei aufheben', '5 Eier aufschlagen, davon 1 Ei aufheben', '5 Stück Eier'],
		['4 Stück Eier', '3 Eier verquirlen, 1 Ei aufheben', '3 Eier verquirlen, 2 Eier aufheben', '5 Stück Eier'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, davon 20 g Zucker abnehmen, 50 g Zucker darüberstreuen', '150 g Zucker'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, 3 EL Zucker darüberstreuen', '100 g Zucker + 3 EL Zucker'],
		// Was nach einer Menge ohne Zahl kommt, meint dieselben.
		['500 g Nudeln', '', '500 g Nudeln in Salzwasser kochen. Die Nudeln abgießen.', '500 g Nudeln'],
		['500 g Nudeln', '', '400 g Nudeln kochen. Nudeln abgießen.', '400 g Nudeln'],
		['500 g Nudeln', '', '200 g Nudeln kochen. Die Nudeln abgießen.', '200 g Nudeln'],
		['800 g Tomaten', '', '2 Dosen Tomaten dazugeben, Tomaten zerdrücken', '2 Dose Tomaten'],
		['200 g Butter', '', '2 EL Butter in der Pfanne erhitzen', '200 g Butter', '2 EL Butter in der Pfanne erhitzen'],
		['500 ml Milch', '', '5 EL Milch mit dem Puddingpulver verrühren, Milch aufkochen', '500 ml Milch', '5 EL Milch mit dem Puddingpulver verrühren, Milch aufkochen'],
		['500 g Nudeln', 'Nudeln kochen.', '400 g Nudeln kochen. Nudeln abgießen.', '400 g Nudeln'],
		['500 g Nudeln', 'Nudeln kochen. Nudeln abgießen.', '400 g Nudeln kochen und abgießen.', '400 g Nudeln'],
		['3 Stück Eier', '', '3 Eier trennen, die Eier kalt stellen', '3 Stück Eier'],
		['3 Stück Eier', 'Eier schlagen.', '4 Eier mit Zucker schlagen, Eier unterheben.', '4 Stück Eier'],
		['1 Würfel Hefe', '', '1 Würfel Hefe in der Milch auflösen, bis die Hefe schäumt', '1 Würfel Hefe'],
		['1 kg Hähnchen', 'Alles anbraten.', '1 kg Hähnchen anbraten, bis das Hähnchen braun ist.', '1 kg Hähnchen'],
		['250 g Butter', '', '200 g Butter schaumig rühren, Form mit Butter fetten', '200 g Butter'],
		['250 g Butter', '', 'Form mit Butter fetten, 200 g Butter schaumig rühren', '200 g Butter'],
		['250 g Butter', 'Butter schmelzen.', 'Form mit Butter fetten, 200 g Butter schmelzen.', '200 g Butter'],
		// Neu davor statt dahinter: Das alte Mehl ist das zweite.
		['500 g Mehl', 'Mehl kneten.', '50 g Mehl auf die Fläche streuen, Mehl kneten.', '550 g Mehl'],
		['500 g Mehl', 'Mehl sieben, Mehl kneten.', 'Mehl sieben, 300 g Mehl unterheben, Mehl kneten.', '800 g Mehl'],
		// Einzahl und Mehrzahl.
		['2 Stück Zwiebeln', '', '1 Zwiebel würfeln', '1 Stück Zwiebeln'],
		['4 Stück Eier', '', '3 Eier verquirlen, 1 Ei zum Bestreichen zurückbehalten', '4 Stück Eier'],
		// Mehr Teilmengen.
		['500 g Mehl', '', '450 g Mehl sieben, den Rest zum Ausrollen nehmen', '500 g Mehl'],
		['200 g Zucker', '', '150 g Zucker karamellisieren, den Rest Zucker unterrühren', '200 g Zucker'],
		['500 g Mehl', '', 'Die Hälfte vom Mehl sieben, 250 g Mehl unterheben', '500 g Mehl'],
		['500 g Mehl', '', 'Mehl in eine Schüssel sieben, 100 g Mehl für später beiseitestellen', '500 g Mehl'],
		['500 g Mehl', 'Das restliche Mehl unterkneten.', 'Das restliche Mehl unterkneten. Mit 50 g Mehl bestäuben.', '550 g Mehl'],
		['3 Stück Eier', 'Verquirlen', '2 Eier verquirlen, 1 Ei zum Bestreichen', '3 Stück Eier']
	] as [string, string, string, string, string?][])('%s am Schritt, „%s“ wird „%s“: %s', (zeilen, vorher, jetzt, soll, satz) => {
		const da = zeilen.split(' + ').map((z) => z.split(' ')).map(([menge, einheit, name]) => neue_zutat({ name: name.replace('_', ' '), menge: Number(menge), einheit }));
		expect(getippt(vorher, jetzt, ...da).join(' + ')).toBe(soll);
		if (satz) expect(satz_nach(vorher, jetzt, ...da)).toBe(satz);
	});
	it.each<[string, string, string, string]>([
		// Zeilen, Satz, die Änderung, danach. Und wieder zurückgeändert steht an jeder Zeile, was vorher dastand.
		['500 g Mehl + 100 g Zucker', '200 g Mehl mit 100 g Zucker verrühren', '200 g Zucker mit 100 g Mehl verrühren', '400 g Mehl + 200 g Zucker'],
		['500 g Mehl + 100 g Zucker', '100 g Zucker schlagen, 50 g Mehl rösten', '100 g Zucker schlagen, 50 g Zucker rösten', '450 g Mehl + 150 g Zucker'],
		['500 g Mehl + 200 g Zucker', '80 g Zucker schlagen, 50 g Mehl rösten', '80 g Zucker schlagen, 50 g Zucker rösten', '450 g Mehl + 250 g Zucker'],
		['500 g Mehl + 150 g Zucker', '100 g Zucker schlagen, 50 g Zucker rösten', '100 g Zucker schlagen, 50 g Mehl rösten', '550 g Mehl + 100 g Zucker'],
		['200 g Mehl + 150 g Zucker', 'Mehl sieben, 100 g Zucker schlagen, 50 g Zucker karamellisieren', 'Mehl sieben, 100 g Zucker schlagen, 50 g Mehl karamellisieren', '250 g Mehl + 100 g Zucker'],
		['500 g Mehl + 100 g Butter', '100 g Butter schmelzen.', '50 g Mehl schmelzen.', '500 g Mehl + 100 g Butter'],
		['8 Stück Eier', '4 Eier erwärmen', '4 Eigelb erwärmen', '8 Stück Eier + 4 null Eigelb'],
		['500 g Mehl', '250 g Mehl unterrühren', '100 g Stärke unterrühren', '500 g Mehl + 100 g Stärke'],
		['200 g Butter', '2 EL Butter in der Pfanne erhitzen', '2 EL Öl in der Pfanne erhitzen', '200 g Butter + 2 EL Öl'],
		['1 kg Kartoffeln + 2 Stück Zwiebeln', '2 Zwiebeln würfeln', '2 Kartoffeln würfeln', '1 kg Kartoffeln + 2 Stück Zwiebeln'],
		// Vertauscht, und nur eine nennt ihre Menge: Beide stehen noch da, also bleiben beide.
		['400 g Mehl + 50 g Stärke', 'Mehl kneten, 50 g Stärke sieben', 'Stärke kneten, 50 g Mehl sieben', '400 g Mehl + 50 g Stärke']
	])('%s, „%s“ wird „%s“: %s, und zurück', (zeilen, vorher, jetzt, soll) => {
		const da = zeilen.split(' + ').map((z) => z.split(' ')).map(([menge, einheit, name]) => neue_zutat({ name, menge: Number(menge), einheit }));
		const d = { ...neues_dokument(), schritte: [neuer_schritt({ text: vorher, zutaten: da })] };
		const tippen = (x: Rezeptdokument, text: string) => satz_uebernehmen(schritt_aendern(x, d.schritte[0].id, { text }), d.schritte[0].id, x.schritte[0].text);
		const zeigen = (x: Rezeptdokument) => x.schritte[0].zutaten.map((z) => `${z.menge} ${z.einheit} ${z.name}`);
		const hin = tippen(d, jetzt);
		expect(zeigen(hin).join(' + ')).toBe(soll);
		expect(zeigen(tippen(hin, vorher))).toEqual(expect.arrayContaining(zeigen(d)));
	});
	it('dabei bleibt jede Zeile dieselbe, mit Ersatz und „rechnet nicht mit“', () => {
		const [a, b] = [neue_zutat({ name: 'Zucker', menge: 50, einheit: 'g' }), neue_zutat({ name: 'Zucker', menge: 100, einheit: 'g', skaliert: false, ersatz: 'Honig' })];
		const danach = (vorher: string, jetzt: string, ...zutaten: ReturnType<typeof mehl>[]) => {
			const d = { ...neues_dokument(), schritte: [neuer_schritt({ text: jetzt, zutaten })] };
			return satz_uebernehmen(d, d.schritte[0].id, vorher).schritte[0].zutaten;
		};
		expect(danach('50 g Zucker schlagen, 100 g Zucker darüberstreuen', '100 g Zucker darüberstreuen', a, b)).toEqual([b]);
		expect(danach('100 g Zucker schlagen', '120 g Rohrzucker schlagen', b)).toEqual([{ ...b, name: 'Rohrzucker', menge: 120 }]);
	});
	it('zwei Zeilen, eine ohne Menge: Die bekommt nur eine, wenn sonst keine passt', () => {
		const zeile = (menge: number | null) => neue_zutat({ name: 'Butter', menge, einheit: menge === null ? null : 'g' });
		expect(getippt('', 'Form mit Butter fetten, 200 g Butter schaumig rühren', zeile(250), zeile(null))).toEqual(['200 g Butter', 'null null Butter']);
		expect(getippt('', '200 g Butter schaumig rühren, Form mit Butter fetten', zeile(null), zeile(250))).toEqual(['null null Butter', '200 g Butter']);
	});
	it('ist nur ein Teil gemeint, bleibt die Menge im Satz', () => {
		const satz = '200 g Mehl mit dem Wasser verrühren, das restliche Mehl unterkneten';
		const d = { ...neues_dokument(), schritte: [neuer_schritt({ text: satz, zutaten: [mehl(500)] })] };
		expect(satz_uebernehmen(d, d.schritte[0].id, '').schritte[0].text).toBe(satz);
	});
	it('der erste Satz an einem Schritt ergibt immer die Summe, die er nennt, egal was dastand', () => {
		// Klein und fest, damit ein Fehler sich nachstellen lässt.
		let same = 7;
		const wurf = (n: number) => ((same = (same * 1103515245 + 12345) % 2147483648), same % n);
		for (let i = 0; i < 400; i++) {
			const mengen = (n: number) => Array.from({ length: n }, () => 10 * (1 + wurf(30)));
			const [zeilen, saetze] = [mengen(wurf(4)), mengen(1 + wurf(4))];
			const text = saetze.map((m) => `${m} g Mehl nehmen`).join(', ');
			const summe = getippt('', text, ...zeilen.map((m) => mehl(m))).reduce((s, z) => s + parseInt(z), 0);
			const genannt = saetze.reduce((s, m) => s + m, 0);
			// Nennt er weniger Mengen, als Zeilen dastehen, bleibt der Rest stehen.
			if (saetze.length >= zeilen.length) expect([text, zeilen, summe]).toEqual([text, zeilen, genannt]);
			else expect(summe).toBeGreaterThanOrEqual(Math.min(genannt, zeilen.reduce((s, m) => s + m, 0)));
		}
	});
	it('ersetzt sie, wenn jemand die Menge an derselben Stelle neu tippt', () => {
		expect(getippt('Mehl sieben', '600 g Mehl sieben', mehl(500))).toEqual(['600 g Mehl']);
		expect(getippt('Mehl sieben', '3 Tassen Mehl sieben', mehl(500))).toEqual(['3 Tasse Mehl']);
		expect(getippt('Mehl sieben und mit Mehl bestäuben', 'Mehl sieben und mit 3 EL Mehl bestäuben', mehl(500), mehl(2, 'EL'))).toEqual(['500 g Mehl', '3 EL Mehl']);
	});
	const abschnitte = (d: Rezeptdokument) => d.schritte.map((s) => [s.abschnitt, s.text]);
	const mit_soße = () => {
		const d = dok('Kneten', 'Würfeln', 'Zugeben');
		return { ...d, schritte: d.schritte.map((s, i) => ({ ...s, abschnitt: [`Teig`, `Soße`, null][i] })) };
	};
	it('lässt die Überschrift beim Abschnitt, wenn sein erster Schritt geht', () => {
		const d = mit_soße();
		const id = d.schritte[1].id;
		expect(abschnitte(schritt_entfernen(d, id))).toEqual([['Teig', 'Kneten'], ['Soße', 'Zugeben']]);
		expect(abschnitte(schritt_verbinden(d, id)!.dokument)).toEqual([['Teig', 'Kneten. Würfeln'], ['Soße', 'Zugeben']]);
		expect(abschnitte(schritt_verschieben(d, 1, 2))).toEqual([['Teig', 'Kneten'], ['Soße', 'Zugeben'], [null, 'Würfeln']]);
		// Ein Abschnitt aus nur einem Schritt wandert mit ihm.
		expect(abschnitte(schritt_verschieben(d, 0, 2))).toEqual([['Soße', 'Würfeln'], [null, 'Zugeben'], ['Teig', 'Kneten']]);
	});
	it('holt einen gelöschten Schritt genau einmal zurück, mit seiner Überschrift', () => {
		const d = mit_soße();
		const weg = d.schritte[1];
		const zurueck = schritt_zurueckholen(schritt_entfernen(d, weg.id), weg, 1);
		expect(abschnitte(zurueck)).toEqual(abschnitte(d));
		// Oben schon zurückgenommen, dann noch der Knopf im Hinweis.
		expect(schritt_zurueckholen(zurueck, weg, 1)).toBe(zurueck);
	});
	it('verbindet nicht, was danach zu lang wäre', () => {
		const d = dok('a'.repeat(1200), 'b'.repeat(799), 'c');
		expect(verbindbar(d, d.schritte[1].id)).toBe(false);
		expect(schritt_verbinden(d, d.schritte[1].id)).toBeNull();
		expect(verbindbar(d, d.schritte[2].id)).toBe(true);
	});
	it('ändert beim Umbenennen nur das ganze Wort', () => {
		const ei = neue_zutat({ name: 'Ei' });
		const nach = (t: string) => {
			const d = { ...neues_dokument(), schritte: [neuer_schritt({ text: t, zutaten: [ei] })] };
			return zutat_setzen(d, d.schritte[0].id, { ...ei, name: 'Eier' }).schritte[0].text;
		};
		expect(nach('Das Eiweiß steif schlagen')).toBe('Das Eiweiß steif schlagen');
		expect(nach('Eiweiß schlagen, das Ei trennen')).toBe('Eiweiß schlagen, das Eier trennen');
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
	it.each<[string, string, string | null, string, string]>([
		// Zeilen, Satz mit „|“ an der Schnittstelle, der Satz vor dem Tippen, danach vorn und hinten.
		['150 g Zucker', '100 g Zucker schlagen,| 50 g Zucker darüberstreuen', null, '100 g Zucker schlagen {100 g Zucker}', '50 g Zucker darüberstreuen {50 g Zucker}'],
		['1 kg Mehl', '800 g Mehl sieben, |dann 200 g Mehl unterkneten.', null, '800 g Mehl sieben {0.8 kg Mehl}', '200 g Mehl unterkneten. {0.2 kg Mehl}'],
		['550 g Mehl', 'Mehl kneten, |noch 50 g Mehl dazu', null, 'Mehl kneten {500 g Mehl}', 'Noch 50 g Mehl dazu {50 g Mehl}'],
		['3 Eier', '2 Eier trennen. |1 Ei verquirlen.', null, '2 Eier trennen. {2 Eier}', '1 Ei verquirlen. {1 Eier}'],
		['100 g Butter + 2 EL Butter', '100 g Butter schmelzen, |mit 2 EL Butter einfetten', null, '100 g Butter schmelzen {100 g Butter}', 'Mit 2 EL Butter einfetten {2 EL Butter}'],
		['100 g Zucker + 50 g Zucker', '100 g Zucker schlagen, |50 g Zucker darüberstreuen', null, '100 g Zucker schlagen {100 g Zucker}', '50 g Zucker darüberstreuen {50 g Zucker}'],
		// Teile davon und Unklares bleiben, wo sie sind.
		['500 g Mehl', 'Mehl sieben, |davon 50 g Mehl aufheben', null, 'Mehl sieben {500 g Mehl}', 'Davon 50 g Mehl aufheben'],
		['500 g Erdbeeren', 'Erdbeeren waschen. |400 g Erdbeeren pürieren.', null, 'Erdbeeren waschen. {500 g Erdbeeren}', '400 g Erdbeeren pürieren.'],
		['500 g Mehl', '200 g Mehl verrühren, |das restliche Mehl unterkneten', null, '200 g Mehl verrühren {200 g Mehl}', 'Das restliche Mehl unterkneten {300 g Mehl}'],
		['600 g Mehl', 'Noch 310 g Mehl dazu, |Mehl unterheben, mit 50 g Mehl bestreuen', null, 'Noch 310 g Mehl dazu {310 g Mehl}', 'Mehl unterheben, mit 50 g Mehl bestreuen {290 g Mehl}'],
		// Enter mitten im Tippen: Gelesen wird dabei auch, und zwar im Ganzen.
		['', '500 g Mehl sieben, |100 g Butter unterrühren', '', 'Mehl sieben {500 g Mehl}', 'Butter unterrühren {100 g Butter}'],
		['', '100 g Zucker schlagen, |50 g Zucker darüberstreuen', '', '100 g Zucker schlagen {100 g Zucker}', '50 g Zucker darüberstreuen {50 g Zucker}'],
		['500 g Mehl', 'Mehl sieben, |100 g Mehl unterkneten', 'Mehl sieben', 'Mehl sieben {500 g Mehl}', '100 g Mehl unterkneten {100 g Mehl}'],
		['500 g Mehl', '200 g Mehl verrühren, |das restliche Mehl unterkneten', '', '200 g Mehl verrühren {200 g Mehl}', 'Das restliche Mehl unterkneten {300 g Mehl}'],
		// Die Menge geht dorthin, wo sie getippt wurde, auch wenn das Wort schon vorher fällt.
		['', 'Form mit Butter fetten, |200 g Butter schaumig rühren', '', 'Form mit Butter fetten', 'Butter schaumig rühren {200 g Butter}'],
		['300 g Milch', 'Milch erwärmen, |Hefe in 3 EL Milch auflösen', 'Milch erwärmen', 'Milch erwärmen {300 g Milch}', 'Hefe in 3 EL Milch auflösen'],
		['200 g Schokolade', '200 g Schokolade hacken, |davon 50 g Schokolade beiseitelegen', '', 'Schokolade hacken {200 g Schokolade}', 'Davon 50 g Schokolade beiseitelegen'],
		['1 l Milch', 'Milch aufkochen, |200 ml Milch zurückbehalten', 'Milch aufkochen', 'Milch aufkochen {1 l Milch}', '200 ml Milch zurückbehalten'],
		['150 g Zucker', '100 g Zucker schlagen, |50 g Zucker darüberstreuen', 'Zucker schlagen, Zucker darüberstreuen', '100 g Zucker schlagen {100 g Zucker}', '50 g Zucker darüberstreuen {50 g Zucker}'],
		['150 g Zucker', '100 g Zucker schlagen, |50 g Zucker darüberstreuen.', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen {100 g Zucker}', '50 g Zucker darüberstreuen. {50 g Zucker}'],
		['150 g Zucker', '100 g Zucker schlagen, |80 g Zucker darüberstreuen', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen {100 g Zucker}', '80 g Zucker darüberstreuen {80 g Zucker}'],
		['150 g Zucker', '100 g Zucker schlagen, 50 g Zucker darüberstreuen, |3 Eier trennen', '100 g Zucker schlagen, 50 g Zucker darüberstreuen', '100 g Zucker schlagen, 50 g Zucker darüberstreuen {150 g Zucker}', 'Eier trennen {3 Eier}']
	])('teilt %j: %s, davor %j', (da, satz, vorher, vorn, hinten) => {
		const s = { ...neuer_schritt({ text: satz.replace('|', '') }), zutaten: da.split(' + ').filter(Boolean).map((z) => { const [, menge, einheit, name] = z.match(/^([\d.]+) (?:(g|kg|EL|l) )?(.+)$/)!; return neue_zutat({ name, menge: Number(menge), einheit: einheit ?? null }); }) };
		const { schritte } = satz_teilen({ ...neues_dokument('Probe'), schritte: [s] }, s.id, satz.indexOf('|'), vorher)!.dokument;
		const zeigen = (x: typeof s) => `${x.text}${x.zutaten.length > 0 ? ` {${x.zutaten.map((z) => [z.menge, z.einheit, z.name].filter(Boolean).join(' ')).join(' + ')}}` : ''}`;
		expect(schritte.map(zeigen)).toEqual([vorn, hinten]);
		expect(new Set(schritte.flatMap((x) => x.zutaten.map((z) => z.id))).size).toBe(schritte.flatMap((x) => x.zutaten).length);
	});
	it('teilt nicht, wenn auf einer Seite nichts stünde', () => {
		const d = dok('500 g Mehl sieben.');
		const { id } = d.schritte[0];
		expect([0, 18].map((n) => schritt_teilen(d, id, n))).toEqual([null, null]);
		// „500|“ ist nach dem Lesen vor allem anderen.
		expect(satz_teilen(d, id, 3, '')).toBe(null);
	});
	it('schreibt beim Verbinden in den Satz, wie viel wohin gehört, und das Teilen nimmt es wieder auseinander', () => {
		const zucker = (menge: number, name = 'Zucker') => [neue_zutat({ name, menge, einheit: 'g' })];
		const verbunden = (a: [string, ReturnType<typeof zucker>], b: [string, ReturnType<typeof zucker>]) => {
			const d = { ...neues_dokument(), schritte: [a, b].map(([text, zutaten]) => neuer_schritt({ text, zutaten })) };
			return schritt_verbinden(d, d.schritte[1].id)!;
		};
		const v = verbunden(['Zucker schlagen', zucker(100)], ['Mit Zucker bestreuen.', zucker(50)]);
		expect(v.dokument.schritte[0]).toMatchObject({ text: '100 g Zucker schlagen. Mit 50 g Zucker bestreuen.', zutaten: [{ menge: 150 }] });
		expect(v.dokument.schritte[0].text.slice(v.stelle)).toBe('Mit 50 g Zucker bestreuen.');
		const t = schritt_teilen(v.dokument, v.id, v.stelle)!;
		expect(t.dokument.schritte.map((s) => s.zutaten[0].menge)).toEqual([100, 50]);
		const texte_von = (...x: Parameters<typeof verbunden>) => texte(verbunden(...x).dokument)[0];
		// Steht die Zahl schon da, bleibt sie. „Den feinen 100 g Zucker“ schreibt niemand, und was der Satz nicht nennt, bleibt weg.
		expect(texte_von(['100 g Zucker schlagen', zucker(100)], ['Den feinen Zucker darüber', zucker(50)])).toBe('100 g Zucker schlagen. Den feinen Zucker darüber');
		expect(texte_von(['Zucker abwiegen, 100 g Zucker schlagen', zucker(100)], ['Zucker darüber', zucker(50)])).toBe('Zucker abwiegen, 100 g Zucker schlagen. 50 g Zucker darüber');
		expect(texte_von(['Alles verrühren', zucker(100)], ['Den Zucker darüber', zucker(50)])).toBe('Alles verrühren. Den 50 g Zucker darüber');
		expect(texte_von(['Zucker schlagen', zucker(100)], ['Mehl dazu', zucker(500, 'Mehl')])).toBe('Zucker schlagen. Mehl dazu');
		// Zu lang würde es mit den Zahlen: dann ohne.
		const lang = 'x'.repeat(HOECHSTENS.text - 25);
		expect(texte_von([`Zucker ${lang}`, zucker(100)], ['Zucker dazu', zucker(50)])).toBe(`Zucker ${lang}. Zucker dazu`);
	});
	it('stehen zwei Zeilen zu je 100 g da, ändert sich im Satz nur die eine', () => {
		const zeilen = [1, 2].map(() => neue_zutat({ name: 'Zucker', menge: 100, einheit: 'g' }));
		const danach = (satz: string, i: number) => {
			const d = { ...neues_dokument(), schritte: [neuer_schritt({ text: satz, zutaten: zeilen })] };
			return texte(zutat_setzen(d, d.schritte[0].id, { ...zeilen[i], menge: 150 }))[0];
		};
		expect([0, 1].map((i) => danach('100 g Zucker schlagen, 100 g Zucker darüber', i))).toEqual(['150 g Zucker schlagen, 100 g Zucker darüber', '100 g Zucker schlagen, 150 g Zucker darüber']);
		// Welche gemeint ist, sagt der Satz hier nicht.
		expect(danach('Zucker schlagen, 100 g Zucker darüber', 0)).toBe('Zucker schlagen, 100 g Zucker darüber');
	});
	it('stellt die Menge auch im Satz um, wenn jemand sie an der Zeile umstellt', () => {
		const mit = (satz: string, menge: number, anders: Partial<ReturnType<typeof mehl>>) => {
			const zeile = mehl(menge);
			const d = { ...neues_dokument(), schritte: [neuer_schritt({ text: satz, zutaten: [zeile] })] };
			return texte(zutat_setzen(d, d.schritte[0].id, { ...zeile, ...anders }))[0];
		};
		expect(mit('200 g Mehl mit 3 Eiern verrühren.', 200, { menge: 250 })).toBe('250 g Mehl mit 3 Eiern verrühren.');
		expect(mit('500 g Mehl sieben. Die 500 g Mehl kneten, davon 50 g Mehl aufheben.', 500, { menge: 1.125, einheit: 'kg' })).toBe('1,125 kg Mehl sieben. Die 1,125 kg Mehl kneten, davon 50 g Mehl aufheben.');
		expect(mit('200 g Mehl sieben.', 200, { menge: null, einheit: null })).toBe('Mehl sieben.');
		expect(mit('200 g Mehl sieben.', 200, { menge: 250, name: 'Dinkelmehl' })).toBe('250 g Dinkelmehl sieben.');
		expect(mit('200 g Mehl sieben.', 200, { ersatz: 'Dinkelmehl' })).toBe('200 g Mehl sieben.');
		expect(mit('200 g Mehl sieben.', 200, { menge: 1, einheit: 'kg' })).toBe('1 kg Mehl sieben.');
		// „1 Eier“ schreibt niemand.
		const eier = (satz: string, menge: number, danach: number) => {
			const zeile = neue_zutat({ name: 'Eier', menge });
			const d = { ...neues_dokument(), schritte: [neuer_schritt({ text: satz, zutaten: [zeile] })] };
			return texte(zutat_setzen(d, d.schritte[0].id, { ...zeile, menge: danach }))[0];
		};
		expect([eier('3 Eier trennen.', 3, 4), eier('3 Eier trennen.', 3, 1), eier('1 Ei trennen.', 1, 2)]).toEqual(['4 Eier trennen.', 'Eier trennen.', 'Ei trennen.']);
		// Eine andere Menge oder ein Teil: Das bleibt, wie es ist.
		expect(mit('200 g Mehl sieben.', 500, { menge: 600 })).toBe('200 g Mehl sieben.');
		expect(mit('100 g Mehl sieben, 100 g Mehl dazu.', 200, { menge: 250 })).toBe('100 g Mehl sieben, 100 g Mehl dazu.');
		expect(mit('100 g Mehl sieben, 50 g Mehl dazu.', 100, { menge: 120 })).toBe('120 g Mehl sieben, 50 g Mehl dazu.');
		expect(mit('200 g Mehl sieben, das restliche Mehl dazu.', 200, { menge: 500 })).toBe('200 g Mehl sieben, das restliche Mehl dazu.');
	});
	it('findet die Stelle im Satz wieder, wenn Mengen heraus sind', () => {
		const alt = '500 g Mehl sieben. 100 g Butter unterrühren';
		const dort = (vor: string, neu = 'Mehl sieben. Butter unterrühren') => neu.slice(0, stelle_danach(alt, neu, alt.indexOf(vor)));
		expect([dort(' 100'), dort('100'), dort('Butter'), dort('sieben'), dort('500')]).toEqual(['Mehl sieben.', 'Mehl sieben.', 'Mehl sieben.', 'Mehl', '']);
		expect(dort('rühren')).toBe('Mehl sieben. Butter');
		expect(dort('Butter', 'Ganz anders')).toBe('');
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
