/**
 * Aufnehmen am Telefon (lib/aufnahme.svelte.ts, lib/aufnahme_schlange.ts)
 * mit einem Browser aus Pappe gegen den echten Server: wem gehört, was im
 * Gerät liegt, was gilt als angekommen, und zählt jede Handlung einmal?
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Aufnahmeleitung } from '#lib/aufnahme.svelte';
import { leitung_fuer, schlange_fuer, ZU_SPAET } from '#lib/aufnahme_schlange';
import { festhalten, type Bearbeitung } from '#lib/geraet';
import { alle_zutaten } from '#lib/rezept_dokument';
import { nachholen, ungesichert, vergessen } from '#lib/rezept_leitung';
import { db } from '#lib/server/db';
import { benutzer } from '#lib/server/db/schema';
import { aufnahme_beginnen, aufnahme_fertig, aufnahme_verwerfen, aufnahme_vergessen } from '#lib/server/aufnahme';
import { aufnahme_holen } from '#lib/server/aufnahme_weg';
import { dokument_lesen, dokument_sichern, fassung_lesen, fassungen_lesen } from '#lib/server/rezept_dokument';
import { POST as foto_post } from '../src/routes/rezepte/[id]/aufnehmen/foto/+server';
import { GET as stand_get, POST as stand_post } from '../src/routes/rezepte/[id]/aufnehmen/stand/+server';
import { leeren } from './hilfe';

// netz.ts braucht SvelteKit im Browser. Hier zählt nur, was davon die Leitung benutzt.
vi.mock('#lib/netz', () => ({ offline: () => false, am_netz: (f: unknown) => f instanceof TypeError }));
vi.mock('#lib/pfad', () => ({ pfad: (p: string) => p }));

/* --- Ein Browser aus Pappe ------------------------------------------------ */

/** Alles in IndexedDB, Schlüssel samt Namen der Datenbank. */
const laeden = new Map<string, unknown>();
let voll = false;
const bald = <T>(wert: () => T) => {
	const a = { onsuccess: null as null | (() => void), onerror: null as null | (() => void), result: undefined as T, error: null as unknown };
	queueMicrotask(() => {
		try {
			a.result = wert();
		} catch (f) {
			a.error = f;
			return a.onerror?.();
		}
		a.onsuccess?.();
	});
	return a;
};
const datenbank = {
	transaction: () => ({
		objectStore: () => ({
			put: (v: unknown, k: string) =>
				bald(() => {
					if (voll) throw new DOMException('voll', 'QuotaExceededError');
					laeden.set(k, structuredClone(v));
				}),
			get: (k: string) => bald(() => structuredClone(laeden.get(k))),
			delete: (k: string) => bald(() => void laeden.delete(k)),
			getAllKeys: ([von, bis]: [string, string]) => bald(() => [...laeden.keys()].filter((k) => k >= von && k <= bis))
		})
	})
};

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
let netz: boolean;
/** Die nächsten Antworten gehen verloren, die Anfrage kam an. */
let antwort_weg: number;
/** Wer am Server angemeldet ist. null: Die Sitzung ist abgelaufen. */
let angemeldet: string | null;
let statt: ((weg: string) => Response | undefined) | null;
/** Die Ids der Handlungen in der Reihenfolge, in der sie ankamen. */
let gekommen: string[];

async function fetch_pappe(adresse: string, init: RequestInit = {}): Promise<Response> {
	if (!netz) throw new TypeError('fetch failed');
	const url = new URL(adresse, 'http://styr.test');
	const andere = statt?.(url.pathname);
	if (andere) return andere;
	if (angemeldet === null || new Headers(init.headers).get('x-styr-person') !== angemeldet) return json({ fehler: 'Bitte anmelden.' }, 401);
	const [, , id, , was] = url.pathname.split('/');
	const e = { params: { id }, url, request: new Request(url, { ...init, signal: undefined }), locals: { benutzer: { id: angemeldet } } } as any;
	if (init.method === 'POST') gekommen.push(was === 'foto' ? url.searchParams.get('id')! : JSON.parse(String(init.body)).id);
	try {
		const a: Response = await (was === 'foto' ? foto_post(e) : init.method === 'POST' ? stand_post(e) : stand_get(e));
		if (antwort_weg > 0 && init.method === 'POST') {
			antwort_weg--;
			throw new TypeError('fetch failed');
		}
		return a;
	} catch (f) {
		const h = f as { status?: number; body?: unknown };
		if (h.status) return json(h.body, h.status);
		throw f;
	}
}

let anna: string;
let ben: string;
let gesagt: string[];
const sagen = (t: string) => void gesagt.push(t);
beforeEach(async () => {
	await leeren();
	aufnahme_vergessen();
	[anna, ben] = (
		await db
			.insert(benutzer)
			.values(['anna', 'ben'].map((n) => ({ oidcSub: n, benutzername: n, anzeigename: n })))
			.returning()
	).map((b) => b.id);
	[netz, antwort_weg, angemeldet, statt, gekommen, gesagt, voll] = [true, 0, anna, null, [], [], false];
	laeden.clear();
	const s = new Map<string, string>();
	vi.stubGlobal('localStorage', { getItem: (k: string) => s.get(k) ?? null, setItem: (k: string, v: string) => void s.set(k, v), removeItem: (k: string) => void s.delete(k) });
	vi.stubGlobal('indexedDB', { open: () => bald(() => datenbank) });
	vi.stubGlobal('IDBKeyRange', { bound: (von: string, bis: string) => [von, bis] });
	vi.stubGlobal('fetch', fetch_pappe);
});
const offen: (() => void)[] = [];
afterEach(() => {
	for (const zu of offen.splice(0)) zu();
	vi.unstubAllGlobals();
});

/** Eine offene Seite. `schliessen` geht ordentlich, `abstuerzen` nicht. */
async function tab(rezept: string, wer = anna) {
	const b: Bearbeitung = { wer, rezept, id: crypto.randomUUID() };
	const los = festhalten(b);
	const ziele: (string | null)[] = [];
	const a = await aufnahme_holen(rezept);
	if (!a || !('sicht' in a)) throw new Error('keine Aufnahme');
	const l = new Aufnahmeleitung(a.sicht, { leitung: leitung_fuer(b), schlange: schlange_fuer(b), sagen, weiter: (z) => void ziele.push(z) });
	offen.push(() => void ((netz = false), l.schliessen()));
	return {
		b,
		l,
		ziele,
		zutat: (name: string, menge = 1) => l.tun({ art: 'zutat_dazu', name, menge, einheit: 'g' }),
		/** Alles geschickt oder gescheitert. */
		ruhe: () => l.alles_oben(),
		schliessen: async () => {
			const liegt = await l.schliessen();
			los();
			return liegt;
		},
		abstuerzen: () => los()
	};
}
const im_geraet = () => [...laeden.keys()].filter((k) => k.startsWith('styr-aufnahme/'));
const am_server = async (id: string) => alle_zutaten((await dokument_lesen(id))!.dokument).map((z) => z.name);
const neu = () => aufnahme_beginnen({ id: crypto.randomUUID() }, anna);

describe('Wem gehört, was im Gerät liegt?', () => {
	it('ein zweiter Tab schickt nur Eigenes, und wer zugeht, dessen Rest holt der andere nach', async () => {
		const id = await neu();
		const [a, b] = [await tab(id), await tab(id)];
		netz = false;
		a.zutat('Mehl');
		a.zutat('Salz');
		await a.ruhe();
		netz = true;
		b.zutat('Hefe');
		await b.ruhe();
		await nachholen(anna, sagen);
		expect(await am_server(id)).toEqual(['Hefe']);
		netz = false;
		expect(await a.schliessen()).toBe(true);
		expect(im_geraet()).toHaveLength(2);
		netz = true;
		await nachholen(anna, sagen);
		expect(await am_server(id)).toEqual(['Hefe', 'Mehl', 'Salz']);
		expect(im_geraet()).toEqual([]);
	});

	it('ein abgestürzter Tab: der Reihe nach, genau einmal, mit der Zeit von damals', async () => {
		const id = await neu();
		const a = await tab(id);
		a.zutat('Mehl');
		await a.ruhe();
		// Kam an, nur die Antwort nicht, zweimal nacheinander.
		antwort_weg = 2;
		a.l.tun({ art: 'verb', verb: 'Kneten' });
		await a.ruhe();
		netz = false;
		a.zutat('Salz');
		await a.ruhe();
		a.abstuerzen();
		expect(im_geraet()).toHaveLength(2);
		netz = true;
		await Promise.all([nachholen(anna, sagen), nachholen(anna, sagen)]);
		const d = (await dokument_lesen(id))!.dokument;
		expect(d.schritte.map((s) => s.text)).toEqual(['Mehl und Salz kneten.']);
		expect(gekommen).toHaveLength(5);
		expect(im_geraet()).toEqual([]);
	});

	it('meldet sich jemand anderes an, bleibt es liegen, bis die Person zurück ist', async () => {
		const id = await neu();
		const a = await tab(id);
		angemeldet = ben;
		a.zutat('Mehl');
		await a.ruhe();
		expect([a.l.verbindung, a.l.gemerkt]).toEqual(['abgemeldet', true]);
		a.abstuerzen();
		await nachholen(ben, sagen);
		expect([await am_server(id), im_geraet().length]).toEqual([[], 1]);
		expect([await ungesichert(anna), await ungesichert(ben)]).toEqual([true, false]);
		angemeldet = anna;
		await nachholen(anna, sagen);
		expect([await am_server(id), im_geraet()]).toEqual([['Mehl'], []]);
	});

	it('nach dem Abmelden ist alles weg, und eine offene Seite legt nichts mehr ab', async () => {
		const id = await neu();
		const [a, b] = [await tab(id), await tab(id, ben)];
		netz = false;
		a.zutat('Mehl');
		b.zutat('Salz');
		await Promise.all([a.ruhe(), b.ruhe()]);
		await vergessen(anna);
		expect(im_geraet().every((k) => k.startsWith(`styr-aufnahme/${ben}/`))).toBe(true);
		a.zutat('Hefe');
		await a.ruhe();
		expect(im_geraet()).toHaveLength(1);
		expect(a.l.gemerkt).toBe(false);
	});
});

describe('Was gilt als angekommen?', () => {
	it.each([
		['die Anmeldeseite nach einer Umleitung', () => Object.defineProperty(new Response('<html>', { headers: { 'content-type': 'text/html' } }), 'redirected', { value: true }), 'abgemeldet'],
		['401 als JSON', () => json({ fehler: 'Bitte anmelden.' }, 401), 'abgemeldet'],
		['die Seite eines Proxys mit Status 200', () => new Response('<html>', { headers: { 'content-type': 'text/html' } }), 'ohne_netz'],
		['JSON, das keine Aufnahme ist', () => json({ erfolg: true }), 'ohne_netz'],
		['502', () => new Response('Bad Gateway', { status: 502 }), 'ohne_netz']
	])('nicht %s', async (_, antwort, zustand) => {
		const id = await neu();
		const a = await tab(id);
		statt = antwort;
		a.zutat('Mehl');
		expect(await a.ruhe()).toBe(false);
		expect(a.l.verbindung).toBe(zustand);
		expect([im_geraet().length, alle_zutaten(a.l.dokument).length, a.ziele]).toEqual([1, 1, []]);
		statt = null;
		a.l.wieder_da();
		expect(await a.ruhe()).toBe(true);
		expect([a.l.verbindung, await am_server(id), im_geraet()]).toEqual(['da', ['Mehl'], []]);
	});

	it('was der Server nicht nimmt, hält das danach nicht auf', async () => {
		const id = await neu();
		const a = await tab(id);
		a.zutat('Mehl');
		await a.ruhe();
		statt = (weg) => (weg.endsWith('/foto') ? new Response('', { status: 413 }) : undefined);
		await a.l.foto(new Blob(['x'], { type: 'image/jpeg' }));
		a.zutat('Salz');
		expect(await a.ruhe()).toBe(true);
		expect(gesagt).toEqual(['Das ist zu groß.']);
		expect([await am_server(id), a.l.dokument.schritte[0].bildId, im_geraet()]).toEqual([['Mehl', 'Salz'], null, []]);
	});

	it('passt es nicht ins Gerät, steht es auf der Seite und geht trotzdem hoch', async () => {
		const id = await neu();
		const a = await tab(id);
		[netz, voll] = [false, true];
		a.zutat('Mehl');
		await a.ruhe();
		expect(a.l.gemerkt).toBe(false);
		netz = true;
		expect(await a.ruhe()).toBe(true);
		expect(await am_server(id)).toEqual(['Mehl']);
	});
});

describe('Rückgängig', () => {
	it('ohne Netz nimmt es zurück, was hier zuletzt geschah, und nichts von anderen', async () => {
		const id = await neu();
		const [a, b] = [await tab(id), await tab(id, ben)];
		a.zutat('Mehl');
		await a.ruhe();
		// Unterwegs, die Antwort fehlt: Vielleicht ist es schon oben.
		antwort_weg = 2;
		a.zutat('Zucker');
		await a.ruhe();
		a.l.nimm_zurueck();
		expect(alle_zutaten(a.l.dokument).map((z) => z.name)).toEqual(['Mehl']);
		angemeldet = ben;
		b.zutat('Salz');
		await b.ruhe();
		angemeldet = anna;
		await a.ruhe();
		// Ben war schneller: Weder sein Salz noch etwas anderes verschwindet ungefragt.
		expect(await am_server(id)).toEqual(['Mehl', 'Zucker', 'Salz']);
		expect(gesagt).toEqual(['Inzwischen hat sich etwas geändert. Nichts zurückgenommen.']);
	});

	it('was noch nicht unterwegs war, geht gar nicht erst hinaus', async () => {
		const id = await neu();
		const a = await tab(id);
		netz = false;
		a.zutat('Mehl');
		a.zutat('Zucker');
		await a.ruhe();
		a.l.nimm_zurueck();
		netz = true;
		await a.ruhe();
		expect([await am_server(id), gekommen.length, im_geraet()]).toEqual([['Mehl'], 1, []]);
	});
});

describe('Die Aufnahme ist inzwischen zu Ende', () => {
	it('fertig: Was hier noch wartete, liegt samt Foto unter Fassungen', async () => {
		const id = await neu();
		const a = await tab(id);
		a.zutat('Mehl');
		await a.ruhe();
		netz = false;
		a.zutat('Salz');
		await a.l.foto(new Blob(['x'], { type: 'image/jpeg' }));
		await a.ruhe();
		await aufnahme_fertig(id, { titel: 'Brot' });
		netz = true;
		a.l.holen();
		await a.ruhe();
		expect(a.ziele).toEqual([id]);
		expect(gesagt).toEqual([ZU_SPAET]);
		expect(await am_server(id)).toEqual(['Mehl']);
		const [f] = (await fassungen_lesen(id)).filter((x) => x.name === 'Nicht übernommen');
		const d = (await fassung_lesen(id, f.id))!;
		expect(alle_zutaten(d).map((z) => z.name)).toEqual(['Mehl', 'Salz']);
		expect(d.schritte[0].bildId).not.toBeNull();
		expect(im_geraet()).toEqual([]);
	});

	it('verworfen: Es wird gesagt, und nichts bleibt im Gerät liegen', async () => {
		const id = await neu();
		const a = await tab(id);
		a.zutat('Mehl');
		await a.ruhe();
		netz = false;
		a.zutat('Salz');
		await a.ruhe();
		a.abstuerzen();
		await aufnahme_verwerfen(id);
		netz = true;
		await nachholen(anna, sagen);
		expect([gesagt.length, im_geraet()]).toEqual([1, []]);
	});
});

describe('Mit dem Editor am selben Entwurf', () => {
	it('sind Handgriffe ohne Netz und Geschriebenes danach beide da', async () => {
		const id = await neu();
		const a = await tab(id);
		a.l.tun({ art: 'verb', verb: 'Schneiden' });
		await a.ruhe();
		netz = false;
		a.zutat('Zwiebeln', 200);
		await a.ruhe();
		const s = (await dokument_lesen(id))!;
		s.dokument.schritte[0].text = 'Ganz fein schneiden.';
		s.dokument.titel = 'Ragù';
		await dokument_sichern(id, s.dokument, s.version, ben, 'bearbeitet');
		netz = true;
		await a.ruhe();
		expect((await dokument_lesen(id))!.dokument).toMatchObject({ titel: 'Ragù', schritte: [{ text: 'Ganz fein schneiden.', zutaten: [{ name: 'Zwiebeln' }] }] });
		expect(a.l.dokument.titel).toBe('Ragù');
	});
});
