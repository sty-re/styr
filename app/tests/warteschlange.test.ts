/**
 * Der Postausgang für Haken (`lib/warteschlange.svelte.ts`): erst merken, dann
 * senden. Bis Styr ihn bestätigt, geht keiner verloren.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

type Ergebnis = { art: 'ok'; daten: object } | { art: 'nein'; fehler: string | null; status: number } | { art: 'netz' } | { art: 'abgemeldet' };
const h = vi.hoisted(() => ({ angemeldet: 0, gesendet: [] as Record<string, string>[], optionen: [] as { wer?: string; bleibt?: boolean }[], antwort: (async () => ({ art: 'ok', daten: {} })) as (n: number) => Promise<unknown>, hinweise: [] as string[], geladen: 0, ich: 'anna', ohne_netz: false }));
vi.mock('$app/env', () => ({ browser: true, dev: false, building: false, version: 'test' }));
vi.mock('$app/state', () => ({ page: { get data() { return { benutzer: { id: h.ich } }; } } }));
vi.mock('../src/lib/pfad', () => ({ pfad: (p: string) => p }));
vi.mock('../src/lib/hinweis.svelte', () => ({ hinweis_zeigen: (x: { text: string }) => void h.hinweise.push(x.text) }));
vi.mock('../src/lib/netz', () => ({
	offline: () => h.ohne_netz,
	neu_laden: async () => void h.geladen++,
	zur_anmeldung: () => void h.angemeldet++,
	aktion_rufen: async (_: string, felder: Record<string, string>, o: object) => (h.gesendet.push(felder), h.optionen.push(o), h.antwort(h.gesendet.length))
}));

const speicher = new Map<string, string>();
const gemerkt = () => JSON.parse(speicher.get('styr-warteschlange') ?? '[]') as { id: string; schluessel: string; felder: { ziel: string }; wer?: string }[];
let schlange: typeof import('#lib/warteschlange.svelte');
const laden = async () => (vi.resetModules(), (schlange = await import('#lib/warteschlange.svelte')));
const haken = (id: string, ziel = 'ja') => schlange.senden_oder_merken({ pfad: '/liste', aktion: 'umschalten', id, felder: { ziel } });
const immer = (e: Ergebnis) => async () => e;

beforeEach(async () => {
	speicher.clear();
	Object.assign(h, { angemeldet: 0, gesendet: [], optionen: [], antwort: immer({ art: 'ok', daten: {} }), hinweise: [], geladen: 0, ich: 'anna', ohne_netz: false });
	vi.stubGlobal('localStorage', { getItem: (k: string) => speicher.get(k) ?? null, setItem: (k: string, v: string) => void speicher.set(k, v) });
	await laden();
});
afterEach(() => vi.unstubAllGlobals());

describe('Ein Haken', () => {
	test('steht schon im Gerät, bevor er hinausgeht: Schließt jemand gleich die App, kommt er beim nächsten Mal', async () => {
		let antworten = (_: Ergebnis) => {};
		h.antwort = () => new Promise((ja) => (antworten = ja));
		const unterwegs = haken('butter');
		expect(gemerkt().map((e) => e.id)).toEqual(['butter']);
		await vi.waitFor(() => expect(h.gesendet).toHaveLength(1));
		expect(h.optionen[0]).toMatchObject({ bleibt: true, wer: 'anna' });
		expect(schlange.wartende()).toBe(0);
		antworten({ art: 'ok', daten: {} });
		expect(await unterwegs).toBe(true);
		expect(gemerkt()).toEqual([]);
	});

	test.each([['netz' as const], ['abgemeldet' as const]])('bleibt bei „%s“ liegen und kommt danach an, mit demselben Schlüssel', async (art) => {
		h.antwort = immer({ art });
		expect(await haken('butter')).toBe(true);
		expect(h.hinweise).toEqual(['Ohne Verbindung – wird nachgeholt.']);
		expect([gemerkt().length, schlange.wartende(), schlange.wartet_auf('/liste', 'butter')]).toEqual([1, 1, 'ja']);
		// So lange es eben dauert, nicht nur ein paar Versuche.
		for (let i = 0; i < 8; i++) await schlange.nachsenden();
		expect(gemerkt()).toHaveLength(1);
		await laden();
		h.antwort = immer({ art: 'ok', daten: {} });
		await schlange.nachsenden();
		expect(gemerkt()).toEqual([]);
		expect(h.gesendet.at(-1)!.schluessel).toBe(h.gesendet[0].schluessel);
		expect(h.hinweise.at(-1)).toBe('Ein Haken nachgeholt.');
	});

	test('trifft er auf einen Fehler von Styr, versucht er es noch ein paarmal, aber nicht für immer', async () => {
		h.antwort = immer({ art: 'nein', fehler: null, status: 500 });
		await haken('butter');
		for (let i = 0; i < 3; i++) await schlange.nachsenden();
		expect(gemerkt()).toHaveLength(1);
		await schlange.nachsenden();
		expect(gemerkt()).toEqual([]);
	});

	test('gibt es die Zeile nicht mehr, geht er weg und hält die anderen nicht auf', async () => {
		h.antwort = async (n) => (n === 1 ? { art: 'nein', fehler: null, status: 404 } : { art: 'ok', daten: {} });
		const [erster, zweiter] = await Promise.all([haken('weg'), haken('milch')]);
		expect([erster, zweiter]).toEqual([false, true]);
		expect(gemerkt()).toEqual([]);
	});

	test('sagt Styr, warum es ihn nicht nimmt, steht das da: etwa unter der alten Adresse nach einem Umzug', async () => {
		h.antwort = immer({ art: 'nein', fehler: 'Unter dieser Adresse nimmt Styr nichts an.', status: 403 });
		expect(await haken('butter')).toBe(false);
		h.antwort = immer({ art: 'nein', fehler: null, status: 404 });
		await haken('milch');
		expect(h.hinweise).toEqual(['Unter dieser Adresse nimmt Styr nichts an.', 'Das hat nicht geklappt.']);
	});

	test('auch wenn er erst später hinausgeht. Sonst stünde die Sache ohne ein Wort wieder offen da', async () => {
		h.ohne_netz = true;
		await haken('butter');
		h.ohne_netz = false;
		h.antwort = immer({ art: 'nein', fehler: 'Unter dieser Adresse nimmt Styr nichts an.', status: 403 });
		await schlange.nachsenden();
		expect([gemerkt(), h.hinweise.at(-1)]).toEqual([[], 'Unter dieser Adresse nimmt Styr nichts an.']);
	});

	test('derselbe zweimal: Es zählt der letzte Wunsch, und der erste löscht ihn nicht mit', async () => {
		const antworten: ((e: Ergebnis) => void)[] = [];
		h.antwort = () => new Promise((ja) => antworten.push(ja));
		const a = haken('butter', 'ja');
		await vi.waitFor(() => expect(antworten).toHaveLength(1));
		const b = haken('butter', 'nein');
		expect(gemerkt().map((e) => e.felder.ziel)).toEqual(['nein']);
		antworten[0]({ art: 'ok', daten: {} });
		await vi.waitFor(() => expect(antworten).toHaveLength(2));
		antworten[1]({ art: 'ok', daten: {} });
		await Promise.all([a, b]);
		expect(h.gesendet.map((f) => f.ziel)).toEqual(['ja', 'nein']);
		expect(gemerkt()).toEqual([]);
	});

	test('gehört einer Person: Ist jemand anderes angemeldet, bleibt er liegen und zählt dort nicht', async () => {
		h.antwort = immer({ art: 'netz' });
		await haken('butter');
		h.ich = 'ben';
		h.antwort = immer({ art: 'ok', daten: {} });
		expect(schlange.wartende()).toBe(0);
		await schlange.nachsenden();
		expect([h.gesendet.length, gemerkt().length]).toEqual([1, 1]);
		// Auch nicht, wenn Ben selbst etwas abhakt.
		await haken('milch');
		expect(h.gesendet.map((f) => f.id)).toEqual(['butter', 'milch']);
		expect(gemerkt().map((e) => [e.id, e.wer])).toEqual([['butter', 'anna']]);
	});

	test('gehört einer Person: Die Nächste sieht die Sache noch offen', async () => {
		h.antwort = immer({ art: 'netz' });
		await haken('butter');
		expect(schlange.wartet_auf('/liste', 'butter')).toBe('ja');
		h.ich = 'ben';
		expect(schlange.wartet_auf('/liste', 'butter')).toBeUndefined();
	});

	test('auf der Anmeldeseite geht nichts hinaus, auch keiner, der niemanden nennt: Sonst lüde sie im Kreis', async () => {
		speicher.set('styr-warteschlange', JSON.stringify([{ pfad: '/liste', aktion: 'umschalten', id: 'alt', felder: { ziel: 'ja' } }]));
		(h as { ich?: string }).ich = undefined;
		h.antwort = immer({ art: 'abgemeldet' });
		await laden();
		await schlange.nachsenden();
		expect([h.gesendet.length, h.angemeldet, gemerkt().length]).toEqual([0, 0, 1]);
		h.ich = 'anna';
		h.antwort = immer({ art: 'ok', daten: {} });
		await schlange.nachsenden();
		expect(gemerkt()).toEqual([]);
	});

	test('ist die Anmeldung vorbei, geht es dorthin, und er wartet so lange', async () => {
		h.antwort = immer({ art: 'abgemeldet' });
		await haken('butter');
		expect([h.angemeldet, gemerkt().length]).toEqual([1, 1]);
	});

	test('in zwei Tabs nimmt keiner dem anderen seinen weg', async () => {
		h.antwort = immer({ art: 'netz' });
		await haken('butter');
		const erster = schlange;
		speicher.delete('styr-warteschlange');
		await laden();
		const zweiter = schlange;
		speicher.set('styr-warteschlange', JSON.stringify(erster.warteschlange.eintraege));
		await zweiter.senden_oder_merken({ pfad: '/liste', aktion: 'umschalten', id: 'milch', felder: { ziel: 'ja' } });
		expect(gemerkt().map((e) => e.id)).toEqual(['butter', 'milch']);
		// Und was der eine losgeworden ist, schreibt der andere nicht wieder hinein.
		h.antwort = immer({ art: 'ok', daten: {} });
		await erster.nachsenden();
		expect(gemerkt()).toEqual([]);
		h.antwort = immer({ art: 'netz' });
		await zweiter.senden_oder_merken({ pfad: '/liste', aktion: 'umschalten', id: 'brot', felder: { ziel: 'ja' } });
		expect(gemerkt().map((e) => e.id)).toEqual(['brot']);
	});

	test('aus einer Fassung davor, und nach zwei Wochen in der Schublade', async () => {
		speicher.set('styr-warteschlange', JSON.stringify([{ pfad: '/liste', aktion: 'umschalten', id: 'alt', felder: { ziel: 'ja' } }, { pfad: '/liste', aktion: 'umschalten', id: 'uralt', felder: { ziel: 'ja' }, schluessel: 'x', um: Date.now() - 15 * 86_400_000 }, null, 7]));
		await laden();
		await schlange.nachsenden();
		expect(h.gesendet.map((f) => f.id)).toEqual(['alt']);
		expect(h.gesendet[0].schluessel).toMatch(/^[\w-]{36}$/);
	});

	test('ist der Speicher voll oder verboten, geht er trotzdem hinaus', async () => {
		vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } });
		await laden();
		expect(await haken('butter')).toBe(true);
		expect(h.gesendet).toHaveLength(1);
	});
});
