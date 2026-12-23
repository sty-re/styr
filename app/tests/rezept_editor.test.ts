/**
 * Der Rezepteditor ohne Browser (2026-12-23): Verlauf, laufendes Sichern,
 * Zusammenführen bei 409, Nachholen ohne Netz, dazu die Handgriffe am
 * Dokument. Der Server ist hier einer aus Pappe.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RezeptEditor, SICHERN_NACH_MS, type Ablage, type Gemerkt, type Leitung, type Stand } from '#lib/rezept_editor.svelte';
import { zusammenfuehren } from '#lib/rezept_abgleich';
import {
	gleichzeitig_setzen,
	im_plan_einhaengen,
	ist_gleichzeitig,
	satz_uebernehmen,
	schritt_aendern,
	schritt_entfernen,
	schritt_teilen,
	schritt_verbinden,
	schritt_verschieben,
	verb_setzen,
	zeit_setzen,
	zutat_setzen
} from '#lib/rezept_bearbeiten';
import { neue_zutat, neuer_schritt, neues_dokument, vorgaenger, type Rezeptdokument } from '#lib/rezept_dokument';
import { ablauf_ableiten, eigene_verben, kurz_verb, verb_finden } from '#lib/verben';
import { zeitplan } from '#lib/zeitplan';
import { anleitung_lesen } from '#lib/anleitung';

const kopie = <T>(x: T): T => structuredClone(x);
const dok = (...texte: string[]): Rezeptdokument => ({ ...neues_dokument('Suppe'), schritte: texte.map((text) => neuer_schritt({ text })) });
const texte = (d: Rezeptdokument) => d.schritte.map((s) => s.text);
const text = (d: Rezeptdokument, i: number, t: string) => schritt_aendern(d, d.schritte[i].id, { text: t });

class Pappserver implements Leitung {
	stand: Stand;
	netz = true;
	dauer = 0;
	gleichzeitig = 0;
	hoechstens = 0;
	anfragen = 0;
	fassungen: Rezeptdokument[] = [];
	fotos: (string | null)[] = [];
	constructor(dokument: Rezeptdokument) {
		this.stand = { version: 1, entwurf: false, dokument: kopie(dokument) };
	}
	async sichern(version: number, dokument: Rezeptdokument, fertig: boolean) {
		this.anfragen++;
		this.hoechstens = Math.max(this.hoechstens, ++this.gleichzeitig);
		await new Promise((r) => setTimeout(r, this.dauer));
		this.gleichzeitig--;
		if (!this.netz) return { art: 'netz' as const };
		if (version !== this.stand.version) return { art: 'veraltet' as const, stand: kopie(this.stand) };
		const d = kopie(dokument);
		// Wie der echte: Lebensmittel zuordnen, mit dem Namen, den es schon hat.
		for (const z of d.schritte.flatMap((s) => s.zutaten))
			if (!z.lebensmittelId) Object.assign(z, { lebensmittelId: crypto.randomUUID(), name: z.name === 'Zwiebel' ? 'Zwiebeln' : z.name });
		this.stand = { version: version + 1, entwurf: this.stand.entwurf && !fertig, dokument: d };
		return { art: 'gesichert' as const, stand: kopie(this.stand) };
	}
	async lesen() {
		return this.netz ? kopie(this.stand) : null;
	}
	async behalten(d: Rezeptdokument) {
		if (this.netz) this.fassungen.push(d);
		return this.netz;
	}
	async hochladen(id: string | null) {
		if (this.netz) this.fotos.push(id);
		return this.netz ? ('gesichert' as const) : ('netz' as const);
	}
	/** Jemand anderes sichert. */
	fremd(wie: (d: Rezeptdokument) => Rezeptdokument) {
		this.stand = { ...this.stand, version: this.stand.version + 1, dokument: wie(kopie(this.stand.dokument)), von: 'Anna' };
	}
}

class Schublade implements Ablage {
	inhalt: Gemerkt | null = null;
	bilder = new Map<string | null, Blob>();
	schreiben(g: Gemerkt) {
		this.inhalt = kopie(g);
	}
	loeschen() {
		this.inhalt = null;
	}
	async foto_schreiben(id: string | null, daten: Blob) {
		this.bilder.set(id, daten);
	}
	async foto_loeschen(id: string | null) {
		this.bilder.delete(id);
	}
	async fotos() {
		return [...this.bilder].map(([id, daten]) => ({ id, daten }));
	}
}

function aufbau(d = dok('Zwiebeln schneiden.', 'Anbraten.', 'Köcheln.')) {
	const server = new Pappserver(d);
	const ablage = new Schublade();
	const gesagt: string[] = [];
	const editor = new RezeptEditor(kopie(server.stand), { leitung: server, ablage, sagen: (t) => gesagt.push(t) });
	return { server, ablage, editor, gesagt };
}

vi.setConfig({ testTimeout: 3000 });
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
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
		const { editor, server, ablage } = aufbau();
		server.dauer = 2000;
		editor.aendern((d) => text(d, 0, 'A'));
		await warten();
		editor.aendern((d) => text(d, 0, 'AB'));
		await warten();
		editor.aendern((d) => text(d, 0, 'ABC'));
		expect(ablage.inhalt).not.toBeNull();
		await warten(10_000);
		expect(server.hoechstens).toBe(1);
		expect(server.stand.dokument.schritte[0].text).toBe('ABC');
		expect(editor.zustand).toBe('gesichert');
		expect(ablage.inhalt).toBeNull();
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
		const { editor, server } = aufbau();
		const echt = server.sichern.bind(server);
		server.sichern = async () => ({ art: 'abgelehnt', fehler: 'So nicht.' }) as never;
		editor.aendern((d) => text(d, 0, 'A'));
		await warten(60_000);
		expect([editor.zustand, editor.fehler]).toEqual(['abgelehnt', 'So nicht.']);
		server.sichern = echt;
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
		expect([server.fassungen, gesagt]).toEqual([[], []]);
	});
	it('zeigt bei demselben Schritt den fremden Stand und behält den eigenen als Fassung', async () => {
		const { editor, server, gesagt } = aufbau();
		server.fremd((d) => text(d, 0, 'Zwiebeln hacken.'));
		editor.aendern((d) => text(d, 0, 'Zwiebeln würfeln.'));
		await warten();
		expect(texte(editor.dok)[0]).toBe('Zwiebeln hacken.');
		expect(texte(server.fassungen[0])[0]).toBe('Zwiebeln würfeln.');
		expect(gesagt).toEqual(['Anna hat gerade dasselbe geändert. Dein Stand liegt unter Fassungen.']);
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

describe('Ohne Netz', () => {
	it('bleibt im Gerät und geht hoch, sobald das Netz da ist', async () => {
		const { editor, server, ablage } = aufbau();
		server.netz = false;
		editor.aendern((d) => text(d, 0, 'A'));
		await warten();
		expect(editor.zustand).toBe('ohne_netz');
		expect(texte(ablage.inhalt!.dokument)[0]).toBe('A');
		server.netz = true;
		await warten(30_000);
		expect(texte(server.stand.dokument)[0]).toBe('A');
		expect([editor.zustand, ablage.inhalt]).toEqual(['gesichert', null]);
	});
	it('holt nach einem Neustart nach und führt dabei zusammen', async () => {
		const { editor, server, ablage } = aufbau();
		server.netz = false;
		editor.aendern((d) => text(d, 0, 'A'));
		await warten();
		editor.schliessen();
		server.netz = true;
		server.fremd((d) => text(d, 1, 'B'));
		const neu = new RezeptEditor(kopie(server.stand), { leitung: server, ablage, gemerkt: ablage.inhalt });
		expect(texte(neu.dok)).toEqual(['A', 'Anbraten.', 'Köcheln.']);
		void neu.sichern();
		await warten();
		expect(texte(server.stand.dokument)).toEqual(['A', 'B', 'Köcheln.']);
		expect(ablage.inhalt).toBeNull();
	});
	it('schickt beim Nachholen nichts, was schon angekommen ist', async () => {
		const { editor, server, ablage } = aufbau();
		editor.aendern((d) => text(d, 0, 'A'));
		editor.merken();
		const gemerkt = kopie(ablage.inhalt!);
		await warten();
		const anfragen = server.anfragen;
		const neu = new RezeptEditor(kopie(server.stand), { leitung: server, ablage, gemerkt });
		const e = neu.aufholen();
		await warten();
		expect(await e).toEqual({ oben: true, neu: false });
		expect(server.anfragen).toBe(anfragen);
	});
	it('sichert ein Foto erst am Schritt, wenn es oben ist', async () => {
		const { editor, server, ablage } = aufbau();
		server.netz = false;
		editor.foto_setzen(editor.dok.schritte[0].id, new Blob(['x']));
		const id = editor.dok.schritte[0].bildId!;
		await warten();
		expect(editor.foto(id)?.zustand).toBe('wartet');
		editor.schliessen();
		server.netz = true;
		const neu = new RezeptEditor(kopie(server.stand), { leitung: server, ablage, gemerkt: ablage.inhalt });
		await neu.fotos_nachholen();
		await warten();
		expect(server.fotos).toEqual([id]);
		expect(server.stand.dokument.schritte[0].bildId).toBe(id);
		expect([ablage.inhalt, ablage.bilder.size]).toEqual([null, 0]);
	});
});

describe('Handgriffe', () => {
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
