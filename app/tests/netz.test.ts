/**
 * Abschicken (`lib/netz.ts`): Antwortet statt Styr der Proxy davor, ist nichts
 * „fehlgeschlagen“, sondern die Verbindung weg. Und zweimal getippt ist einmal.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SubmitFunction } from '$app/forms';

const h = vi.hoisted(() => ({ ziele: [] as string[], form: null as object | null, hinweise: [] as string[], geladen: 0, gehalten: 0, neu: 0, rahmen: undefined as { form: object | null; neu_laden: () => Promise<void> } | undefined }));
vi.mock('$app/forms', () => ({ /** Wie SvelteKit: `data` steckt noch einmal verpackt darin. */ deserialize: (t: string) => { const r = JSON.parse(t); if (typeof r?.data === 'string') { const [form, ...w] = JSON.parse(r.data); r.data = Object.fromEntries(Object.entries(form).map(([k, i]) => [k, w[(i as number) - 1]])); } return r; } }));
vi.mock('$app/state', () => ({ page: { get form() { return h.form; } } }));
vi.mock('../src/lib/hinweis.svelte', () => ({ hinweis_zeigen: (x: { text: string }) => void h.hinweise.push(x.text) }));
vi.mock('../src/lib/nachlesen', () => ({ laden: async () => (h.geladen++, true) }));
vi.mock('../src/lib/pfad', () => ({ pfad: (p: string) => p, ohne_basis: (p: string) => p }));
vi.mock('../src/lib/stelle', () => ({ stelle_halten: () => void h.gehalten++ }));

/** Nur in einer Komponente gibt es einen Kontext. */
vi.mock('svelte', async (echt) => ({ ...(await echt<object>()), getContext: () => h.rahmen }));

const { aktion, aktion_rufen, absenden, gescheitert, mit_anzeige, netz_sicher, NEU, zur_anmeldung } = await import('#lib/netz');
const { einstellungs_aktion } = await import('#lib/einstellungen');
const { direkte_origin_setzen, formular_ablehnen } = await import('#lib/server/ingress');
direkte_origin_setzen('https://styr.neu.example.net');

let antwort: (signal?: AbortSignal) => Promise<Response> | Response;
const json = (status: number, inhalt: unknown) => () => new Response(JSON.stringify(inhalt), { status });
const html = (status: number) => () => new Response('<html><title>502 Bad Gateway</title></html>', { status });
beforeEach(() => {
	Object.assign(h, { ziele: [], form: null, hinweise: [], geladen: 0, gehalten: 0, neu: 0, rahmen: undefined });
	vi.stubGlobal('navigator', { onLine: true });
	vi.stubGlobal('location', { reload: () => void h.neu++, assign: (z: string) => void h.ziele.push(z), href: 'http://x/liste', pathname: '/liste', search: '?laden=aldi' });
	vi.stubGlobal('window', { fetch: async () => new Response() });
	const gemerkt = new Map<string, string>();
	vi.stubGlobal('sessionStorage', { getItem: (k: string) => gemerkt.get(k) ?? null, setItem: (k: string, v: string) => void gemerkt.set(k, v) });
	vi.stubGlobal('fetch', async (_: string, { signal }: { signal: AbortSignal }) => antwort(signal));
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('Eine Aktion ohne Formular', () => {
	test.each([
		['Erfolg', json(200, { type: 'success', data: { n: 3 } }), { art: 'ok', daten: { n: 3 } }],
		['ein Satz von Styr', json(400, { type: 'failure', data: { fehler: 'Bitte eine Zahl.' } }), { art: 'nein', fehler: 'Bitte eine Zahl.', status: 400 }],
		['ein Fehler von Styr', json(500, { type: 'error', error: { message: 'x' } }), { art: 'nein', fehler: null, status: 500 }],
		['der Proxy davor', html(502), { art: 'netz' }],
		['das WLAN im Hotel', html(200), { art: 'netz' }],
		['der Proxy davor, der die Adresse nicht kennt', html(404), { art: 'netz' }],
		['Styr ohne JSON', () => new Response('x', { status: 404, headers: { 'x-styr': '1' } }), { art: 'nein', fehler: null, status: 404 }],
		['ein 403, das nicht von Styr kommt', html(403), { art: 'netz' }],
		['nicht mehr angemeldet', json(200, { type: 'redirect', status: 303, location: '/anmelden?weiter=%2Fliste' }), { art: 'abgemeldet' }],
		['jemand anderes angemeldet', json(401, { fehler: 'Hier ist inzwischen jemand anderes angemeldet.' }), { art: 'abgemeldet' }],
		['eine Station, die entfernt wurde', json(200, { type: 'redirect', status: 303, location: '/station/koppeln' }), { art: 'abgemeldet' }],
		['geschehen und weitergeleitet', json(200, { type: 'redirect', status: 303, location: '/rezepte' }), { art: 'ok', daten: {} }]
	])('%s', async (_, a, soll) => {
		antwort = a;
		expect(await aktion_rufen('?/x', {})).toEqual(soll);
	});

	test('reißt die Leitung oder hängt sie, ist es das Netz, und niemand wartet länger als die Frist', async () => {
		antwort = () => Promise.reject(new TypeError('Load failed'));
		expect(await aktion_rufen('?/x', {})).toEqual({ art: 'netz' });
		antwort = (signal) => new Promise((_, nein) => signal!.addEventListener('abort', () => nein(signal!.reason)));
		expect(await aktion_rufen('?/x', {}, { ms: 20 })).toEqual({ art: 'netz' });
	});

	test('sagt unten, was los ist, und holt danach den Stand: Vielleicht ging nur die Antwort verloren', async () => {
		antwort = html(502);
		expect(await absenden('menge', { id: '1' }, '„Butter“')).toBe(false);
		antwort = json(400, { type: 'failure', data: { fehler: 'Das ist zu lang.' } });
		expect(await absenden('menge', { id: '1' }, '„Butter“')).toBe(false);
		expect(h.hinweise).toEqual(['Keine Verbindung – „Butter“ ist unverändert.', 'Das ist zu lang.']);
		expect(h.geladen).toBe(2);
		antwort = json(200, { type: 'redirect', location: '/anmelden' });
		await absenden('menge', { id: '1' });
		// Gleich zur Anmeldung, nicht neu laden: Bei zähem Netz käme sonst wieder die gemerkte Liste.
		expect([h.ziele, h.neu]).toEqual([['/anmelden?weiter=%2Fliste%3Fladen%3Daldi'], 0]);
	});

	test('zur Anmeldung geht es dahin, wohin der Server schickt, sonst mit dem Weg zurück, und nicht im Kreis', async () => {
		antwort = json(200, { type: 'redirect', location: '/station/koppeln' });
		expect(await aktion_rufen('?/scan', {})).toEqual({ art: 'abgemeldet' });
		zur_anmeldung();
		zur_anmeldung();
		expect([h.ziele, h.hinweise]).toEqual([['/station/koppeln'], ['Das hat nicht geklappt.']]);
		vi.useFakeTimers({ now: Date.now() + 60_000 });
		zur_anmeldung();
		expect(h.ziele.at(-1)).toBe('/anmelden?weiter=%2Fliste%3Fladen%3Daldi');
	});

	test('nach der Anmeldung geht es dorthin zurück, wo jemand ist, nicht zur Seite der Aktion', async () => {
		// Ein Haken wartete, inzwischen liest jemand ein Rezept.
		vi.stubGlobal('location', { ...location, pathname: '/rezepte/1', search: '' });
		antwort = json(200, { type: 'redirect', location: '/haus/anmelden?weiter=%2Fliste%3F%2Fumschalten' });
		expect(await aktion_rufen('/liste?/umschalten', {})).toEqual({ art: 'abgemeldet' });
		zur_anmeldung();
		expect(h.ziele).toEqual(['/haus/anmelden?weiter=%2Frezepte%2F1']);
	});

	test('kommt wieder keine Antwort, gilt der Schlüssel von da an noch zwei Minuten', async () => {
		vi.useFakeTimers();
		const gesendet: string[] = [];
		vi.stubGlobal('fetch', async (_: string, { body }: { body: FormData }) => (gesendet.push(String(body.get('schluessel'))), antwort()));
		antwort = html(502);
		const planen = () => absenden('planen', { datum: '2027-02-01' }, '„Lasagne“', '/rezepte/2', { neu: true });
		await planen();
		vi.advanceTimersByTime(100_000);
		// „Noch einmal“ schickt denselben ohne Umweg.
		await aktion_rufen('/rezepte/2?/planen', { datum: '2027-02-01', schluessel: gesendet[0] });
		vi.advanceTimersByTime(100_000);
		await planen();
		expect(new Set(gesendet).size).toBe(1);
		vi.advanceTimersByTime(121_000);
		await planen();
		expect(new Set(gesendet).size).toBe(2);
	});

	test('legt ein Menüpunkt etwas an, geht nach einer verlorenen Antwort derselbe Schlüssel noch einmal mit', async () => {
		const gesendet: string[] = [];
		vi.stubGlobal('fetch', async (_: string, { body }: { body: FormData }) => (gesendet.push(String(body.get('schluessel'))), antwort()));
		antwort = html(502);
		await absenden('planen', { datum: '2027-01-05' }, '„Lasagne“', '/rezepte/1', { neu: true });
		antwort = json(200, { type: 'success', data: {} });
		await absenden('planen', { datum: '2027-01-05' }, '„Lasagne“', '/rezepte/1', { neu: true });
		await absenden('planen', { datum: '2027-01-05' }, '„Lasagne“', '/rezepte/1', { neu: true });
		expect(gesendet[0]).toMatch(/^[\w-]{36}$/);
		expect([gesendet[1] === gesendet[0], gesendet[2] === gesendet[0]]).toEqual([true, false]);
		expect(h.hinweise).toEqual(['Keine Verbindung – „Lasagne“ ist noch nicht eingetragen.']);
	});
});

/** Ein Formular, wie `use:enhance` es sieht. */
function formular(felder: Record<string, string | File>) {
	const formElement = {} as HTMLFormElement;
	const hinaus = () => {
		const formData = new FormData();
		for (const [k, v] of Object.entries(felder)) formData.set(k, v);
		const controller = new AbortController();
		const cancel = vi.fn();
		return { action: new URL('http://x/?/y'), formData, formElement, controller, submitter: null, cancel };
	};
	return { hinaus };
}
const eingang = (result: object) => ({ result, update: vi.fn(async () => {}) }) as never;

describe('Ein Formular', () => {
	test('legt es etwas Neues an, zählt dasselbe zweimal nicht, solange die Antwort fehlt', async () => {
		const senden = netz_sicher('„Eier“', undefined, NEU);
		const { hinaus } = formular({ eingabe: '6 Eier' });
		const erstes = hinaus();
		const zweites = hinaus();
		const danach = await senden(erstes);
		expect(await senden(zweites)).toBeUndefined();
		expect([erstes.cancel.mock.calls.length, zweites.cancel.mock.calls.length, h.gehalten]).toEqual([0, 1, 1]);
		await danach!(eingang({ type: 'success' }));
		const spaeter = hinaus();
		await senden(spaeter);
		expect(spaeter.cancel).not.toHaveBeenCalled();
	});

	test('kam auf etwas Neues keine Antwort, geht derselbe Schlüssel noch einmal mit, aber nur gleich danach', async () => {
		vi.useFakeTimers();
		const senden = netz_sicher('„Mais“', undefined, NEU);
		const { hinaus } = formular({ eingabe: '2 Dosen Mais' });
		const versuch = async (ergebnis: object | null) => {
			const x = hinaus();
			const danach = await senden(x);
			if (ergebnis) await danach!(eingang(ergebnis));
			return x.formData.get('schluessel');
		};
		const kein_netz = { type: 'error', status: 500, error: { netz: true } };
		const erster = await versuch(kein_netz);
		expect(erster).toMatch(/^[\w-]{36}$/);
		expect(await versuch(kein_netz)).toBe(erster);
		expect(await versuch({ type: 'success' })).toBe(erster);
		// Angekommen. Wer es jetzt noch einmal einträgt, meint es so.
		const zweiter = await versuch(kein_netz);
		expect(zweiter).not.toBe(erster);
		vi.advanceTimersByTime(3 * 60_000);
		expect(await versuch(kein_netz)).not.toBe(zweiter);
	});

	test('„Noch einmal“ mit Erfolg erledigt den Schlüssel', async () => {
		const senden = netz_sicher('„Mais“', undefined, NEU);
		const { hinaus } = formular({ eingabe: '3 Dosen Mais' });
		const x = hinaus();
		await (await senden(x))!(eingang({ type: 'error', status: 500, error: { netz: true } }));
		const schluessel = String(x.formData.get('schluessel'));
		antwort = json(200, { type: 'success', data: {} });
		await absenden('hinzufuegen', { eingabe: '3 Dosen Mais', schluessel }, '„Mais“', '/liste');
		const y = hinaus();
		await senden(y);
		expect(y.formData.get('schluessel')).not.toBe(schluessel);
	});

	test('schlichter Erfolg geht ohne `update()`: Es nähme dem Knopf den Fokus', async () => {
		const danach = async (result: object) => {
			const e = { ...(eingang(result) as object), formElement: { reset: vi.fn() } } as unknown as { update: ReturnType<typeof vi.fn>; formElement: { reset: ReturnType<typeof vi.fn> } };
			await (await netz_sicher('x')(formular({ schritt: '1' }).hinaus()))!(e as never);
			return [e.update.mock.calls.length, e.formElement.reset.mock.calls.length];
		};
		expect(await danach({ type: 'success', data: { erfolg: true, laden_gemerkt: null } })).toEqual([0, 1]);
		expect(await danach({ type: 'success', data: { erfolg: true, eingetragen: 0 } })).toEqual([1, 0]);
		expect(await danach({ type: 'failure', status: 400, data: { fehler: 'So nicht.' } })).toEqual([1, 0]);
		// Es steht noch ein Satz von vorhin da, der soll weg.
		h.form = { fehler: 'So nicht.' };
		expect(await danach({ type: 'success', data: { erfolg: true } })).toEqual([1, 0]);
		expect(h.geladen).toBe(3);
	});

	test('wer inzwischen woanders ist, bleibt dort, und was der Server auszusetzen hat, steht unten', async () => {
		const senden = netz_sicher('x');
		const lauf = async (nach: { pathname: string; search: string }, result: object) => {
			vi.stubGlobal('location', { href: 'http://x/essen?woche=1', pathname: '/essen', search: '?woche=1' });
			const danach = await senden(formular({ a: '1' }).hinaus());
			vi.stubGlobal('location', { href: 'http://x', ...nach });
			const update = vi.fn(async () => {});
			await danach!({ result, update, formElement: { reset: () => {} } } as never);
			return update.mock.calls;
		};
		const sagt = { type: 'success', data: { eingetragen: 3 } };
		expect(await lauf({ pathname: '/liste', search: '' }, sagt)).toEqual([]);
		expect(await lauf({ pathname: '/essen', search: '?woche=2' }, sagt)).toEqual([[expect.objectContaining({ navigate: false })]]);
		expect(await lauf({ pathname: '/liste', search: '' }, { type: 'failure', status: 400, data: { fehler: 'Das ist zu lang.' } })).toEqual([]);
		expect(h.hinweise).toEqual(['Das ist zu lang.']);
	});

	test('Plus und Minus dürfen schnell hintereinander kommen', async () => {
		const senden = netz_sicher('„Milch“');
		const { hinaus } = formular({ schritt: '+1' });
		const beide = [hinaus(), hinaus()];
		for (const x of beide) expect(await senden(x)).toBeTypeOf('function');
		expect(beide.every((x) => x.cancel.mock.calls.length === 0)).toBe(true);
	});

	test('hängt die Leitung, scheitert der Abruf nach der Frist wie ohne Netz; ein Foto darf länger brauchen', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', { fetch: () => new Promise(() => {}) });
		vi.resetModules();
		const { netz_sicher } = await import('#lib/netz');
		const abschicken = async (felder: Record<string, string | File>) => {
			const x = formular(felder).hinaus();
			await netz_sicher('x')(x);
			const wie = { ende: 'offen', abgebrochen: () => x.controller.signal.aborted };
			// So ruft es `use:enhance`. Käme ein AbortError zurück, verschwiege SvelteKit ihn, und es stünde nie etwas da.
			void window.fetch('/?/y', { method: 'POST', signal: x.controller.signal }).then(() => (wie.ende = 'da'), (f: Error) => (wie.ende = f.name));
			return wie;
		};
		const klein = await abschicken({ x: '1' });
		const foto = await abschicken({ bild: new File(['x'], 'x.jpg') });
		await vi.advanceTimersByTimeAsync(14_000);
		expect(klein.ende).toBe('offen');
		await vi.advanceTimersByTimeAsync(2000);
		expect([klein.ende, klein.abgebrochen(), foto.ende]).toEqual(['TypeError', true, 'offen']);
	});

	test('kommt die Antwort, bekommt `use:enhance` sie unverändert, und alles andere bleibt unberührt', async () => {
		vi.stubGlobal('window', { fetch: async (_: string, wie?: RequestInit) => new Response(wie?.signal ? '{"type":"success"}' : 'x', { status: 200, headers: { 'x-sveltekit-version': '7' } }) });
		vi.resetModules();
		const { netz_sicher } = await import('#lib/netz');
		const x = formular({ x: '1' }).hinaus();
		await netz_sicher('x')(x);
		const a = await window.fetch('/?/y', { signal: x.controller.signal });
		expect([a.status, a.headers.get('x-sveltekit-version'), await a.text()]).toEqual([200, '7', '{"type":"success"}']);
		expect(await (await window.fetch('/anderes')).text()).toBe('x');
	});

	test('antwortet dem Formular der Proxy, gilt das als fehlende Verbindung, auch mit 404', async () => {
		let antwort = () => new Response('<html>404 page not found</html>', { status: 404 });
		vi.stubGlobal('window', { fetch: async () => antwort() });
		vi.resetModules();
		const { netz_sicher } = await import('#lib/netz');
		const abschicken = async () => {
			const x = formular({ x: '1' }).hinaus();
			await netz_sicher('x')(x);
			return window.fetch('/?/y', { signal: x.controller.signal }).then((a) => a.status, (f: Error) => f.name);
		};
		expect(await abschicken()).toBe('TypeError');
		// Eine Fassung davor kennzeichnet ihre Absagen nicht. Am JSON erkennt man sie trotzdem.
		antwort = () => new Response('{"type":"failure","status":400,"data":"[]"}', { status: 400 });
		expect(await abschicken()).toBe(400);
		antwort = () => new Response('x', { status: 404, headers: { 'x-styr': '1' } });
		expect(await abschicken()).toBe(404);
	});

	test('sagt der Seite, solange es unterwegs ist, und nichts, wenn es nicht hinausging', async () => {
		const zeigen = vi.fn();
		const senden = mit_anzeige(zeigen, netz_sicher('das Essen', undefined, NEU, { ohne_netz: () => zeigen('kein Netz') }));
		const { hinaus } = formular({ datum: '2027-01-05' });
		const danach = await senden(hinaus());
		const zweites = hinaus();
		expect(await senden(zweites)).toBeUndefined();
		expect(zweites.cancel).toHaveBeenCalled();
		await danach!(eingang({ type: 'error', status: 500, error: { netz: true } }));
		expect(zeigen.mock.calls).toEqual([[true], [false], ['kein Netz']]);
		expect(h.hinweise).toEqual([]);
	});

	test('`vorher` nimmt heraus, was niemand geändert hat', async () => {
		const x = formular({ ort: 'kueche', kategorie: 'obst' }).hinaus();
		await netz_sicher('x', undefined, undefined, { vorher: (d) => d.delete('ort') })(x);
		expect([...x.formData.keys()]).toEqual(['kategorie']);
	});

	test('ein Fehler ersetzt nie die Seite', () => {
		// SvelteKit 3.2 nennt den Status in `error`, das Ergebnis selbst hat keinen.
		const e = (status: number, netz = false) => ({ type: 'error', error: { message: 'x', status, netz } }) as never;
		expect(gescheitert(e(500), '„Butter“')).toBe(true);
		expect(gescheitert(e(500, true), '„Butter“')).toBe(true);
		expect(gescheitert(e(403))).toBe(true);
		expect(h.hinweise).toEqual(['Das hat nicht geklappt.', 'Keine Verbindung – „Butter“ ist unverändert.', 'Das hat nicht geklappt.']);
		expect(gescheitert({ type: 'failure', status: 400 } as never)).toBe(false);
		expect(gescheitert(e(401))).toBe(true);
		expect(h.ziele).toEqual(['/anmelden?weiter=%2Fliste%3Fladen%3Daldi']);
	});
});

describe('Unter der alten Adresse, nach einem Umzug', () => {
	/** Wie der Server ablehnt (server/ingress.ts › formular_ablehnen). */
	const abgelehnt = formular_ablehnen(new Request('http://nas.local/liste?/x', { method: 'POST', headers: { origin: 'http://nas.local', 'x-sveltekit-action': 'true', accept: 'application/json' } }), '/liste', '');
	const DORT = 'Unter dieser Adresse nimmt Styr nichts an. Öffne https://styr.neu.example.net.';
	const fehlschlag = { type: 'failure', status: 403, data: { fehler: DORT } };
	const danach = async (f: SubmitFunction, result: object) => {
		const weiter = (await f({ controller: new AbortController(), formData: new FormData(), formElement: {}, action: new URL('http://nas.local/liste?/x') } as never)) as (e: never) => Promise<void>;
		await weiter({ result, update: async () => void (h.form = result), formElement: {} } as never);
	};
	beforeEach(() => {
		vi.stubGlobal('location', { origin: 'http://nas.local', href: 'http://nas.local/liste', pathname: '/liste', search: '', assign: (z: string) => void h.ziele.push(z) });
		antwort = () => abgelehnt.clone();
	});

	test('steht der Satz des Servers überall, wo auch andere Fehler stehen', async () => {
		expect(await aktion_rufen('/x', {})).toEqual({ art: 'nein', fehler: DORT, status: 403 });
		expect(await aktion('/x', {})).toEqual({ ok: false, fehler: DORT, netz: false });
		expect(await absenden('abhaken', {})).toBe(false);
		expect(h.hinweise).toEqual([DORT]);
	});

	test('auch nach einem Formular. Die Seite bleibt stehen, samt dem Getippten', async () => {
		let nachher = 0;
		await danach(netz_sicher('„Milch“', async () => void nachher++), fehlschlag);
		expect([h.hinweise, nachher, h.form]).toEqual([[DORT], 0, null]);
	});

	test('auch in den Einstellungen, auf der Seite und im Blatt: Nicht jede Seite hat dort Platz für einen Satz', async () => {
		for (const rahmen of [undefined, { form: null, neu_laden: async () => undefined }]) {
			Object.assign(h, { rahmen, hinweise: [] });
			let zurueck = 0;
			await danach(einstellungs_aktion('der Schalter', () => zurueck++), fehlschlag);
			expect([h.hinweise, zurueck, h.rahmen?.form ?? null, h.form]).toEqual([[DORT], 1, null, null]);
		}
	});
	test('anderes steht in den Einstellungen im Blatt oben, neben einem Schalter unten', async () => {
		h.rahmen = { form: null, neu_laden: async () => undefined };
		const fehler = (status: number) => ({ type: 'error', error: { message: 'x', status } });
		await danach(einstellungs_aktion(), { type: 'failure', status: 400, data: { fehler: 'Bitte eine Uhrzeit.' } });
		expect(h.rahmen.form).toEqual({ fehler: 'Bitte eine Uhrzeit.' });
		await danach(einstellungs_aktion(), fehler(500));
		expect(h.rahmen.form).toEqual({ fehler: 'Das hat nicht geklappt. Bitte noch einmal.' });
		expect(h.hinweise).toEqual([]);
		h.rahmen.form = null;
		let zurueck = 0;
		for (const r of [fehlschlag, fehler(500)]) await danach(einstellungs_aktion('der Schalter', () => zurueck++, true), r);
		expect([h.hinweise, zurueck, h.rahmen.form]).toEqual([[DORT, 'Das hat nicht geklappt.'], 2, null]);
		// Ist die Sitzung vorbei, geht es auch von dort zur Anmeldung.
		await danach(einstellungs_aktion(), fehler(401));
		expect(h.ziele).toEqual(['/anmelden?weiter=%2Fliste']);
	});
});

describe('Vor der Anmeldung', () => {
	const lesen = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
	test('steht der Hinweis auch da: Sonst sagt dort niemand, dass keine Antwort kam', () => {
		const vorlage = lesen('routes/+layout.svelte').split('</script>').at(-1)!;
		const davor = vorlage.slice(0, vorlage.indexOf('<Hinweis />'));
		expect(vorlage).toContain('<Hinweis />');
		expect((davor.match(/\{#if /g) ?? []).length).toBe((davor.match(/\{\/if\}/g) ?? []).length);
	});
	test.each(['routes/anmelden/+page.svelte', 'routes/passwort/[token]/+page.svelte', 'routes/station/koppeln/+page.svelte', 'lib/components/Kontoformular.svelte'])('wartet %s nicht ewig', (p) => {
		expect(lesen(p)).toMatch(/use:enhance=\{\((\w+)\) => \{\s*sendet = true;\s*befristen\(\1\);/);
	});
});
