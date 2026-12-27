/**
 * Leitung und Ablage des Rezepteditors (lib/rezept_leitung.ts,
 * lib/rezept_ablage.ts) in einem Browser aus Pappe: Was zählt als
 * Bestätigung, wem gehört, was im Gerät liegt, und wer darf es übernehmen?
 */
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Datensatz } from '#lib/rezept_ablage';
import { schritt_aendern } from '#lib/rezept_bearbeiten';
import { neue_zutat, neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { RezeptEditor, SICHERN_NACH_MS } from '#lib/rezept_editor.svelte';
import { neue_id } from '#lib/uuid';
import { seite_im } from '#lib/rezept_leitung';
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
		const los = tab.seite.festhalten(b, () => editor.merken());
		const editor: RezeptEditor = new RezeptEditor(kopie(server.stand), { leitung: tab.seite.leitung_fuer(REZEPT, wer), ablage: tab.seite.ablage_fuer(b), sagen });
		tab.seite.bei_abmeldung(wer, () => editor.beenden());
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
		const nimmt = neu.tab.seite.uebernehmen(angebot, neu.editor);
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
		for (const f of [leitung.loeschen(), leitung.variante(1), leitung.fassungen(), leitung.benennen('x', 'y'), leitung.zurueckholen('x', 1), leitung.importieren('https://example.org/')]) {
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
		expect(a.editor.zustand).toBe('beendet');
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
		expect(await zeit(new Tab(g).seite.vergessen('anna'))).toBe(false);
		expect(im_geraet()).toHaveLength(1);
		[g.db.nur_lesen, g.db.platz] = [false, 0];
		expect(await zeit(a.tab.seite.vergessen('anna'))).toBe(true);
		a.tippen('Danach');
		await warten();
		expect(im_geraet()).toEqual([]);
	});
});

describe('Gelöscht, während noch jemand schreibt', () => {
	it('ein leerer Entwurf, den ein anderer Tab weggeräumt hat, ist mit allem wieder da', async () => {
		const { oeffnen, nachholen, server, im_geraet, gesagt } = welt();
		server.stand = { ...server.stand, entwurf: true, dokument: neues_dokument() };
		const [a, b] = [oeffnen(), oeffnen()];
		a.tab.netz = false;
		a.editor.aendern((d) => ({ ...d, titel: 'Pesto', schritte: [neuer_schritt({ text: 'Mixen.' })] }));
		a.editor.foto_setzen(null, new Blob(['x']));
		await warten();
		expect(await zeit(b.tab.seite.leitung_fuer(REZEPT, 'anna').loeschen(true))).toEqual({ art: 'da' });
		expect(server.geloescht).toBe(true);
		a.tab.abstuerzen();
		await nachholen();
		expect(server.stand).toMatchObject({ entwurf: true, dokument: { titel: 'Pesto', bildId: expect.any(String), schritte: [{ text: 'Mixen.' }] } });
		expect([server.geloescht, server.ohne_bytes, im_geraet(), gesagt]).toEqual([false, [], [], ['„Pesto“ ist jetzt gesichert.']]);
	});
	it('auch im offenen Editor geht es ohne Frage weiter', async () => {
		const { oeffnen, server } = welt();
		server.stand = { ...server.stand, entwurf: true, dokument: neues_dokument() };
		const a = oeffnen();
		server.loeschen();
		a.editor.aendern((d) => ({ ...d, titel: 'Pesto' }));
		await warten();
		expect([a.editor.zustand, server.stand.dokument.titel]).toEqual(['gesichert', 'Pesto']);
	});
	it('ein absichtlich gelöschtes Rezept: Die Änderungen stehen zur Wahl, und behalten sind sie ein neuer Entwurf', async () => {
		const { oeffnen, nachholen, server, im_geraet, fotos, gesagt } = welt();
		const t = oeffnen();
		t.tab.netz = false;
		t.tippen('Zu schade');
		t.editor.foto_setzen(null, new Blob(['x']));
		await warten();
		await zeit(t.zu());
		server.loeschen();
		const { seite } = await nachholen();
		expect(gesagt).toEqual(['„Suppe“ wurde gelöscht. Unter Rezepte kannst du deine Änderungen als neues Rezept behalten.']);
		expect([im_geraet().length, fotos().length, server.geloescht]).toEqual([1, 1, true]);
		// Solange es das Rezept gibt, steht nichts in der Übersicht.
		expect(await zeit(seite.verwaiste('anna', new Set([REZEPT])))).toEqual([]);
		const [angebot] = await zeit(seite.verwaiste('anna', new Set()));
		expect(angebot).toMatchObject({ rezept: REZEPT, titel: 'Suppe' });
		expect(await zeit(seite.behalten(angebot), 3000)).toBe('da');
		expect(server.stand).toMatchObject({ entwurf: true, dokument: { titel: 'Suppe', bildId: expect.any(String), schritte: [{ text: 'Zu schade' }, { text: 'Zwei.' }] } });
		expect([server.ohne_bytes, im_geraet(), fotos()]).toEqual([[], [], []]);
	});
	it('wer nichts geändert hat, wird auch nichts gefragt', async () => {
		const { oeffnen, server, nachholen, gesagt, im_geraet } = welt();
		const t = oeffnen();
		t.tab.antwort_weg = true;
		t.tippen('Kam an');
		await warten();
		t.editor.rueckgaengig();
		await warten(5);
		t.tab.abstuerzen();
		server.loeschen();
		await nachholen();
		expect([gesagt, im_geraet()]).toEqual([[], []]);
	});
	it('der offene Editor fragt, statt etwas zu entscheiden', async () => {
		const { oeffnen, server } = welt();
		const t = oeffnen();
		server.loeschen();
		t.tippen('Zu schade');
		await warten();
		expect([t.editor.zustand, t.editor.eigenes, server.geloescht]).toEqual(['fehlt', true, true]);
		expect(await zeit(t.editor.wiederherstellen())).toBe(true);
		expect([t.editor.zustand, t.editor.entwurf, texte(server)]).toEqual(['gesichert', true, ['Zu schade', 'Zwei.']]);
	});
});

describe('Die Ablage klemmt', () => {
	it('ein alter Tab hält die Datenbank fest: Der Server bekommt trotzdem alles, und bis dahin gilt es als ungesichert', async () => {
		const { oeffnen, server, g, im_geraet } = welt();
		g.db.blockiert = true;
		const t = oeffnen();
		t.tab.netz = false;
		t.tippen('Klemmt');
		await warten(3000);
		expect([t.editor.sauber, t.editor.gemerkt, t.editor.ablage_geht]).toEqual([false, false, false]);
		t.tab.netz = true;
		await warten(8000);
		expect([texte(server)[0], t.editor.sauber]).toEqual(['Klemmt', true]);
		// Geht der alte Tab zu, liegt das Nächste wieder im Gerät, ohne dass jemand etwas tut.
		t.tab.netz = false;
		t.tippen('Klemmt noch');
		await warten(2500);
		expect(im_geraet()).toEqual([]);
		g.db.loslassen();
		await warten(6000);
		expect([t.editor.gemerkt, im_geraet().length]).toEqual([true, 1]);
	});
	it('„Fertig“ wartet nicht auf sie', async () => {
		const { oeffnen, server, g } = welt();
		server.stand = { ...server.stand, entwurf: true };
		g.db.blockiert = true;
		const t = oeffnen();
		t.tippen('Fertig');
		expect(await zeit(t.editor.veroeffentlichen(), 4000)).toBe(true);
		expect(server.stand).toMatchObject({ entwurf: false, dokument: { schritte: [{ text: 'Fertig' }, {}] } });
	});
	it('Abmelden stürzt nicht ab, wenn schon der Blick auf die Datenbank verboten ist', async () => {
		const seite = seite_im({
			indexedDB: () => {
				throw new DOMException('verboten', 'SecurityError');
			},
			locks: () => undefined,
			kanal: () => undefined,
			fetch: async () => Response.error(),
			jetzt: () => 0
		});
		// Ob dort etwas liegt, weiß niemand. Also fragt die Seite.
		expect(await zeit(seite.vergessen('anna'))).toBe(false);
		expect(await zeit(seite.ungesichert('anna'))).toBe(false);
	});
});

it('Abmelden beendet Editoren in anderen Tabs: Auch wieder angemeldet schicken sie nichts mehr', async () => {
	const { oeffnen, server, g } = welt();
	const [a, b] = [oeffnen('anna'), oeffnen('ben')];
	a.tab.netz = false;
	a.tippen('Verworfen');
	a.editor.foto_setzen(null, new Blob(['x']));
	await warten();
	await zeit(new Tab(g).seite.vergessen('anna'));
	expect([a.editor.zustand, b.editor.zustand]).toEqual(['beendet', 'gesichert']);
	a.tab.netz = true;
	void a.editor.wieder_da();
	a.tippen('Danach');
	await warten(60_000);
	expect([server.anfragen, server.fotos.size]).toEqual([[], 0]);
});

it('auch ein neues Rezept gehört der Person, der die Seite gehört', async () => {
	const { g } = welt();
	const { seite } = new Tab(g);
	expect(await zeit(seite.neues_rezept('anna'))).toEqual({ art: 'da', id: expect.any(String) });
	g.angemeldet = 'ben';
	expect(await zeit(seite.neues_rezept('anna'))).toEqual({ art: 'abgemeldet' });
});

describe('Der Server hat es getan, aber die Antwort kam nicht an', () => {
	it('„+“ noch einmal legt keinen zweiten Entwurf an', async () => {
		const { g, server } = welt();
		const tab = new Tab(g);
		tab.antwort_weg = true;
		expect(await zeit(tab.seite.neues_rezept('anna'))).toEqual({ art: 'netz' });
		tab.antwort_weg = false;
		const zweites = await zeit(tab.seite.neues_rezept('anna'));
		expect([...server.entwuerfe]).toEqual([zweites.art === 'da' && zweites.id]);
		// Danach wieder ein neues.
		await zeit(tab.seite.neues_rezept('anna'));
		expect(server.entwuerfe.size).toBe(2);
	});
	it('„Als Variante sichern“ noch einmal schickt dieselbe Id, solange sich nichts geändert hat', async () => {
		const { g, server } = welt();
		const tab = new Tab(g);
		const leitung = tab.seite.leitung_fuer(REZEPT, 'anna');
		tab.antwort_weg = true;
		await zeit(leitung.variante(3));
		tab.antwort_weg = false;
		await zeit(leitung.variante(3));
		await zeit(leitung.variante(3));
		const [a, b, c] = server.varianten;
		expect([a === b, b === c]).toEqual([true, false]);
		tab.antwort_weg = true;
		await zeit(leitung.variante(3));
		await zeit(leitung.variante(4));
		expect(server.varianten[3]).not.toBe(server.varianten[4]);
	});
});

describe('Ein Name, der gerade getippt wird, wenn iOS die App beendet', () => {
	const mehl = neue_zutat({ name: 'Mehl', menge: 500, einheit: 'g' });
	it('liegt im Gerät und kommt beim nächsten Öffnen ins Rezept', async () => {
		const { oeffnen, server, im_geraet, nachholen } = welt();
		const t = oeffnen();
		t.editor.sofort_merken({ schritt: t.editor.dok.schritte[0].id, zutat: mehl });
		await warten();
		// Der Server erfährt nichts davon, vielleicht ist das Wort halb.
		expect([server.stand.version, im_geraet().length]).toEqual([1, 1]);
		t.tab.abstuerzen();
		await nachholen();
		expect(server.stand.dokument.schritte[0].zutaten).toMatchObject([{ name: 'Mehl', menge: 500 }]);
		expect(im_geraet()).toEqual([]);
	});
	it('und geht wieder weg, wenn die Person zurückkommt', async () => {
		const { oeffnen, server, im_geraet } = welt();
		const t = oeffnen();
		t.editor.sofort_merken({ schritt: t.editor.dok.schritte[0].id, zutat: mehl });
		await warten();
		t.editor.offenes_vergessen();
		await warten();
		expect([server.stand.version, im_geraet()]).toEqual([1, []]);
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
		const beide = Promise.all([b.tab.seite.uebernehmen(x, b.editor), c.tab.seite.uebernehmen(y, c.editor)]);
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
		const e = b.tab.seite.uebernehmen(angebot, b.editor);
		await warten(20);
		expect([await e, b.editor.dok.schritte[0].text, im_geraet().map((d) => d.id)]).toEqual(['da', 'Ohne Netz', [b.b.id]]);
		b.tab.abstuerzen();
		const c = oeffnen();
		const [nochmal] = await zeit(c.tab.seite.angebote('anna', REZEPT));
		await zeit(c.tab.seite.verwerfen(nochmal));
		expect(im_geraet()).toEqual([]);
	});
	it('ein Angebot gilt nur für den Stand, den es zeigt', async () => {
		const { oeffnen, im_geraet, fotos } = welt({ mit_locks: false });
		const [a, b] = [oeffnen(), oeffnen()];
		a.tab.netz = false;
		a.tippen('Erst');
		await warten();
		const [altes] = await zeit(b.tab.seite.angebote('anna', REZEPT));
		// Während B noch überlegt, schreibt A weiter.
		a.tippen('Erst, und noch viel mehr');
		a.editor.foto_setzen(null, new Blob(['x']));
		await warten(20);
		expect(await zeit(b.tab.seite.verwerfen(altes))).toBe(false);
		expect(await zeit(b.tab.seite.uebernehmen(altes, b.editor))).toBe('weg');
		expect([im_geraet()[0].stand.dokument.schritte[0].text, fotos().length]).toEqual(['Erst, und noch viel mehr', 1]);
		const [neues] = await zeit(b.tab.seite.angebote('anna', REZEPT));
		expect(await zeit(b.tab.seite.verwerfen(neues))).toBe(true);
		// A ist noch offen und sagt weiter, sein Stand liege im Gerät. Also tut er das auch, unter neuer Kennung.
		expect([a.editor.gemerkt, im_geraet().map((d) => d.stand.dokument.schritte[0].text)]).toEqual([true, ['Erst, und noch viel mehr']]);
		expect(im_geraet()[0].id).not.toBe(neues.id);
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
		const e = b.tab.seite.uebernehmen(angebot, b.editor);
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
		const e = b.tab.seite.uebernehmen(angebot, b.editor);
		await warten(20);
		await e;
		a.tippen('Meins, und weiter');
		await warten(20);
		expect(a.editor.gemerkt).toBe(true);
		expect(im_geraet().map((d) => d.stand.dokument.schritte[0].text).sort()).toEqual(['Meins', 'Meins, und weiter']);
		// Jeder hat die Bytes bei sich, auch wenn der andere fertig wird und aufräumt.
		expect(fotos().map((f) => f.schluessel).sort()).toEqual(im_geraet().map((d) => `${d.id}/${a.editor.dok.bildId}`).sort());
	});
	it('geraten beide danach in Streit mit dem Server, bleibt von jedem eine Fassung', async () => {
		const { oeffnen, nachholen, server, im_geraet } = welt({ mit_locks: false });
		const [a, b] = [oeffnen(), oeffnen()];
		a.tab.netz = b.tab.netz = false;
		a.tippen('Meins');
		await warten();
		// B will es nehmen. Es widerspricht, und ohne Verbindung geht keine Fassung: Es bleibt liegen.
		b.tippen('Etwas anderes');
		const [angebot] = await zeit(b.tab.seite.angebote('anna', REZEPT));
		const e = b.tab.seite.uebernehmen(angebot, b.editor);
		await warten(20);
		expect(await e).toBe('netz');
		b.tab.abstuerzen();
		// A nimmt sein erstes Wort zurück und schreibt etwas Neues. Dann bringt derselbe Tab beides hoch.
		a.editor.rueckgaengig();
		a.tippen('Meins, ganz neu');
		await warten(20);
		server.fremd((d) => schritt_aendern(d, d.schritte[0].id, { text: 'Fremd' }));
		await zeit(a.zu());
		a.tab.netz = true;
		await nachholen('anna', a.tab);
		expect([...server.fassungen.values()].map((f) => f.dokument.schritte[0].text).sort()).toEqual(['Meins', 'Meins, ganz neu']);
		// Was B selbst getippt hat, liegt noch da, bis jemand es übernimmt.
		expect(im_geraet().map((d) => d.stand.dokument.schritte[0].text)).toEqual(['Etwas anderes']);
	});
});

it('im Editor fragt niemand an der Leitung vorbei', () => {
	const ordner = 'src/lib/components/editor';
	const dateien = [...readdirSync(ordner).map((d) => `${ordner}/${d}`), 'src/routes/rezepte/[id]/bearbeiten/+page.svelte', 'src/lib/rezept_editor.svelte.ts', 'src/lib/rezept_ablage.ts'];
	const vorbei = dateien.filter((d) => /\bfetch\s*\(|XMLHttpRequest|sendBeacon|\buse:enhance|\bmethod="post"/i.test(readFileSync(d, 'utf8')));
	expect(vorbei).toEqual([]);
});

/** Alles, was im Browser läuft: ohne den Server und seine Endpunkte. */
function im_browser(ordner = 'src'): string[] {
	return readdirSync(ordner, { withFileTypes: true }).flatMap((d) => {
		const weg = `${ordner}/${d.name}`;
		if (d.isDirectory()) return weg === 'src/lib/server' ? [] : im_browser(weg);
		return /\.(ts|svelte)$/.test(d.name) && !/\+server\.ts$|\.server\.ts$/.test(d.name) ? [weg] : [];
	});
}
it('im Browser macht nur neue_id() Kennungen: Über http gibt es crypto.randomUUID nicht', () => {
	expect(im_browser().filter((d) => d !== 'src/lib/uuid.ts' && /randomUUID|crypto\.subtle/.test(readFileSync(d, 'utf8')))).toEqual([]);
	vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
	const ids = Array.from({ length: 50 }, neue_id);
	expect(new Set(ids).size).toBe(50);
	for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
