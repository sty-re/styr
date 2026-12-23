/**
 * Leitung und Ablage des Rezepteditors (lib/rezept_leitung.ts,
 * lib/rezept_ablage.ts) in einem Browser aus Pappe: Was zählt als
 * Bestätigung, wem gehört, was im Gerät liegt, und wer darf es übernehmen?
 */
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Datensatz } from '#lib/rezept_ablage';
import { schritt_aendern } from '#lib/rezept_bearbeiten';
import { neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { RezeptEditor, SICHERN_NACH_MS } from '#lib/rezept_editor.svelte';
import { Bereich, Server, Tab, geraet, kopie, seite_html } from './browser_pappe';

// netz.ts braucht SvelteKit im Browser. Hier zählt nur, was davon die Leitung benutzt.
vi.mock('#lib/netz', () => ({ offline: () => false, am_netz: (f: unknown) => f instanceof TypeError }));
vi.mock('#lib/pfad', () => ({ pfad: (p: string) => p }));
beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('IDBKeyRange', Bereich);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
vi.setConfig({ testTimeout: 4000 });
const warten = (ms = SICHERN_NACH_MS + 100) => vi.advanceTimersByTimeAsync(ms);

/** Lässt die Uhr laufen, bis das hier fertig ist. */
const zeit = async <T>(p: Promise<T>, ms = 100): Promise<T> => {
	p.catch(() => {});
	await warten(ms);
	return p;
};

const REZEPT = crypto.randomUUID();
const dok = (...texte: string[]): Rezeptdokument => ({ ...neues_dokument('Suppe'), schritte: texte.map((text) => neuer_schritt({ text })) });

function welt({ mit_locks = true } = {}) {
	const server = new Server(REZEPT, dok('Eins.', 'Zwei.'));
	const g = geraet(server, { mit_locks });
	const gesagt: string[] = [];
	const sagen = (t: string) => void gesagt.push(t);
	const oeffnen = (wer = 'anna', tab = new Tab(g)) => {
		const b = { wer, rezept: REZEPT, id: crypto.randomUUID() };
		const los = tab.seite.festhalten(b);
		const editor = new RezeptEditor(kopie(server.stand), { leitung: tab.seite.leitung_fuer(REZEPT, wer), ablage: tab.seite.ablage_fuer(b), sagen });
		return {
			tab,
			b,
			editor,
			zu: async () => (await editor.schliessen(), los()),
			tippen: (text: string, i = 0) => editor.aendern((d) => schritt_aendern(d, d.schritte[i].id, { text }))
		};
	};
	/** Eine frisch geladene Seite ohne Editor. */
	const nachholen = async (wer = 'anna', tab = new Tab(g)) => {
		void tab.seite.nachholen(wer, sagen);
		await warten(5000);
		return tab;
	};
	return { server, g, gesagt, oeffnen, nachholen, im_geraet: () => g.db.alles<Datensatz>('bearbeitungen'), fotos: () => g.db.alles('fotos') };
}
const texte = (s: Server) => s.stand.dokument.schritte.map((x) => x.text);

describe('Was gilt als bestätigt?', () => {
	const umgeleitet = () => Object.defineProperty(seite_html(), 'redirected', { value: true });
	it.each([
		['die Anmeldeseite nach einer Umleitung', umgeleitet, 'abgemeldet'],
		['die Seite eines Proxys mit Status 200', () => seite_html(), 'ohne_netz'],
		['JSON ohne das Kennzeichen von Styr', () => Response.json({ erfolg: true }), 'ohne_netz'],
		['ein Fehler 500 von Styr', () => new Response('{}', { status: 500, headers: { 'x-styr': '1' } }), 'ohne_netz'],
		['ein 404 eines Proxys', () => seite_html(404), 'ohne_netz'],
		['ein 404 von Styr unter falscher Adresse', () => Response.json({ message: 'Not Found' }, { status: 404, headers: { 'x-styr': '1' } }), 'ohne_netz'],
		['ein 410 für ein anderes Rezept', () => Response.json({ art: 'rezept_weg', rezept: 'x' }, { status: 410, headers: { 'x-styr': '1' } }), 'ohne_netz']
	])('nicht %s', async (_, antwort, zustand) => {
		const { oeffnen, server, im_geraet, nachholen } = welt();
		const t = oeffnen();
		t.tab.statt = antwort;
		t.tippen('Wichtig');
		await warten();
		expect(t.editor.zustand).toBe(zustand);
		await zeit(t.zu());
		// Auch wer es nachholen will und dieselbe Antwort bekommt, behält es.
		const spaeter = new Tab(t.tab.geraet);
		spaeter.statt = antwort;
		await nachholen('anna', spaeter);
		expect(im_geraet()[0].stand.dokument.schritte[0].text).toBe('Wichtig');
		spaeter.abstuerzen();
		await nachholen();
		expect([texte(server)[0], im_geraet()]).toEqual(['Wichtig', []]);
	});
	it('nur wenn Styr selbst sagt, dass es das Rezept nicht mehr gibt, geht auch die Kopie', async () => {
		const { oeffnen, server, im_geraet, fotos, nachholen, gesagt } = welt();
		const t = oeffnen();
		t.tab.netz = false;
		t.tippen('Zu spät');
		t.editor.foto_setzen(null, new Blob(['x']));
		await warten();
		await zeit(t.zu());
		server.geloescht = true;
		await nachholen();
		expect([im_geraet(), fotos()]).toEqual([[], []]);
		expect(gesagt).toEqual(['„Suppe“ wurde inzwischen gelöscht. Deine letzten Änderungen daran sind damit weg.']);
	});
	it('ein abgelehntes Foto hält beim Nachholen weder Text noch die anderen Fotos auf und bleibt selbst liegen', async () => {
		const { oeffnen, server, im_geraet, nachholen, gesagt } = welt();
		const t = oeffnen();
		t.tab.netz = false;
		t.tippen('Ohne Netz');
		t.editor.foto_setzen(null, new Blob(['titel']));
		t.editor.foto_setzen(t.editor.dok.schritte[1].id, new Blob(['schritt']));
		const { bildId: titel, schritte } = t.editor.dok;
		await warten();
		await zeit(t.zu());
		// Erst sagt der Server zu einem Foto nein und ist sonst nicht zu erreichen.
		const tab = new Tab(t.tab.geraet);
		tab.statt = (weg) => (weg.includes(titel!) ? seite_html(413) : seite_html(503));
		await nachholen('anna', tab);
		expect([im_geraet()[0].stand.dokument.schritte[0].text, t.tab.geraet.db.alles('fotos').length]).toEqual(['Ohne Netz', 2]);
		// Dann geht alles andere.
		tab.statt = (weg) => (weg.includes(titel!) ? seite_html(413) : null);
		await warten(60_000);
		expect(server.stand.dokument).toMatchObject({ bildId: null, schritte: [{ text: 'Ohne Netz' }, { bildId: schritte[1].bildId }] });
		expect(gesagt.at(-1)).toBe('„Suppe“: Das Titelbild ließ sich nicht hochladen. Es liegt noch auf diesem Gerät, beim Bearbeiten kannst du es übernehmen.');
		expect(im_geraet()).toMatchObject([{ angehalten: 'Das Titelbild ließ sich nicht hochladen.' }]);
		tab.abstuerzen();
		// Im Editor steht es zur Wahl. Übernommen und inzwischen erlaubt, ist es da.
		const neu = oeffnen();
		const [angebot] = await zeit(neu.tab.seite.angebote('anna', REZEPT));
		expect(angebot.grund).toBe('Das Titelbild ließ sich nicht hochladen.');
		const nimmt = neu.tab.seite.uebernehmen('anna', angebot.id, neu.editor);
		await warten(3000);
		expect([await nimmt, server.stand.dokument.bildId, im_geraet(), server.ohne_bytes]).toEqual(['da', titel, [], []]);
	});
});

describe('Wem gehört, was im Gerät liegt?', () => {
	it('ein zweiter Tab fasst den Stand des ersten nicht an', async () => {
		const { oeffnen, nachholen, server, im_geraet } = welt();
		const [a, b] = [oeffnen(), oeffnen()];
		a.tab.netz = false;
		a.tippen('Aus dem ersten Tab');
		await warten();
		b.editor.aendern((d) => ({ ...d, titel: 'Eintopf' }));
		await warten();
		await zeit(b.zu());
		// Der erste Tab ist noch offen: Nachholen lässt ihn in Ruhe, und danach wartet es auf ihn.
		await nachholen();
		expect(im_geraet().map((d) => d.id)).toEqual([a.b.id]);
		a.tab.abstuerzen();
		await warten(5000);
		expect(server.stand.dokument).toMatchObject({ titel: 'Eintopf', schritte: [{ text: 'Aus dem ersten Tab' }, {}] });
		expect(im_geraet()).toEqual([]);
	});
	it('nach einem Personenwechsel landet nichts im anderen Konto, auch kein Foto und keine Löschung', async () => {
		const { oeffnen, nachholen, server, g, im_geraet } = welt();
		const a = oeffnen();
		a.tab.netz = false;
		a.tippen('Von Anna');
		a.editor.foto_setzen(null, new Blob(['x']));
		await warten();
		g.angemeldet = 'ben';
		await nachholen('ben');
		a.tab.netz = true;
		const leitung = a.tab.seite.leitung_fuer(REZEPT, 'anna');
		for (const f of [leitung.loeschen(), leitung.variante(), leitung.fassungen(), leitung.benennen('x', 'y'), leitung.zurueckholen('x', 1), leitung.importieren('https://example.org/')]) {
			await warten(10);
			expect(await f).toEqual({ art: 'abgemeldet' });
		}
		await warten(60_000);
		expect([server.anfragen, a.editor.zustand]).toEqual([[], 'abgemeldet']);
		g.angemeldet = 'anna';
		void a.editor.wieder_da();
		await warten();
		expect([texte(server)[0], server.fotos.get(server.stand.dokument.bildId!)?.wer, im_geraet()]).toEqual(['Von Anna', 'anna', []]);
	});
	it('Abmelden löscht nur das Eigene, auch wenn gerade noch geschrieben wird', async () => {
		const { oeffnen, g, im_geraet, fotos } = welt();
		const [a, b] = [oeffnen('anna'), oeffnen('ben')];
		a.tab.netz = b.tab.netz = false;
		b.tippen('Von Ben');
		b.editor.foto_setzen(null, new Blob(['ben']));
		a.tippen('Geheim');
		await warten();
		expect(await zeit(a.tab.seite.ungesichert('anna'))).toBe(true);
		// Ein langsamer Schreibvorgang läuft noch, und das Foto wird eben erst gelesen.
		g.db.dauer = () => 50;
		a.tippen('Noch geheimer');
		a.editor.foto_setzen(null, new Blob(['geheim']));
		const weg = new Tab(g).seite.vergessen('anna');
		await warten(1000);
		expect(await weg).toBe(true);
		a.tippen('Danach');
		await warten();
		expect([a.editor.gemerkt, a.editor.ablage_geht]).toEqual([false, false]);
		expect(im_geraet().map((d) => d.wer)).toEqual(['ben']);
		expect(fotos().map((f) => f.wer)).toEqual(['ben']);
	});
	it('Abmelden geht auch, wenn kein Platz mehr ist, und sagt es, wenn gar nichts geht', async () => {
		const { oeffnen, g, im_geraet } = welt();
		const a = oeffnen();
		a.tab.netz = false;
		a.tippen('Geheim');
		await warten();
		g.db.nur_lesen = true;
		expect(await zeit(a.tab.seite.vergessen('anna'))).toBe(false);
		expect(im_geraet()).toHaveLength(1);
		[g.db.nur_lesen, g.db.platz] = [false, 0];
		expect(await zeit(a.tab.seite.vergessen('anna'))).toBe(true);
		a.tippen('Danach');
		await warten();
		expect(im_geraet()).toEqual([]);
	});
});

describe('Ohne Web Locks', () => {
	it('geht nichts von selbst hoch, es steht zur Wahl', async () => {
		const { oeffnen, nachholen, server, gesagt, im_geraet } = welt({ mit_locks: false });
		const a = oeffnen();
		a.tab.netz = false;
		a.tippen('Ohne Netz');
		await warten();
		// Tab A ist noch offen und tippt weiter. Niemand nimmt ihm etwas weg.
		await nachholen();
		expect([server.anfragen, im_geraet().length]).toEqual([[], 1]);
		expect(gesagt).toEqual(['„Suppe“: Auf diesem Gerät liegen Änderungen, die noch nicht gesichert sind. Beim Bearbeiten kannst du sie übernehmen.']);
		a.editor.rueckgaengig();
		a.tab.netz = true;
		await zeit(a.zu());
		// Was dieser Tab selbst geschlossen hat, gehört sicher niemandem mehr.
		await nachholen('anna', a.tab);
		expect([texte(server)[0], im_geraet()]).toEqual(['Eins.', []]);
	});
	it('bekommt es genau ein Tab, und Rückgängig nimmt es wieder zurück', async () => {
		const { oeffnen, server, im_geraet } = welt({ mit_locks: false });
		const a = oeffnen();
		a.tab.netz = false;
		a.tippen('Ohne Netz');
		a.editor.foto_setzen(null, new Blob(['x']));
		await warten();
		a.tab.abstuerzen();
		const [b, c] = [oeffnen(), oeffnen()];
		// Beide Tabs sehen dasselbe Angebot und nehmen es im selben Augenblick.
		const [[x], [y]] = await zeit(Promise.all([b.tab.seite.angebote('anna', REZEPT), c.tab.seite.angebote('anna', REZEPT)]));
		expect(x).toEqual(y);
		const beide = Promise.all([b.tab.seite.uebernehmen('anna', x.id, b.editor), c.tab.seite.uebernehmen('anna', y.id, c.editor)]);
		await warten(3000);
		expect((await beide).sort()).toEqual(['da', 'weg']);
		expect([texte(server)[0], server.anfragen.filter((q) => q.was === 'POST schrittbild').length, server.ohne_bytes, im_geraet()]).toEqual(['Ohne Netz', 1, [], []]);
		const wer = (await beide)[0] === 'da' ? b : c;
		wer.editor.rueckgaengig();
		await warten();
		expect(texte(server)[0]).toBe('Eins.');
	});
	it('ohne Verbindung geht es auch, und verworfen ist es weg', async () => {
		const { oeffnen, im_geraet } = welt({ mit_locks: false });
		const a = oeffnen();
		a.tab.netz = false;
		a.tippen('Ohne Netz');
		await warten();
		a.tab.abstuerzen();
		const b = oeffnen();
		b.tab.netz = false;
		const [angebot] = await zeit(b.tab.seite.angebote('anna', REZEPT));
		const e = b.tab.seite.uebernehmen('anna', angebot.id, b.editor);
		await warten(20);
		expect([await e, b.editor.dok.schritte[0].text, im_geraet().map((d) => d.id)]).toEqual(['da', 'Ohne Netz', [b.b.id]]);
		b.tab.abstuerzen();
		const c = oeffnen();
		const [nochmal] = await zeit(c.tab.seite.angebote('anna', REZEPT));
		await zeit(c.tab.seite.verwerfen('anna', nochmal.id));
		expect(im_geraet()).toEqual([]);
	});
	it('was dem jetzigen Stand widerspricht, wird eine Fassung', async () => {
		const { oeffnen, server, im_geraet } = welt({ mit_locks: false });
		const a = oeffnen();
		a.tab.netz = false;
		a.tippen('Meins');
		await warten();
		a.tab.abstuerzen();
		server.fremd((d) => schritt_aendern(d, d.schritte[0].id, { text: 'Fremd' }));
		const b = oeffnen();
		const [angebot] = await zeit(b.tab.seite.angebote('anna', REZEPT));
		const e = b.tab.seite.uebernehmen('anna', angebot.id, b.editor);
		await warten(1000);
		expect([await e, texte(server)[0], [...server.fassungen.values()].map((f) => f.dokument.schritte[0].text), im_geraet()]).toEqual(['da', 'Fremd', ['Meins'], []]);
	});
	it('lebt der alte Tab doch noch, behält auch er seinen Stand samt Foto', async () => {
		const { oeffnen, im_geraet, fotos } = welt({ mit_locks: false });
		const a = oeffnen();
		a.tab.netz = false;
		a.tippen('Meins');
		a.editor.foto_setzen(null, new Blob(['x']));
		await warten();
		const b = oeffnen();
		b.tab.netz = false;
		const [angebot] = await zeit(b.tab.seite.angebote('anna', REZEPT));
		const e = b.tab.seite.uebernehmen('anna', angebot.id, b.editor);
		await warten(20);
		await e;
		a.tippen('Meins, und weiter');
		await warten(20);
		expect(a.editor.gemerkt).toBe(true);
		expect(im_geraet().map((d) => d.stand.dokument.schritte[0].text).sort()).toEqual(['Meins', 'Meins, und weiter']);
		// Jeder hat die Bytes bei sich, auch wenn der andere fertig wird und aufräumt.
		expect(fotos().map((f) => f.schluessel).sort()).toEqual(im_geraet().map((d) => `${d.id}/${a.editor.dok.bildId}`).sort());
	});
});

it('im Editor fragt niemand an der Leitung vorbei', () => {
	const ordner = 'src/lib/components/editor';
	const dateien = [...readdirSync(ordner).map((d) => `${ordner}/${d}`), 'src/routes/rezepte/[id]/bearbeiten/+page.svelte', 'src/lib/rezept_editor.svelte.ts', 'src/lib/rezept_ablage.ts'];
	const vorbei = dateien.filter((d) => /\bfetch\s*\(|XMLHttpRequest|sendBeacon|\buse:enhance|\bmethod="post"/i.test(readFileSync(d, 'utf8')));
	expect(vorbei).toEqual([]);
});
