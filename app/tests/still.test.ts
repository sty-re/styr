/**
 * Still nachladen (`lib/still.ts`): Scheitert es, bekommt SvelteKit gar keine
 * Antwort. Mit einer schlechten ersetzte es die ganze Seite, samt dem, was in
 * einem Blatt gerade getippt war.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const page = vi.hoisted(() => ({ state: {}, data: {} as object, url: undefined as URL | undefined }));
const navigating = vi.hoisted(() => ({ to: null as object | null, complete: null as Promise<void> | null }));
vi.mock('$app/navigation', () => ({ goto: async () => undefined }));
vi.mock('$app/state', () => ({ navigating, page }));

/** Was SvelteKit zu sehen bekam. */
let sah: unknown[];
let holt: string;
/*
 * SvelteKit in klein, nach `_invalidate`, `navigate` und `popstate` in dessen client.js (3.5). Was im selben
 * Takt kommt, holt es einmal. Zeigen will es das nur, wenn inzwischen nichts anderes begann. „Fertig“ meldet
 * es in jedem Fall.
 */
let [wechsel, geladen, gezeigt] = [{}, {}, {}];
let takt: Promise<void> | null = null;
const zeigen = () => (page.data = gezeigt = {});
const invalidate = async () => {
	await (takt ||= Promise.resolve());
	if (takt === null) return;
	takt = null;
	const davor = [(geladen = {}), wechsel, gezeigt];
	const a = await window.fetch(new URL(holt, location.href), {}).catch((f: Error) => f.name);
	sah.push(typeof a === 'string' ? a : [a.status, await a.text()]);
	if ([geladen, wechsel, gezeigt].every((x, i) => x === davor[i])) zeigen();
};
/** Ein Schritt im Verlauf, der nur ein Blatt schließt. */
const blatt_zu = () => void (wechsel = geladen = {});
/** Jemand tippt auf eine andere Seite, und sie ist nach so vielen Millisekunden da. Oder sie kommt nicht, und er bleibt, wo er ist. */
const weitertippen = async (ms: number, kommt = true) => {
	const dieser = (wechsel = geladen = navigating.to = {});
	let [fertig, abgebrochen]: [() => void, () => void] = [() => {}, () => {}];
	navigating.complete = new Promise((ja, nein) => ([fertig, abgebrochen] = [ja, () => nein(new Error('navigation aborted'))]));
	navigating.complete.catch(() => {});
	await new Promise((da) => setTimeout(da, ms));
	if (dieser !== wechsel) return abgebrochen();
	[navigating.to, navigating.complete] = [null, null];
	if (!kommt) return abgebrochen();
	zeigen();
	fertig();
};

let antwort: (signal?: AbortSignal | null) => Promise<Response>;
let still: (typeof import('#lib/still'))['still'];
const json = (status: number, inhalt = '{"type":"data"}') => async () => new Response(inhalt, { status, headers: { 'content-type': 'text/sveltekit-data', 'x-sveltekit-version': '7' } });
const vor = (ms: number) => vi.advanceTimersByTimeAsync(ms);
beforeEach(async () => {
	vi.useFakeTimers();
	vi.resetModules();
	vi.stubGlobal('location', new URL('https://app.example.org/zettel/97?von=/liste'));
	vi.stubGlobal('document', new EventTarget());
	vi.stubGlobal('window', { fetch: (_was: unknown, wie?: RequestInit) => antwort(wie?.signal) });
	({ still } = await import('#lib/still'));
	[antwort, sah, holt] = [json(200), [], '/zettel/97/__data.json?von=%2Fliste&x-sveltekit-invalidated=01'];
	[page.url, navigating.to, navigating.complete] = [undefined, null, null];
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

test('gelingt es, bekommt SvelteKit die Antwort wie sonst', async () => {
	expect(await still(invalidate)).toBe(true);
	expect(sah).toEqual([[200, '{"type":"data"}']]);
});

test('liegt ein Blatt mit eigener Adresse darüber, gilt der Schutz der Seite darunter', async () => {
	// Oben steht /zettel/neu, geladen wird weiter /zettel.
	vi.stubGlobal('location', new URL('https://app.example.org/zettel/neu'));
	page.url = new URL('https://app.example.org/zettel');
	[holt, antwort] = ['/zettel/__data.json', json(502)];
	expect(await still(invalidate)).toBe(false);
	// Mit dem 502 hätte SvelteKit die Seite samt Blatt neu geladen.
	expect(sah).toEqual([]);
});

test('bricht jemand ab, bevor SvelteKit fragt, bleibt auch dieser Abruf geschützt: Sonst lüde es bei einem 502 die ganze Seite neu, beim Start immer wieder', async () => {
	const halt = new AbortController();
	antwort = json(502);
	const erstes = still(invalidate, halt.signal);
	// Noch im selben Takt, wie beim Start nach `afterNavigate`.
	halt.abort();
	expect(await erstes).toBe(false);
	await vor(50);
	expect(sah).toEqual([]);
	// Das nächste fragt für sich, und ein Abruf von SvelteKit selbst gehört danach wieder ihm.
	antwort = json(200);
	expect(await still(invalidate)).toBe(true);
	await vor(200);
	await invalidate();
	expect(sah).toEqual([[200, '{"type":"data"}'], [200, '{"type":"data"}']]);
});

test('beginnt gleich danach das nächste, bekommt es die Antwort und nicht das abgebrochene', async () => {
	const halt = new AbortController();
	const erstes = still(invalidate, halt.signal);
	halt.abort();
	const zweites = still(invalidate);
	expect([await erstes, await zweites]).toEqual([false, true]);
});

test('kam das abgebrochene nie zum Fragen, nimmt es dem nächsten nicht die Antwort weg', async () => {
	const halt = new AbortController();
	void still(() => new Promise(() => {}), halt.signal);
	halt.abort();
	let frisch: boolean | undefined;
	void still(invalidate).then((ja) => (frisch = ja));
	await vor(50);
	expect(frisch).toBe(true);
});

describe('Verwirft SvelteKit das Ergebnis', () => {
	const nach_100_ms = () => new Promise<Response>((ja) => setTimeout(() => void json(200)().then(ja), 100));
	const nie = () => new Promise<Response>(() => {});
	/** Beginnt es und sagt, was bisher daraus wurde. */
	const beginnen = (abbruch?: AbortSignal) => {
		const x: { frisch?: boolean } = {};
		void still(invalidate, abbruch).then((frisch) => (x.frisch = frisch));
		return x;
	};
	let davor: object;
	const zu_sehen = () => (page.data === davor ? 'altes' : 'frisches');
	beforeEach(() => {
		davor = page.data;
		antwort = nach_100_ms;
	});

	test('beim Schließen eines Blatts, fragt es noch einmal', async () => {
		const x = beginnen();
		await vor(50);
		blatt_zu();
		await vor(60);
		expect([x.frisch, zu_sehen()]).toEqual([undefined, 'altes']);
		await vor(100);
		expect([x.frisch, zu_sehen(), sah.length]).toEqual([true, 'frisches', 2]);
	});

	test('jedes Mal, gibt es irgendwann auf', async () => {
		antwort = async () => (blatt_zu(), json(200)());
		expect([await still(invalidate), sah.length]).toEqual([true, 3]);
	});

	test('für das nächste, wartet es auf dessen Daten und funkt ihm nicht dazwischen', async () => {
		const erstes = beginnen();
		await vor(60);
		const zweites = beginnen();
		await vor(50);
		// Die erste Antwort ist da, aber noch nichts davon zu sehen. Eine eben abgehakte Zeile käme jetzt zurück.
		expect([erstes.frisch, zu_sehen()]).toEqual([undefined, 'altes']);
		await vor(60);
		expect([erstes.frisch, zweites.frisch, zu_sehen(), sah.length]).toEqual([true, true, 'frisches', 2]);
	});

	test('und wird aus dem nächsten nichts, fragt es selbst noch einmal', async () => {
		const [erstes, halt] = [beginnen(), new AbortController()];
		await vor(60);
		antwort = nie;
		const zweites = beginnen(halt.signal);
		await vor(50);
		antwort = nach_100_ms;
		halt.abort();
		await vor(110);
		expect([erstes.frisch, zweites.frisch, zu_sehen()]).toEqual([true, false, 'frisches']);
	});

	test('und ist der Server weg, sagen es beide', async () => {
		const erstes = beginnen();
		await vor(60);
		antwort = json(502);
		const zweites = beginnen();
		await vor(50);
		expect([erstes.frisch, zweites.frisch, zu_sehen()]).toEqual([false, false, 'altes']);
	});

	test('und hängt das nächste, gilt der eigene Abbruch trotzdem sofort', async () => {
		const halt = new AbortController();
		const erstes = beginnen(halt.signal);
		await vor(60);
		antwort = nie;
		const zweites = beginnen();
		await vor(50);
		halt.abort();
		await vor(1);
		expect([erstes.frisch, zweites.frisch]).toEqual([false, undefined]);
	});

	test('weil jemand weitertippt, fragt es nicht nach der Seite, die er verlässt: Vielleicht gibt es sie nicht mehr', async () => {
		const x = beginnen();
		await vor(50);
		void weitertippen(600);
		await vor(500);
		expect([x.frisch, sah.length]).toEqual([undefined, 1]);
		await vor(110);
		expect([x.frisch, zu_sehen(), sah.length]).toEqual([true, 'frisches', 1]);
	});

	test('und kommt die andere Seite nicht, steht hier danach Frisches', async () => {
		const x = beginnen();
		await vor(50);
		void weitertippen(600, false);
		await vor(500);
		expect([x.frisch, zu_sehen()]).toEqual([undefined, 'altes']);
		await vor(210);
		expect([x.frisch, zu_sehen(), sah.length]).toEqual([true, 'frisches', 2]);
	});

	test('und hängt die andere Seite, wartet es höchstens zehn Sekunden auf sie', async () => {
		const x = beginnen();
		await vor(50);
		void weitertippen(60_000);
		await vor(9900);
		expect(x.frisch).toBeUndefined();
		await vor(300);
		expect([x.frisch, zu_sehen()]).toEqual([true, 'frisches']);
	});

	test('und tippt er noch einmal woandershin, gilt die letzte Seite', async () => {
		const x = beginnen();
		await vor(50);
		void weitertippen(300);
		await vor(100);
		void weitertippen(500);
		await vor(400);
		expect([x.frisch, sah.length]).toEqual([undefined, 1]);
		await vor(110);
		expect([x.frisch, zu_sehen(), sah.length]).toEqual([true, 'frisches', 1]);
	});

	test('und wechselt schon jemand, wenn es beginnt, fragt es erst, wenn er da ist', async () => {
		void weitertippen(300);
		const [x, halt] = [beginnen(), new AbortController()];
		const y = beginnen(halt.signal);
		await vor(290);
		expect([x.frisch, sah.length]).toEqual([undefined, 0]);
		halt.abort();
		await vor(5);
		expect([y.frisch, sah.length]).toEqual([false, 0]);
		await vor(120);
		expect([x.frisch, zu_sehen(), sah.length]).toEqual([true, 'frisches', 1]);
	});

	test('und ist die andere Seite da, ist nichts mehr gescheitert, auch wenn diese Frage noch hängt', async () => {
		antwort = nie;
		const x = beginnen();
		void weitertippen(500);
		await vor(9900);
		expect([x.frisch, zu_sehen()]).toEqual([undefined, 'frisches']);
		await vor(200);
		expect(x.frisch).toBe(true);
	});
});

test('zwei im selben Takt sind beide geschützt', async () => {
	antwort = json(502);
	expect(await Promise.all([still(invalidate), still(invalidate)])).toEqual([false, false]);
	// Sonst bekäme SvelteKit das 502 zu sehen und lüde die ganze Seite neu.
	expect(sah).toEqual([]);
	antwort = json(200);
	expect(await Promise.all([still(invalidate), still(invalidate)])).toEqual([true, true]);
});

describe('Die Seite erfährt es nicht:', () => {
	test.each([
		['der Server ist kaputt', json(502)],
		['eine Anmeldeseite davor', async () => new Response('<h1>Anmelden</h1>', { headers: { 'content-type': 'text/html' } })],
		['kein Netz', async () => Promise.reject(new TypeError('Load failed'))]
	] as [string, () => Promise<Response>][])('%s', async (_was, a) => {
		antwort = a;
		expect(await still(invalidate)).toBe(false);
		await vor(60_000);
		expect(sah).toEqual([]);
		// Beim nächsten Mal geht es wieder.
		antwort = json(200);
		expect(await still(invalidate)).toBe(true);
	});

	/** Eine Antwort in Stücken, nach dem letzten reißt sie ab. */
	const gerissen = (...stuecke: string[]) => {
		let nr = 0;
		const strom = new ReadableStream({ pull: (c) => (nr < stuecke.length ? c.enqueue(new TextEncoder().encode(stuecke[nr++])) : c.error(new TypeError('Load failed'))) });
		return async () => new Response(strom, { headers: { 'content-type': 'text/sveltekit-data', 'x-sveltekit-version': '7' } });
	};
	test('die Antwort reißt in der ersten Zeile ab', async () => {
		antwort = gerissen('{"type":"da', 'ta","nodes":[');
		expect(await still(invalidate)).toBe(false);
		await vor(60_000);
		expect(sah).toEqual([]);
	});

	test('sie reißt danach ab: Was ganz ankam, gilt, die halbe Zeile fehlt einfach', async () => {
		antwort = gerissen('{"type":"data"}\n{"type":"ch', 'unk"');
		expect(await still(invalidate)).toBe(true);
		expect(sah).toEqual([[200, '{"type":"data"}\n']]);
	});

	test('sie bleibt mitten in der ersten Zeile stehen', async () => {
		antwort = async (signal) => new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode('{"halb')), signal!.addEventListener('abort', () => c.error(signal!.reason))) }), { headers: { 'content-type': 'text/sveltekit-data', 'x-sveltekit-version': '7' } });
		let fertig: boolean | undefined;
		void still(invalidate).then((x) => (fertig = x));
		await vor(10_100);
		expect([fertig, sah]).toEqual([false, []]);
	});

	test('sie hängt: Nach zehn Sekunden wartet niemand mehr, und der Abruf ist abgebrochen', async () => {
		let abgebrochen = false;
		antwort = (signal) => new Promise((_ja, nein) => signal!.addEventListener('abort', () => ((abgebrochen = true), nein(signal!.reason))));
		let fertig: boolean | undefined;
		void still(invalidate).then((x) => (fertig = x));
		await vor(9900);
		expect(fertig).toBeUndefined();
		await vor(200);
		expect([fertig, abgebrochen, sah]).toEqual([false, true, []]);
	});

	test('jemand bricht es ab', async () => {
		antwort = () => new Promise(() => {});
		const halt = new AbortController();
		let fertig: boolean | undefined;
		void still(invalidate, halt.signal).then((x) => (fertig = x));
		await vor(50);
		halt.abort();
		await vor(1);
		expect([fertig, vi.getTimerCount()]).toEqual([false, 0]);
	});
});

test('ein klares Nein geht durch: Das Gezeigte gibt es dann nicht mehr', async () => {
	antwort = json(404, '{"message":"weg"}');
	await still(invalidate);
	expect(sah).toEqual([[404, '{"message":"weg"}']]);
});

test('was eine Seite nachreicht, hält den Rest nicht auf', async () => {
	let spaet!: ReadableStreamDefaultController<Uint8Array>;
	let abruf: AbortSignal | null | undefined;
	antwort = async (signal) => ((abruf = signal), new Response(new ReadableStream({ start: (c) => ((spaet = c), c.enqueue(new TextEncoder().encode('{"erst":1}\n'))) }), { headers: { 'content-type': 'text/sveltekit-data', 'x-sveltekit-version': '7' } }));
	const gelesen: string[] = [];
	const wie_kit = async () => {
		const leser = (await window.fetch(new URL(holt, location.href), {})).body!.getReader();
		gelesen.push(new TextDecoder().decode((await leser.read()).value));
		zeigen();
		void leser.read().then((x) => gelesen.push(new TextDecoder().decode(x.value)));
	};
	const halt = new AbortController();
	expect(await still(wie_kit, halt.signal)).toBe(true);
	expect(gelesen).toEqual(['{"erst":1}\n']);
	// Was danach abgebrochen wird, gilt dem nächsten. Hier risse es die Antwort mitten durch.
	halt.abort();
	expect(abruf?.aborted).toBe(false);
	spaet.enqueue(new TextEncoder().encode('da'));
	spaet.enqueue(new TextEncoder().encode('nn\n'));
	await vor(1);
	expect(gelesen).toEqual(['{"erst":1}\n', 'dann\n']);
});

test('rührt andere Abrufe nicht an', async () => {
	holt = '/anderes/__data.json';
	antwort = json(502);
	await still(invalidate);
	expect(sah).toEqual([[502, '{"type":"data"}']]);
});

test('keine Stelle lädt daran vorbei: Ohne Netz ersetzte SvelteKit die Seite, und ein Schlüssel, der nur einmal dasteht, wäre weg', () => {
	const src = new URL('../src/', import.meta.url);
	const dateien = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((d) => /\.(svelte|ts)$/.test(d));
	const von_hand = dateien.filter((d) => /import \{[^}]*\b(invalidate|invalidateAll|refreshAll)\b[^}]*\} from '\$app\/navigation'/.test(readFileSync(new URL(d, src), 'utf8')));
	expect(von_hand.length).toBeGreaterThan(0);
	// Hier geht es geschützt, oder es führt nach einem 401 zur Anmeldung.
	const duerfen = ['nachlesen.ts', 'nachladen.ts', 'aktualisieren.ts', 'netz.ts', 'live.svelte.ts'].map((d) => `lib/${d}`);
	expect(von_hand.filter((d) => !duerfen.includes(d))).toEqual([]);
});
