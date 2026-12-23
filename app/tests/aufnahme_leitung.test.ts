/**
 * Aufnehmen am Telefon (lib/aufnahme.svelte.ts, lib/aufnahme_schlange.ts)
 * in einem Browser aus Pappe gegen den echten Server: wem gehört, was im
 * Gerät liegt, was gilt als angekommen, und zählt jede Handlung einmal?
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { readFileSync, readdirSync } from 'node:fs';
import type { Handlung } from '#lib/aufnahme';
import { gesprochenes_deuten } from '#lib/gesprochen_deuten';
import { Aufnahmeleitung } from '#lib/aufnahme.svelte';
import { ZU_SPAET, type Handlungen } from '#lib/aufnahme_schlange';
import type { Datensatz } from '#lib/rezept_ablage';
import { RezeptEditor } from '#lib/rezept_editor.svelte';
import { schritt_aendern } from '#lib/rezept_bearbeiten';
import { alle_zutaten, neue_zutat, neuer_schritt, neues_dokument } from '#lib/rezept_dokument';
import { db } from '#lib/server/db';
import { aufnahmeHandlung, benutzer } from '#lib/server/db/schema';
import { aufnahme_beginnen, aufnahme_fertig, aufnahme_handeln, aufnahme_verwerfen, aufnahme_zurueck, aufnahme_vergessen } from '#lib/server/aufnahme';
import { aufnahme_holen } from '#lib/server/aufnahme_weg';
import { dokument_lesen, dokument_sichern, fassung_lesen, fassungen_lesen, rezept_anlegen, rezept_loeschen } from '#lib/server/rezept_dokument';
import { POST as foto_post } from '../src/routes/rezepte/[id]/aufnehmen/foto/+server';
import { GET as stand_get, POST as stand_post } from '../src/routes/rezepte/[id]/aufnehmen/stand/+server';
import { GET as dokument_get, PUT as dokument_put } from '../src/routes/rezepte/[id]/dokument/+server';
import { POST as fassung_post } from '../src/routes/rezepte/[id]/fassungen/+server';
import { POST as neu_post } from '../src/routes/rezepte/neu/+server';
import { POST as schrittbild_post } from '../src/routes/rezepte/[id]/schrittbild/+server';
import { Bereich, Tab, geraet, seite_html, type Annahme, type Geraet } from './browser_pappe';
import { leeren } from './hilfe';

// netz.ts braucht SvelteKit im Browser. Hier zählt nur, was davon die Leitung benutzt.
vi.mock('#lib/netz', () => ({ offline: () => false, am_netz: (f: unknown) => f instanceof TypeError }));
vi.mock('#lib/pfad', () => ({ pfad: (p: string) => p }));

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });

/** Die Wege von Styr selbst, mit dem Kennzeichen aus hooks.server.ts. */
class Styr implements Annahme {
	/** Die Ids der Handlungen in der Reihenfolge, in der sie ankamen. */
	gekommen: string[] = [];
	async annehmen(weg: string, init: RequestInit, wer: string): Promise<Response> {
		const url = new URL(weg, 'http://styr.test');
		const [, , id, ...rest] = url.pathname.split('/');
		const was = rest.join('/');
		const e = { params: { id }, url, request: new Request(url, { ...init, signal: undefined }), locals: { benutzer: { id: wer } } } as any;
		const gelesen = (init.method ?? 'GET') === 'GET';
		if (was === 'aufnehmen/foto') this.gekommen.push(url.searchParams.get('id')!);
		if (was === 'aufnehmen/stand' && !gelesen) this.gekommen.push(JSON.parse(String(init.body)).id);
		const wege: Record<string, (e: any) => any> = {
			'aufnehmen/foto': foto_post,
			'aufnehmen/stand': gelesen ? stand_get : stand_post,
			dokument: gelesen ? dokument_get : dokument_put,
			fassungen: fassung_post,
			schrittbild: schrittbild_post
		};
		if (id === 'neu') wege[''] = neu_post;
		let a: Response;
		try {
			a = await wege[was](e);
		} catch (f) {
			const h = f as { status?: number; body?: unknown };
			if (!h.status) throw f;
			a = json(h.body, h.status);
		}
		a.headers.set('x-styr', '1');
		return a;
	}
}

let anna: string;
let ben: string;
let styr: Styr;
let g: Geraet<Styr>;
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
	styr = new Styr();
	g = geraet(styr, { angemeldet: anna });
	gesagt = [];
	vi.stubGlobal('IDBKeyRange', Bereich);
});
const offen: (() => void)[] = [];
afterEach(() => {
	for (const zu of offen.splice(0)) zu();
	vi.unstubAllGlobals();
});

/** Eine offene Seite. `schliessen` geht ordentlich, `abstuerzen` nicht. */
async function seite(rezept: string, wer = anna, tab = new Tab(g)) {
	const b = { wer, rezept, id: crypto.randomUUID() };
	const ziele: (string | null)[] = [];
	const a = await aufnahme_holen(rezept);
	if (!a || !('sicht' in a)) throw new Error('keine Aufnahme');
	const l = new Aufnahmeleitung(a.sicht, { wege: tab.seite.aufnahmewege_fuer(b), ablage: tab.seite.ablage_fuer<Handlungen>(b), sagen, weiter: (z) => void ziele.push(z) });
	const los = tab.seite.festhalten(b, () => l.neu_ablegen());
	tab.seite.bei_abmeldung(wer, () => l.beenden());
	offen.push(() => void ((tab.netz = false), l.schliessen()));
	return {
		b,
		l,
		tab,
		ziele,
		zutat: (name: string, menge = 1) => l.tun({ art: 'zutat_dazu', name, menge, einheit: 'g' }),
		/** Alles geschickt oder gescheitert. */
		ruhe: () => l.alles_oben(),
		nachholen: () => tab.seite.nachholen(wer, sagen),
		schliessen: async () => {
			const liegt = await l.schliessen();
			los();
			return liegt;
		}
	};
}
const im_geraet = () => g.db.alles<Datensatz<Handlungen>>('bearbeitungen');
const wartend = () => im_geraet().flatMap((d) => d.stand.handlungen);
const am_server = async (id: string) => alle_zutaten((await dokument_lesen(id))!.dokument).map((z) => z.name);
const neu = () => aufnahme_beginnen({ id: crypto.randomUUID() }, anna);
const foto = () => new Blob(['x'], { type: 'image/jpeg' });

describe('Wem gehört, was im Gerät liegt?', () => {
	it('ein zweiter Tab schickt nur Eigenes, und wer zugeht, dessen Rest holt der andere nach', async () => {
		const id = await neu();
		const [a, b] = [await seite(id), await seite(id)];
		a.tab.netz = false;
		a.zutat('Mehl');
		a.zutat('Salz');
		await a.ruhe();
		b.zutat('Hefe');
		await b.ruhe();
		await b.nachholen();
		expect(await am_server(id)).toEqual(['Hefe']);
		expect(await a.schliessen()).toBe(true);
		expect(wartend()).toHaveLength(2);
		await b.nachholen();
		expect(await am_server(id)).toEqual(['Hefe', 'Mehl', 'Salz']);
		expect(im_geraet()).toEqual([]);
	});

	it('ein abgestürzter Tab: der Reihe nach, genau einmal, samt Foto', async () => {
		const id = await neu();
		const [a, b] = [await seite(id), await seite(id)];
		a.zutat('Mehl');
		await a.ruhe();
		// Kam an, nur die Antwort nicht.
		a.tab.antwort_weg = true;
		a.l.tun({ art: 'verb', verb: 'Kneten' });
		await a.ruhe();
		a.tab.netz = false;
		a.zutat('Salz');
		await a.l.foto(foto());
		await a.ruhe();
		a.tab.abstuerzen();
		expect(wartend()).toHaveLength(3);
		expect(g.db.alles('fotos')).toHaveLength(1);
		await Promise.all([b.nachholen(), b.nachholen()]);
		const { schritte } = (await dokument_lesen(id))!.dokument;
		expect(schritte.map((s) => s.text)).toEqual(['Mehl und Salz kneten.']);
		expect(schritte[0].bildId).not.toBeNull();
		expect([im_geraet(), g.db.alles('fotos')]).toEqual([[], []]);
	});

	it('meldet sich jemand anderes an, bleibt es liegen, bis die Person zurück ist', async () => {
		const id = await neu();
		const a = await seite(id);
		g.angemeldet = ben;
		a.zutat('Mehl');
		await a.ruhe();
		expect([a.l.verbindung, a.l.ablage_geht]).toEqual(['abgemeldet', true]);
		a.tab.abstuerzen();
		const b = await seite(id, ben);
		await b.nachholen();
		expect([await am_server(id), wartend().length]).toEqual([[], 1]);
		expect([await b.tab.seite.ungesichert(anna), await b.tab.seite.ungesichert(ben)]).toEqual([true, false]);
		g.angemeldet = anna;
		await b.tab.seite.nachholen(anna, sagen);
		expect([await am_server(id), im_geraet()]).toEqual([['Mehl'], []]);
	});

	it('nach dem Abmelden ist alles weg, und eine offene Seite legt nichts mehr ab', async () => {
		const id = await neu();
		const [a, b] = [await seite(id), await seite(id, ben)];
		a.tab.netz = b.tab.netz = false;
		a.zutat('Mehl');
		b.zutat('Salz');
		await Promise.all([a.ruhe(), b.ruhe()]);
		expect(await b.tab.seite.vergessen(anna)).toBe(true);
		a.zutat('Hefe');
		await a.ruhe();
		expect(im_geraet().map((d) => d.wer)).toEqual([ben]);
		expect([a.l.verbindung, a.l.wartet]).toEqual(['beendet', []]);
	});

	it('Abmelden beendet die Aufnahme auch in einem anderen Tab, eine abgelaufene Sitzung nicht', async () => {
		const id = await neu();
		const [a, b] = [await seite(id), await seite(id)];
		g.angemeldet = null;
		a.l.holen();
		await a.ruhe();
		expect(a.l.verbindung).toBe('abgemeldet');
		await b.tab.seite.vergessen(anna);
		expect(a.l.verbindung).toBe('beendet');
		// Auch wenn sich dieselbe Person wieder anmeldet, tut die alte Seite nichts mehr.
		g.angemeldet = anna;
		a.zutat('Mehl');
		await a.ruhe();
		expect([await am_server(id), im_geraet()]).toEqual([[], []]);
	});

	it('ohne Web Locks geht nichts von selbst hoch, es steht in Aufnahme und Editor zur Wahl', async () => {
		g = geraet(styr, { mit_locks: false, angemeldet: anna });
		const id = await neu();
		const a = await seite(id);
		a.tab.netz = false;
		a.zutat('Mehl');
		await a.ruhe();
		a.tab.abstuerzen();
		const b = await seite(id);
		await b.nachholen();
		expect(await am_server(id)).toEqual([]);
		const [angebot] = await b.tab.seite.angebote(anna, id, true);
		expect(await b.tab.seite.angebote(anna, id)).toEqual([angebot]);
		b.tab.netz = false;
		expect(await b.tab.seite.uebernehmen(angebot, null)).toBe('netz');
		b.tab.netz = true;
		const [jetzt] = await b.tab.seite.angebote(anna, id, true);
		expect(await b.tab.seite.uebernehmen(angebot, null)).toBe('weg');
		// Zwei Tabs greifen zu: Es zählt einmal.
		const c = await seite(id);
		await Promise.all([b, c].map((x) => x.tab.seite.uebernehmen(jetzt, null)));
		expect([await am_server(id), im_geraet()]).toEqual([['Mehl'], []]);
	});
});

describe('Was gilt als angekommen?', () => {
	it.each([
		['die Anmeldeseite nach einer Umleitung', () => Object.defineProperty(seite_html(), 'redirected', { value: true }), 'abgemeldet'],
		['401 als JSON', () => json({ fehler: 'Bitte anmelden.' }, 401), 'abgemeldet'],
		['die Seite eines Proxys mit Status 200', () => seite_html(), 'ohne_netz'],
		['eine Aufnahme ohne das Kennzeichen von Styr', () => json({ ende: null }), 'ohne_netz'],
		['ein 404 von irgendwem', () => json({ fehler: 'Not found' }, 404), 'ohne_netz'],
		['502', () => seite_html(502), 'ohne_netz']
	])('nicht %s', async (_, antwort, zustand) => {
		const id = await neu();
		const a = await seite(id);
		a.tab.statt = antwort;
		a.zutat('Mehl');
		expect(await a.ruhe()).toBe(false);
		expect(a.l.verbindung).toBe(zustand);
		expect([wartend().length, alle_zutaten(a.l.dokument).length, a.ziele]).toEqual([1, 1, []]);
		a.tab.statt = null;
		a.l.wieder_da();
		expect(await a.ruhe()).toBe(true);
		expect([a.l.verbindung, await am_server(id), im_geraet()]).toEqual(['gesichert', ['Mehl'], []]);
	});

	it('was der Server nicht nimmt, hält das danach nicht auf', async () => {
		const id = await neu();
		const a = await seite(id);
		a.zutat('Mehl');
		await a.ruhe();
		a.tab.statt = (weg) => (weg.includes('/foto') ? new Response('', { status: 413 }) : null);
		await a.l.foto(foto());
		a.zutat('Salz');
		expect(await a.ruhe()).toBe(true);
		expect(await am_server(id)).toEqual(['Mehl', 'Salz']);
		// Es bleibt zu sehen und im Gerät, und „Fertig“ geht erst, wenn jemand entschieden hat.
		const [f] = a.l.abgelehnt;
		expect([f.grund, a.l.dokument.schritte[0].bildId, g.db.alles('fotos').length]).toEqual(['Das ist zu groß.', f.id, 1]);
		expect(await a.l.abschliessen({ art: 'fertig' })).toBe(false);
		expect(gesagt).toEqual(['Ein Foto ließ sich nicht hochladen. Versuch es noch einmal oder nimm es weg.']);
		a.tab.statt = null;
		a.l.foto_nochmal(f.id);
		expect(await a.ruhe()).toBe(true);
		expect([(await dokument_lesen(id))!.dokument.schritte[0].bildId, a.l.abgelehnt, im_geraet()]).toEqual([f.id, [], []]);
	});

	it('ein abgelehntes Foto überlebt die Seite und steht zur Wahl, bis es jemand wegnimmt', async () => {
		const id = await neu();
		const a = await seite(id);
		a.zutat('Mehl');
		const zu_gross = (weg: string) => (weg.includes('/foto') ? new Response('', { status: 413 }) : null);
		a.tab.statt = zu_gross;
		await a.l.foto(foto());
		await a.ruhe();
		expect(await a.schliessen()).toBe(false);
		const b = await seite(id);
		await b.nachholen();
		const [angebot] = await b.tab.seite.angebote(anna, id, true);
		expect(angebot.grund).toBe('Das ist zu groß.');
		b.tab.statt = zu_gross;
		await b.tab.seite.uebernehmen(angebot, null, sagen);
		const [nochmal] = await b.tab.seite.angebote(anna, id, true);
		expect(g.db.alles('fotos')).toHaveLength(1);
		expect(await b.tab.seite.verwerfen(nochmal)).toBe(true);
		expect([im_geraet(), g.db.alles('fotos')]).toEqual([[], []]);
	});

	it('nimmt das Gerät nichts an, steht es auf der Seite und geht trotzdem hoch', async () => {
		const id = await neu();
		const a = await seite(id);
		[a.tab.netz, g.db.platz] = [false, 0];
		a.zutat('Mehl');
		await a.ruhe();
		expect(a.l.ablage_geht).toBe(false);
		a.tab.netz = true;
		expect(await a.ruhe()).toBe(true);
		expect([await am_server(id), a.l.ablage_geht]).toEqual([['Mehl'], true]);
	});

	it('nach einer Woche ohne Netz zählt es noch', async () => {
		const id = await neu();
		const a = await seite(id);
		a.tab.netz = false;
		const heute = Date.now();
		const uhr = vi.spyOn(Date, 'now').mockReturnValue(heute - 7 * 86_400_000);
		a.zutat('Mehl');
		uhr.mockRestore();
		a.tab.netz = true;
		expect(await a.ruhe()).toBe(true);
		expect([await am_server(id), gesagt]).toEqual([['Mehl'], []]);
	});
});

describe('Rückgängig', () => {
	it('ohne Netz nimmt es zurück, was hier zuletzt geschah, und nichts von anderen', async () => {
		const id = await neu();
		const [a, b] = [await seite(id), await seite(id, ben)];
		a.zutat('Mehl');
		await a.ruhe();
		// Unterwegs, die Antwort fehlt: Vielleicht ist es schon oben.
		a.tab.antwort_weg = true;
		a.zutat('Zucker');
		await a.ruhe();
		a.l.nimm_zurueck();
		expect(alle_zutaten(a.l.dokument).map((z) => z.name)).toEqual(['Mehl']);
		await a.ruhe();
		g.angemeldet = ben;
		b.zutat('Salz');
		await b.ruhe();
		g.angemeldet = anna;
		a.tab.antwort_weg = false;
		await a.ruhe();
		// Das Zurücknehmen kam noch vor Ben an, Bens Salz bleibt.
		expect(await am_server(id)).toContain('Salz');
		expect(await am_server(id)).toContain('Mehl');
	});

	it('kam inzwischen etwas von jemand anderem, nimmt es nichts zurück und sagt es', async () => {
		const id = await neu();
		const [a, b] = [await seite(id), await seite(id)];
		a.tab.antwort_weg = true;
		a.zutat('Zucker');
		await a.ruhe();
		b.zutat('Salz');
		await b.ruhe();
		a.l.nimm_zurueck();
		a.tab.antwort_weg = false;
		await a.ruhe();
		expect(await am_server(id)).toEqual(['Zucker', 'Salz']);
		expect(gesagt).toEqual(['Inzwischen hat sich etwas geändert. Nichts zurückgenommen.']);
	});

	it('was noch nicht unterwegs war, geht gar nicht erst hinaus', async () => {
		const id = await neu();
		const a = await seite(id);
		a.tab.netz = false;
		a.zutat('Mehl');
		a.zutat('Zucker');
		await a.ruhe();
		a.l.nimm_zurueck();
		a.tab.netz = true;
		await a.ruhe();
		expect([await am_server(id), styr.gekommen.length, im_geraet()]).toEqual([['Mehl'], 1, []]);
	});
});

describe('Die Aufnahme ist inzwischen zu Ende', () => {
	it('fertig: Was hier noch wartete, liegt samt Foto unter Fassungen', async () => {
		const id = await neu();
		const a = await seite(id);
		a.zutat('Mehl');
		await a.ruhe();
		a.tab.netz = false;
		a.zutat('Salz');
		await a.l.foto(foto());
		await a.ruhe();
		await aufnahme_fertig(id, { titel: 'Brot' });
		a.tab.netz = true;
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

	it('fertig: Neue Zutaten, das Verb dazu und ein berichtigter Satz gehören zusammen und zu ihren Schritten', async () => {
		const id = await neu();
		const a = await seite(id);
		a.zutat('Mehl');
		a.l.tun({ art: 'verb', verb: 'Backen' });
		await a.ruhe();
		const [erster] = a.l.dokument.schritte;
		a.tab.netz = false;
		a.l.tun({ art: 'schritt_fertig' });
		a.zutat('Milch');
		a.l.tun({ art: 'verb', verb: 'Mischen' });
		a.zutat('Zucker');
		a.l.tun({ art: 'text', schritt: a.l.dokument.schritte[1].id, text: 'Milch und Zucker gut mischen.' });
		a.l.tun({ art: 'text', schritt: erster.id, text: 'Mehl hell backen.' });
		await a.l.foto(foto());
		await a.ruhe();
		await aufnahme_fertig(id, { titel: 'Brot' });
		const vorher = await dokument_lesen(id);
		a.tab.netz = true;
		await a.ruhe();
		expect([a.ziele, gesagt, im_geraet()]).toEqual([[id], [ZU_SPAET], []]);
		expect(await dokument_lesen(id)).toEqual(vorher);
		const fassungen = (await fassungen_lesen(id)).filter((x) => x.name === 'Nicht übernommen');
		expect(fassungen).toHaveLength(1);
		const d = (await fassung_lesen(id, fassungen[0].id))!;
		expect(d.schritte.map((s) => [s.text, s.zutaten.map((z) => z.name), s.bildId !== null])).toEqual([
			['Mehl hell backen.', ['Mehl'], false],
			['Milch und Zucker gut mischen.', ['Milch', 'Zucker'], true]
		]);
	});

	it('nachgeholt von einem anderen Tab, nachdem die erste noch zählte: auf dem Stand danach', async () => {
		const id = await neu();
		const a = await seite(id);
		a.tab.netz = false;
		a.zutat('Mehl');
		a.l.tun({ art: 'verb', verb: 'Kneten' });
		a.zutat('Salz');
		await a.ruhe();
		await a.schliessen();
		const tab = new Tab(g);
		let n = 0;
		// Nach der zweiten Handlung ist jemand anderes fertig.
		const echt = styr.annehmen.bind(styr);
		styr.annehmen = async (...x) => {
			if (++n === 3) await aufnahme_fertig(id, { titel: 'Teig' });
			return echt(...x);
		};
		await tab.seite.nachholen(anna, sagen);
		expect(await am_server(id)).toEqual(['Mehl']);
		const [f] = (await fassungen_lesen(id)).filter((x) => x.name === 'Nicht übernommen');
		expect((await fassung_lesen(id, f.id))!.schritte.map((s) => s.text)).toEqual(['Mehl und Salz kneten.']);
	});

	it('was vor „Fertig“ schon zählte und noch einmal kommt, zählt nicht wieder', async () => {
		const id = await neu();
		const a = await seite(id);
		a.l.tun({ art: 'wiegen', g: 300, name: 'Mehl' });
		await a.ruhe();
		// Zweimal Mehl ist eine Zeile: Am Rezept ist die zweite Handlung nicht mehr zu erkennen.
		a.tab.antwort_weg = true;
		a.l.tun({ art: 'wiegen', g: 200, name: 'Mehl' });
		await a.ruhe();
		await aufnahme_fertig(id, { titel: 'Brot' });
		a.tab.antwort_weg = false;
		await a.ruhe();
		expect(alle_zutaten((await dokument_lesen(id))!.dokument).map((z) => z.menge)).toEqual([500]);
		expect((await fassungen_lesen(id)).filter((x) => x.name === 'Nicht übernommen')).toEqual([]);
		expect([gesagt, im_geraet()]).toEqual([[], []]);
	});

	describe.each([
		['verworfen', aufnahme_verwerfen],
		['im Editor gelöscht', rezept_loeschen]
	])('%s, und hier wartet noch etwas', (_, weg) => {
		const vorher = async () => {
			const id = await neu();
			const a = await seite(id);
			a.l.tun({ art: 'verb', verb: 'Schneiden' });
			a.zutat('Mehl');
			await a.ruhe();
			a.tab.netz = false;
			a.zutat('Salz');
			await a.l.foto(foto());
			await a.ruhe();
			return { id, a };
		};
		const wieder_da = async (id: string) => {
			const r = (await dokument_lesen(id))!;
			expect([r.entwurf, r.dokument.schritte.map((s) => s.text), alle_zutaten(r.dokument).map((z) => z.name)]).toEqual([true, ['Mehl und Salz schneiden.'], ['Mehl', 'Salz']]);
			expect(r.dokument.schritte[0].bildId).not.toBeNull();
			expect([im_geraet(), g.db.alles('fotos')]).toEqual([[], []]);
		};

		it('nach dem Schließen steht es in der Übersicht zur Wahl und wird wieder ein Rezept, mit allem', async () => {
			const { id, a } = await vorher();
			a.tab.abstuerzen();
			await weg(id);
			const { seite: s } = new Tab(g);
			await s.nachholen(anna, sagen);
			expect(gesagt).toEqual(['Eine Aufnahme wurde gelöscht. Unter Rezepte kannst du deine Änderungen als neues Rezept behalten.']);
			const [angebot] = await s.verwaiste(anna, new Set());
			expect(await s.behalten(angebot)).toBe('da');
			await wieder_da(id);
		});

		it('auf der offenen Seite ebenso, und die Aufnahme geht in ihm weiter', async () => {
			const { id, a } = await vorher();
			await weg(id);
			a.tab.netz = true;
			a.l.wieder_da();
			await a.ruhe();
			expect([a.l.verbindung, a.ziele]).toEqual(['geloescht', []]);
			const { stand, fotos } = await a.l.herausgeben();
			expect(await a.tab.seite.aufnahme_behalten(a.b, stand, fotos)).toBe(true);
			await a.schliessen();
			await wieder_da(id);
			expect(await aufnahme_beginnen({ id: crypto.randomUUID(), rezept: id }, anna)).toBe(id);
			const b = await seite(id);
			b.zutat('Pfeffer');
			await b.ruhe();
			expect(await am_server(id)).toEqual(['Mehl', 'Salz', 'Pfeffer']);
		});

		it('auch das Wartende eines zweiten Geräts kommt danach hinein', async () => {
			const { id, a } = await vorher();
			const b = await seite(id, ben);
			b.tab.netz = false;
			b.zutat('Pfeffer');
			await b.ruhe();
			await weg(id);
			a.tab.netz = true;
			await a.ruhe();
			const { stand, fotos } = await a.l.herausgeben();
			await a.tab.seite.aufnahme_behalten(a.b, stand, fotos);
			g.angemeldet = ben;
			b.tab.netz = true;
			await b.ruhe();
			expect(await am_server(id)).toEqual(['Mehl', 'Salz', 'Pfeffer']);
			expect(b.ziele).toEqual([id]);
		});
	});

	it('war nur noch „Schritt fertig“ offen, gibt es nichts zu fragen', async () => {
		const id = await neu();
		const a = await seite(id);
		a.l.tun({ art: 'verb', verb: 'Schneiden' });
		await a.ruhe();
		a.tab.netz = false;
		a.l.tun({ art: 'schritt_fertig' });
		await a.ruhe();
		await rezept_loeschen(id);
		a.tab.netz = true;
		await a.ruhe();
		expect([a.ziele, im_geraet()]).toEqual([[null], []]);
	});

	it('zählte es vor dem Verwerfen schon, fragt niemand danach', async () => {
		const id = await neu();
		const a = await seite(id);
		a.tab.antwort_weg = true;
		a.zutat('Mehl');
		await a.ruhe();
		await aufnahme_verwerfen(id);
		a.tab.antwort_weg = false;
		await a.ruhe();
		expect([a.ziele, im_geraet()]).toEqual([[null], []]);
	});
});

describe('Nachkochen', () => {
	const teig = () =>
		rezept_anlegen({ ...neues_dokument('Teig'), schritte: [neuer_schritt({ text: 'Mehl kneten.', zutaten: [neue_zutat({ name: 'Mehl', menge: 500, einheit: 'g' })] })] }, { wer: anna });

	it('verglichen ist erst, wenn der Server alles hat, und „Fertig“ verwirft davor nichts', async () => {
		const id = await aufnahme_beginnen({ id: crypto.randomUUID(), rezept: await teig() }, anna);
		const a = await seite(id);
		a.l.tun({ art: 'wiegen', g: 700, name: 'Mehl' });
		await a.ruhe();
		a.tab.zurueck = 80;
		a.l.tun({ art: 'beenden' });
		expect([a.l.lage.phase, a.l.vergleich]).toEqual(['durchsehen', null]);
		const zu_frueh = a.l.abschliessen({ art: 'verwerfen', nur_gleich: true });
		expect(await zu_frueh).toBe(false);
		expect(await dokument_lesen(id)).not.toBeNull();
		expect(a.l.vergleich?.abweichungen.map((x) => [x.name, x.neu])).toEqual([['Mehl', '700 g']]);
	});

	it('wurde das Rezept inzwischen geändert, steht der Vergleich neu da und gilt erst dann', async () => {
		const original = await teig();
		const id = await aufnahme_beginnen({ id: crypto.randomUUID(), rezept: original }, anna);
		const a = await seite(id);
		a.l.tun({ art: 'wiegen', g: 700, name: 'Mehl' });
		a.l.tun({ art: 'beenden' });
		await a.ruhe();
		const nehmen = () => a.l.abschliessen({ art: 'uebernehmen', mit: a.l.vergleich!.abweichungen.map((x) => x.id), stand: a.l.vergleich!.stand });
		const r = (await dokument_lesen(original))!;
		r.dokument.schritte[0].zutaten[0].menge = 600;
		await dokument_sichern(original, r.dokument, r.version, ben, 'bearbeitet');
		expect(await nehmen()).toBe(false);
		await a.ruhe();
		expect(gesagt).toEqual(['Inzwischen hat sich etwas geändert. Bitte noch einmal ansehen.']);
		expect(a.l.vergleich!.abweichungen.map((x) => [x.alt, x.neu])).toEqual([['600 g', '700 g']]);
		expect(await nehmen()).toBe(true);
		expect(a.ziele).toEqual([original]);
		expect((await dokument_lesen(original))!.dokument.schritte[0].zutaten[0].menge).toBe(700);
	});

	it('gelöscht und behalten: Es bleibt, was hineinkam, nicht was im Rezept stand', async () => {
		const id = await aufnahme_beginnen({ id: crypto.randomUUID(), rezept: await teig() }, anna);
		const a = await seite(id);
		a.tab.netz = false;
		a.l.tun({ art: 'wiegen', g: 700, name: 'Mehl' });
		await a.ruhe();
		await rezept_loeschen(id);
		a.tab.netz = true;
		await a.ruhe();
		const { stand, fotos } = await a.l.herausgeben();
		expect(await a.tab.seite.aufnahme_behalten(a.b, stand, fotos)).toBe(true);
		expect((await dokument_lesen(id))!.dokument.schritte[0].zutaten).toMatchObject([{ name: 'Mehl', menge: 700, gemessen: null }]);
	});
});

describe('Ohne Netz gewogen, und die Waage war schneller', () => {
	/** Beide sehen 503 g zu derselben Null. Das Telefon verliert das Netz, und an der Waage bestätigt jemand. */
	const vorher = async (an_der_waage: { name?: string; verb?: string } = { name: 'Mehl' }) => {
		const id = await neu();
		const a = await seite(id);
		a.tab.netz = false;
		a.l.tun({ art: 'wiegen', g: 503, name: 'Mehl', tara_nr: 0 });
		const waage = (h: Handlung) => aufnahme_handeln(id, h, crypto.randomUUID().replaceAll('-', '').slice(0, 16));
		await waage({ art: 'wiegen', g: 503, name: an_der_waage.name, tara_nr: 0 });
		if (an_der_waage.verb) await waage({ art: 'verb', verb: an_der_waage.verb });
		const wieder_da = async () => {
			a.tab.netz = true;
			await a.ruhe();
			expect([a.l.verbindung, a.l.wartet, im_geraet()]).toEqual(['gesichert', [], []]);
			expect(a.l.dokument).toEqual((await dokument_lesen(id))!.dokument);
			return (await dokument_lesen(id))!.dokument.schritte.map((s) => [s.text, s.zutaten.map((z) => `${z.menge} ${z.name}`), s.dauer_s, s.bildId !== null]);
		};
		return { id, a, waage, wieder_da, mein: a.l.dokument.schritte[0] };
	};

	it('Text, Zeit und Foto gehören zu dem Schritt, in dem es schon steht', async () => {
		const { a, mein, wieder_da } = await vorher();
		a.l.tun({ art: 'verb', verb: 'Kneten' });
		a.l.tun({ art: 'text', schritt: mein.id, text: 'Mehl kräftig kneten.' });
		a.l.tun({ art: 'zeit', schritt: mein.id, sekunden: 600 });
		await a.l.foto(foto());
		a.zutat('Hefe', 7);
		expect(await wieder_da()).toEqual([['Mehl kräftig kneten.', ['503 Mehl', '7 Hefe'], 600, true]]);
		expect(gesagt).toEqual(['Das ist schon eingetragen.']);
	});

	it('dasselbe Verb an beiden Geräten ist ein Schritt, ein anderes ein eigener ohne die Zutat', async () => {
		const gleich = await vorher({ name: 'Mehl', verb: 'Kneten' });
		gleich.a.l.tun({ art: 'verb', verb: 'Kneten' });
		gleich.a.l.tun({ art: 'text', schritt: gleich.mein.id, text: 'Mehl kräftig kneten.' });
		expect(await gleich.wieder_da()).toEqual([['Mehl kräftig kneten.', ['503 Mehl'], null, false]]);
		const anders = await vorher({ name: 'Mehl', verb: 'Mischen' });
		anders.a.l.tun({ art: 'verb', verb: 'Kneten' });
		anders.a.l.tun({ art: 'text', schritt: anders.mein.id, text: 'Zu einem Teig kneten.' });
		expect(await anders.wieder_da()).toEqual([['Mehl mischen.', ['503 Mehl'], null, false], ['Zu einem Teig kneten.', [], null, false]]);
	});

	describe('gesprochen', () => {
		/** Wie `Sprechen.svelte`: Beim Sprechen lagen 503 g zu Null 0, das Telefon weiß von der Waage noch nichts. */
		const sagen_ = async (gesagtes: string[], an_der_waage: { name?: string; verb?: string }) => {
			const id = await neu();
			const a = await seite(id);
			a.tab.netz = false;
			let liegt: { g: number; tara_nr: number } | null = { g: 503, tara_nr: 0 };
			for (const t of gesagtes) {
				for (const x of gesprochenes_deuten(t, a.l.gezeigt, { liegt, bekannte: ['Mehl'] }).handlungen) expect(a.l.tun(x.handlung, x.id)).toBe(true);
				liegt = null;
			}
			const waage = (h: Handlung) => aufnahme_handeln(id, h, crypto.randomUUID().replaceAll('-', '').slice(0, 16));
			await waage({ art: 'wiegen', g: 503, name: an_der_waage.name, tara_nr: 0 });
			if (an_der_waage.verb) await waage({ art: 'verb', verb: an_der_waage.verb });
			a.tab.netz = true;
			await a.ruhe();
			expect([a.l.verbindung, a.l.wartet, im_geraet()]).toEqual(['gesichert', [], []]);
			const d = (await dokument_lesen(id))!.dokument;
			expect(a.l.dokument).toEqual(d);
			return d.schritte.map((s) => [s.text, s.zutaten.map((z) => `${z.menge} ${z.name}`).join(), s.dauer_s]);
		};
		it.each([
			// Die Waage weiß nur das Gewicht: Name, Verb und Zeit kommen vom Telefon.
			[['Mehl. Jetzt anbraten.'], {}, [['Mehl anbraten.', '503 Mehl', null]]],
			[['Mehl', 'Fünf Minuten anbraten.'], {}, [['Mehl anbraten.', '503 Mehl', 300]]],
			[['Mehl. In der Pfanne vorsichtig anbraten.'], {}, [['In der Pfanne vorsichtig anbraten.', '503 Mehl', null]]],
			// Dort steht schon dasselbe Verb: ein Schritt, und das Genauere gilt.
			[['Mehl. Jetzt anbraten.'], { name: 'Mehl', verb: 'Anbraten' }, [['Mehl anbraten.', '503 Mehl', null]]],
			[['Mehl', 'Fünf Minuten anbraten.'], { name: 'Mehl', verb: 'Anbraten' }, [['Mehl anbraten.', '503 Mehl', 300]]],
			[['Mehl. In der Pfanne vorsichtig anbraten.'], { verb: 'Anbraten' }, [['In der Pfanne vorsichtig anbraten.', '503 Mehl', null]]],
			// Etwas anderes: ein eigener Schritt ohne die Zutat.
			[['Mehl. In der Pfanne vorsichtig anbraten.'], { name: 'Mehl', verb: 'Mischen' }, [['Mehl mischen.', '503 Mehl', null], ['In der Pfanne vorsichtig anbraten.', '', null]]],
			// Danach noch etwas zum selben Schritt, mit einem anderen Satz am Server.
			[['Mehl. Jetzt anbraten.', 'Mit Deckel drauf.'], { name: 'Dinkelmehl' }, [['Dinkelmehl anbraten. Mit Deckel drauf.', '503 Dinkelmehl', null]]]
		] as const)('%s, an der Waage %o', async (gesagtes, an_der_waage, soll) => {
			expect(await sagen_([...gesagtes], an_der_waage)).toEqual(soll);
		});
	});

	it('hat es jemand zurückgenommen, bleibt der Schritt vom Telefon ohne die Zutat', async () => {
		const { id, a, mein, waage, wieder_da } = await vorher();
		await aufnahme_zurueck(id, crypto.randomUUID());
		await waage({ art: 'zutat_dazu', name: 'Salz', menge: 1, einheit: 'Prise' });
		a.l.tun({ art: 'text', schritt: mein.id, text: 'Mehl sieben.' });
		await a.l.foto(foto());
		expect(await wieder_da()).toEqual([['', ['1 Salz'], null, false], ['Mehl sieben.', [], null, true]]);
	});

	it('ein Name geht an die Zutat, die schon dasteht, eine Menge nur, solange es dieselbe ist', async () => {
		const { a, mein, waage, wieder_da } = await vorher({});
		a.l.tun({ art: 'umbenennen', zutat: mein.zutaten[0].id, name: 'Dinkelmehl' });
		await wieder_da();
		await waage({ art: 'wiegen', g: 200, name: 'Dinkelmehl' });
		a.l.tun({ art: 'menge_aendern', zutat: mein.zutaten[0].id, menge: 500, einheit: 'g' });
		expect(await wieder_da()).toEqual([['', ['703 Dinkelmehl'], null, false]]);
	});

	it('der Name vom Telefon gilt, wenn an der Waage „Später“ gedrückt wurde, und ein vorhandener bleibt', async () => {
		const ohne = await vorher({});
		expect(await ohne.wieder_da()).toEqual([['', ['503 Mehl'], null, false]]);
		// Das Benennen lässt sich für sich zurücknehmen, das Gewicht steht noch da.
		ohne.a.l.nimm_zurueck();
		expect(await ohne.wieder_da()).toEqual([['', ['503 Zutat 1'], null, false]]);
		expect(gesagt).toEqual(['Das ist schon eingetragen.', 'Zurückgenommen: Name Mehl']);
		const mit = await vorher({ name: 'Dinkelmehl' });
		expect(await mit.wieder_da()).toEqual([['', ['503 Dinkelmehl'], null, false]]);
	});

	it('nahm das Telefon sein Gewicht ohne Netz wieder zurück, gilt auch der Name nicht', async () => {
		const { a, wieder_da } = await vorher({});
		// Es war schon unterwegs, sonst ginge es gar nicht erst hinaus.
		await a.ruhe();
		a.l.nimm_zurueck();
		expect(await wieder_da()).toEqual([['', ['503 Zutat 1'], null, false]]);
	});

	it('ein anderer Tab holt es nach, auch wenn dazwischen „Fertig“ kam', async () => {
		const { id, a, mein } = await vorher();
		a.l.tun({ art: 'verb', verb: 'Kneten' });
		a.l.tun({ art: 'text', schritt: mein.id, text: 'Mehl kräftig kneten.' });
		await a.ruhe();
		a.tab.abstuerzen();
		let n = 0;
		const echt = styr.annehmen.bind(styr);
		styr.annehmen = async (...x) => {
			if (++n === 2) await aufnahme_fertig(id, { titel: 'Teig' });
			return echt(...x);
		};
		await new Tab(g).seite.nachholen(anna, sagen);
		const [f] = (await fassungen_lesen(id)).filter((x) => x.name === 'Nicht übernommen');
		expect((await fassung_lesen(id, f.id))!.schritte.map((s) => [s.text, s.zutaten.length])).toEqual([['Mehl kräftig kneten.', 1]]);
	});
});

describe('Fotos brauchen einen Moment', () => {
	/** Ein Foto, das erst verkleinert ist, wenn der Test es sagt. */
	const langsam = () => {
		let weiter!: () => void, kaputt!: () => void;
		const warten = new Promise<void>((gut, schlecht) => ([weiter, kaputt] = [gut, () => schlecht(new Error('kein Bild'))]));
		return { weiter, kaputt, kleiner: async (x: Blob) => (await warten, x) };
	};

	it('es gehört zum Schritt von der Auswahl, und „Schritt fertig“, „Beenden“ und „Fertig“ warten auf es', async () => {
		const id = await neu();
		const a = await seite(id);
		a.l.tun({ art: 'verb', verb: 'Schneiden' });
		const f = langsam();
		const foto_da = a.l.foto(foto(), f.kleiner);
		a.l.tun({ art: 'schritt_fertig' });
		a.l.tun({ art: 'verb', verb: 'Kneten' });
		a.l.tun({ art: 'beenden' });
		const fertig = a.l.abschliessen({ art: 'fertig', titel: 'Brot' });
		expect(a.l.dokument.schritte.map((s) => !!s.bildId)).toEqual([true, false]);
		await new Promise((r) => setTimeout(r, 300));
		expect((await dokument_lesen(id))!.entwurf).toBe(true);
		// Bis hierher liegt alles andere schon im Gerät.
		expect(wartend().map((w) => w.handlung.art)).toEqual(['schritt_fertig', 'verb', 'beenden']);
		f.weiter();
		await foto_da;
		expect(await fertig).toBe(true);
		const r = (await dokument_lesen(id))!;
		expect([r.entwurf, r.dokument.schritte.map((s) => !!s.bildId)]).toEqual([false, [true, false]]);
	});

	it('ist sein Schritt inzwischen gelöscht, bekommt es der jetzige', async () => {
		const id = await neu();
		const [a, b] = [await seite(id), await seite(id)];
		a.l.tun({ art: 'verb', verb: 'Schneiden' });
		await a.ruhe();
		const f = langsam();
		const foto_da = a.l.foto(foto(), f.kleiner);
		b.l.holen();
		await b.ruhe();
		b.l.tun({ art: 'schritt_weg', schritt: b.l.dokument.schritte[0].id });
		b.l.tun({ art: 'verb', verb: 'Kneten' });
		await b.ruhe();
		f.weiter();
		await foto_da;
		await a.ruhe();
		expect((await dokument_lesen(id))!.dokument.schritte.map((s) => [s.text, !!s.bildId])).toEqual([['Alles kneten.', true]]);
		expect(gesagt).toEqual([]);
	});

	it('lässt es sich nicht lesen oder ist es schon zurückgenommen, geht der Rest weiter', async () => {
		const id = await neu();
		const a = await seite(id);
		a.zutat('Mehl');
		const [f, g2] = [langsam(), langsam()];
		const kaputt = a.l.foto(foto(), f.kleiner);
		a.zutat('Salz');
		f.kaputt();
		await expect(kaputt).rejects.toThrow('kein Bild');
		const weg = a.l.foto(foto(), g2.kleiner);
		a.l.nimm_zurueck();
		g2.weiter();
		await weg;
		expect(await a.ruhe()).toBe(true);
		const d = (await dokument_lesen(id))!.dokument;
		expect([alle_zutaten(d).map((z) => z.name), d.schritte[0].bildId, im_geraet()]).toEqual([['Mehl', 'Salz'], null, []]);
	});

	it('was dazukommt, während „Fertig“ unterwegs ist, liegt danach unter Fassungen', async () => {
		const id = await neu();
		const a = await seite(id);
		a.zutat('Mehl');
		await a.ruhe();
		a.tab.zurueck = 200;
		const fertig = a.l.abschliessen({ art: 'fertig', titel: 'Brot' });
		await new Promise((r) => setTimeout(r, 100));
		a.zutat('Salz');
		await a.l.foto(foto());
		await fertig;
		await a.ruhe();
		expect([a.ziele, gesagt]).toEqual([[id], [ZU_SPAET]]);
		const [f] = (await fassungen_lesen(id)).filter((x) => x.name === 'Nicht übernommen');
		const d = (await fassung_lesen(id, f.id))!;
		expect([alle_zutaten(d).map((z) => z.name), d.schritte[0].bildId !== null]).toEqual([['Mehl', 'Salz'], true]);
	});
});

describe('Mit dem Editor am selben Entwurf', () => {
	it('sind Handgriffe ohne Netz und Geschriebenes danach beide da', async () => {
		const id = await neu();
		const a = await seite(id);
		a.l.tun({ art: 'verb', verb: 'Schneiden' });
		await a.ruhe();
		a.tab.netz = false;
		a.zutat('Zwiebeln', 200);
		await a.ruhe();
		const s = (await dokument_lesen(id))!;
		s.dokument.schritte[0].text = 'Ganz fein schneiden.';
		s.dokument.titel = 'Ragù';
		await dokument_sichern(id, s.dokument, s.version, ben, 'bearbeitet');
		a.tab.netz = true;
		await a.ruhe();
		expect((await dokument_lesen(id))!.dokument).toMatchObject({ titel: 'Ragù', schritte: [{ text: 'Ganz fein schneiden.', zutaten: [{ name: 'Zwiebeln' }] }] });
		expect(a.l.dokument.titel).toBe('Ragù');
	});

	/** Zufällige Folgen in Kürze gegen den echten Server. Viele Folgen gegen einen aus Pappe: tests/rezept_editor_zwei.test.ts. */
	it.each([1, 2, 3, 4])('zählt in zufälliger Folge jede Handlung genau einmal (%i)', async (saat) => {
		const zufall = () => (saat = (saat * 48271) % 2147483647) / 2147483647;
		const bis = (n: number) => Math.floor(zufall() * n);
		const id = await neu();
		const seiten = [await seite(id), await seite(id)];
		const tab = new Tab(g);
		const b = { wer: anna, rezept: id, id: crypto.randomUUID() };
		tab.seite.festhalten(b);
		const s = (await dokument_lesen(id))!;
		const e = new RezeptEditor({ version: s.version, entwurf: true, dokument: s.dokument, sicherungen: [] }, { leitung: tab.seite.leitung_fuer(id, anna), ablage: tab.seite.ablage_fuer(b), sagen });
		const [zutaten, worte, bilder]: string[][] = [[], [], []];
		let mehl = 0;
		seiten[0].l.tun({ art: 'verb', verb: 'Mischen' });
		await seiten[0].ruhe();
		await e.holen();
		for (let n = 1; n <= 24; n++) {
			const i = bis(2);
			const p = seiten[i];
			const was = zufall();
			if (was < 0.25) {
				zutaten.push(`Zutat${n}`);
				p.zutat(`Zutat${n}`);
			} else if (was < 0.45) {
				mehl++;
				p.zutat('Mehl');
			} else if (was < 0.55) {
				await p.l.foto(new Blob([`foto ${n}`], { type: 'image/jpeg' }));
			} else if (was < 0.7) {
				worte.push(`w${n}`);
				e.aendern((d) => schritt_aendern(d, d.schritte[0].id, { text: `${d.schritte[0].text} w${n}` }));
				if (zufall() < 0.6) await e.sichern();
			} else if (was < 0.75) {
				e.foto_setzen(null, new Blob([`titel ${n}`]));
				bilder.push(e.dok.bildId!);
				await e.alles_oben();
			} else if (was < 0.83) p.tab.netz = !p.tab.netz;
			else if (was < 0.9) p.tab.antwort_weg = !p.tab.antwort_weg;
			else {
				await p.l.alles_oben();
				if (zufall() < 0.5) p.tab.abstuerzen();
				else await p.schliessen();
				seiten[i] = await seite(id);
				void seiten[i].nachholen();
			}
			if (zufall() < 0.4) await p.ruhe();
		}
		for (const p of seiten) {
			Object.assign(p.tab, { netz: true, antwort_weg: false });
			await p.ruhe();
		}
		await seiten[0].nachholen();
		await e.alles_oben();
		await e.schliessen();
		const { dokument: d } = (await dokument_lesen(id))!;
		const da = alle_zutaten(d);
		expect(da.map((z) => z.name).filter((x) => x !== 'Mehl').sort()).toEqual(zutaten.sort());
		expect(da.reduce((n, z) => n + (z.name === 'Mehl' ? z.menge! : 0), 0)).toBe(mehl);
		const texte = [d, ...(await Promise.all((await fassungen_lesen(id)).map((f) => fassung_lesen(id, f.id))))].map((x) => JSON.stringify(x)).join();
		expect([...worte, ...bilder.slice(-1)].filter((w) => !texte.includes(w))).toEqual([]);
		// Jede Handlung, die je ankam, steht einmal da, auch jedes Foto.
		const gezaehlt = (await db.select({ id: aufnahmeHandlung.handlung }).from(aufnahmeHandlung).where(eq(aufnahmeHandlung.rezeptId, id))).map((x) => x.id);
		expect(gezaehlt.sort()).toEqual([...new Set(styr.gekommen)].sort());
		// Ändern beide denselben Satz, sagt es der Editor. Sonst gibt es nichts zu sagen.
		expect(gesagt.filter((t) => !t.endsWith('Dein Stand liegt unter Fassungen.'))).toEqual([]);
		expect(im_geraet()).toEqual([]);
	});
});

it('beim Aufnehmen fragt niemand an der Leitung vorbei', () => {
	const ordner = ['src/lib/components/aufnahme', 'src/routes/rezepte/[id]/aufnehmen', 'src/routes/rezepte/aufnehmen'];
	const dateien = [...ordner.flatMap((o) => readdirSync(o).filter((d) => d.endsWith('.svelte')).map((d) => `${o}/${d}`)), 'src/lib/aufnahme.svelte.ts', 'src/lib/aufnahme_schlange.ts'];
	expect(dateien.filter((d) => /\bfetch\s*\(|XMLHttpRequest|sendBeacon|indexedDB|localStorage/.test(readFileSync(d, 'utf8')))).toEqual([]);
});
