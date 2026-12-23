/**
 * Leitung und Ablage des Rezepteditors (lib/rezept_leitung.ts) mit einem
 * Browser aus Pappe: wem gehört, was im Gerät liegt, und wann gilt es als
 * gesichert?
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RezeptEditor, SICHERN_NACH_MS } from '#lib/rezept_editor.svelte';
import { schritt_aendern } from '#lib/rezept_bearbeiten';
import { neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { ablage_fuer, festhalten, leitung_fuer, nachholen, ungesichert, vergessen, type Bearbeitung } from '#lib/rezept_leitung';
import { Pappserver, kopie } from './editor_hilfe';

// netz.ts braucht SvelteKit im Browser. Hier zählt nur, was davon die Leitung benutzt.
vi.mock('#lib/netz', () => ({ offline: () => false, am_netz: (f: unknown) => f instanceof TypeError }));
vi.mock('#lib/pfad', () => ({ pfad: (p: string) => p }));

/* --- Ein Browser aus Pappe ------------------------------------------------ */

function speicher() {
	const s = {} as Record<string, string>;
	const dazu = (name: string, value: unknown) => Object.defineProperty(s, name, { value, enumerable: false });
	dazu('getItem', (k: string) => (Object.keys(s).includes(k) ? s[k] : null));
	dazu('setItem', (k: string, v: string) => void (s[k] = String(v)));
	dazu('removeItem', (k: string) => void delete s[k]);
	return s as unknown as Storage;
}

const bilder = new Map<string, unknown>();
const bald = <T>(wert: () => T) => {
	const a = { onsuccess: null as null | (() => void), result: undefined as T };
	queueMicrotask(() => {
		a.result = wert();
		a.onsuccess?.();
	});
	return a;
};
const datenbank = {
	transaction: () => ({
		objectStore: () => ({
			put: (v: unknown, k: string) => bald(() => void bilder.set(k, v)),
			get: (k: string) => bald(() => bilder.get(k)),
			delete: (k: string) => bald(() => void bilder.delete(k)),
			getAllKeys: ([von, bis]: [string, string]) => bald(() => [...bilder.keys()].filter((k) => k >= von && k <= bis))
		})
	})
};

const REZEPT = crypto.randomUUID();
const dok = (text = 'A'): Rezeptdokument => ({ ...neues_dokument('Suppe'), schritte: [neuer_schritt({ text })] });
let server: Pappserver;
/** Wer am Server angemeldet ist. null: Die Sitzung ist abgelaufen. */
let angemeldet: string | null;
/** Statt des Servers antwortet dies. */
let statt: (() => Response) | null;
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });

async function fetch_pappe(adresse: string, init: RequestInit = {}): Promise<Response> {
	if (!server.netz) throw new TypeError('fetch failed');
	if (statt) return statt();
	const wer = new Headers(init.headers).get('x-styr-person');
	if (angemeldet === null || wer !== angemeldet) return json({ fehler: 'Bitte anmelden.' }, 401);
	const weg = new URL(adresse, 'http://styr.test').pathname.split('/').at(-1);
	if (weg === 'dokument') {
		if (init.method !== 'PUT') return json(server.stand);
		const n = JSON.parse(String(init.body));
		const a = server.annehmen(n.version, n.dokument, n.fertig === true, wer);
		return json(a.stand, a.art === 'veraltet' ? 409 : 200);
	}
	if (weg === 'fassungen') {
		const n = JSON.parse(String(init.body));
		server.fassungen.set(n.id, n.dokument);
	} else server.fotos.push(new URL(adresse, 'http://styr.test').searchParams.get('id'));
	return json({ erfolg: true });
}

let gesagt: string[];
const sagen = (t: string) => void gesagt.push(t);
beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
	[server, angemeldet, statt, gesagt] = [new Pappserver(dok()), 'anna', null, []];
	bilder.clear();
	vi.stubGlobal('localStorage', speicher());
	vi.stubGlobal('indexedDB', { open: () => bald(() => datenbank) });
	vi.stubGlobal('IDBKeyRange', { bound: (von: string, bis: string) => [von, bis] });
	vi.stubGlobal('fetch', fetch_pappe);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
const warten = (ms = SICHERN_NACH_MS + 50) => vi.advanceTimersByTimeAsync(ms);

function tab(wer = 'anna') {
	const b: Bearbeitung = { wer, rezept: REZEPT, id: crypto.randomUUID() };
	const los = festhalten(b);
	const editor = new RezeptEditor(kopie(server.stand), { leitung: leitung_fuer(REZEPT, wer), ablage: ablage_fuer(b), sagen });
	const zu = () => {
		editor.schliessen();
		los();
	};
	return { b, editor, zu, tippen: (text: string) => editor.aendern((d) => schritt_aendern(d, d.schritte[0].id, { text })) };
}
const im_geraet = () => Object.keys(localStorage).filter((k) => k.startsWith('styr-editor/'));

describe('Was gilt als gesichert?', () => {
	it.each([
		['die Anmeldeseite nach einer Umleitung', () => Object.defineProperty(new Response('<html>', { headers: { 'content-type': 'text/html' } }), 'redirected', { value: true }), 'abgemeldet'],
		['401', () => json({ fehler: 'Bitte anmelden.' }, 401), 'abgemeldet'],
		['die Seite eines Proxys mit Status 200', () => new Response('<html>', { headers: { 'content-type': 'text/html' } }), 'ohne_netz'],
		['JSON, das kein Rezept ist', () => json({ erfolg: true }), 'ohne_netz']
	])('nicht %s', async (_, antwort, zustand) => {
		const t = tab();
		statt = antwort;
		t.tippen('Wichtig');
		await warten();
		expect(t.editor.zustand).toBe(zustand);
		expect(localStorage.getItem(im_geraet()[0])).toContain('Wichtig');
		// Wieder angemeldet, geht genau das hoch.
		statt = null;
		void t.editor.wieder_da();
		await warten();
		expect([server.stand.dokument.schritte[0].text, im_geraet()]).toEqual(['Wichtig', []]);
		t.zu();
	});
});

describe('Wem gehört, was im Gerät liegt?', () => {
	it('ein zweiter Tab fasst den Stand des ersten nicht an', async () => {
		const [a, b] = [tab(), tab()];
		server.netz = false;
		a.tippen('Aus dem ersten Tab');
		await warten();
		server.netz = true;
		b.editor.aendern((d) => ({ ...d, titel: 'Eintopf' }));
		await warten(100);
		b.zu();
		// Der erste Tab ist noch offen: Nachholen lässt ihn in Ruhe.
		await nachholen('anna', sagen);
		expect(im_geraet().some((k) => k.endsWith(a.b.id))).toBe(true);
		a.zu();
		void nachholen('anna', sagen);
		await warten(5000);
		expect(server.stand.dokument).toMatchObject({ titel: 'Eintopf', schritte: [{ text: 'Aus dem ersten Tab' }] });
		expect(im_geraet()).toEqual([]);
	});
	it('nach einem Personenwechsel landet nichts im anderen Konto, auch kein Foto', async () => {
		const a = tab();
		server.netz = false;
		a.tippen('Von Anna');
		a.editor.foto_setzen(a.editor.dok.schritte[0].id, new Blob(['x'], { type: 'image/jpeg' }));
		await warten();
		a.zu();
		[server.netz, angemeldet] = [true, 'ben'];
		void nachholen('ben', sagen);
		await warten(5000);
		// Auch ein Tab, der noch für Anna offen war, bekommt nichts los.
		void nachholen('anna', sagen);
		await warten(5000);
		expect([server.stand.version, server.fotos]).toEqual([1, []]);
		angemeldet = 'anna';
		void nachholen('anna', sagen);
		await warten(5000);
		expect(server.stand.dokument.schritte[0]).toMatchObject({ text: 'Von Anna', bildId: server.fotos[0] });
		expect([server.fotos.length, bilder.size, im_geraet()]).toEqual([1, 0, []]);
	});
	it('Abmelden sagt, dass noch etwas da ist, und löscht nur das eigene', async () => {
		const [a, b] = [tab('anna'), tab('ben')];
		server.netz = false;
		for (const t of [a, b]) {
			t.tippen('Geheim');
			t.editor.foto_setzen(t.editor.dok.schritte[0].id, new Blob(['x']));
		}
		await warten();
		expect(await ungesichert('anna')).toBe(true);
		await vergessen('anna');
		// Der Tab ist noch offen und tippt weiter. Im Gerät bleibt davon nichts.
		a.tippen('Noch geheimer');
		await warten();
		expect(a.editor.gemerkt).toBe(false);
		expect(await ungesichert('anna')).toBe(false);
		expect(im_geraet()).toEqual([`styr-editor/ben/${REZEPT}/${b.b.id}`]);
		expect([...bilder.keys()].every((k) => k.includes('/ben/'))).toBe(true);
		a.zu();
		b.zu();
	});
});
