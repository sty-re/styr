/**
 * Beim Kochen aufnehmen (docs/aufnehmen.md): Waage und Telefon an
 * derselben Aufnahme, Neustart, doppelte Meldungen, Rückgängig,
 * Nachkochen, und was die Waage davon bekommt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufnahme, benutzer, lebensmittel, rezept, rezeptFassung, rezeptSchrittBild, vorrat, vorratCharge } from '#lib/server/db/schema';
import { aufnahme_beginnen, aufnahme_lesen, aufnahme_vergessen, laufende_aufnahme } from '#lib/server/aufnahme';
import { aufnahme_holen, aufnahme_nachricht } from '#lib/server/aufnahme_weg';
import { meldung, stand, waage_sicht, waage_verbinden, waage_vergessen } from '#lib/server/waage';
import { waage_anlegen, waagen_setzen } from '#lib/server/waage_geraet';
import { alles_vergessen, geraet_beginnen } from '#lib/server/kochen';
import { zuhoeren_ereignisse } from '#lib/server/live';
import { dokument_lesen, dokument_sichern, fassungen_lesen, rezept_anlegen } from '#lib/server/rezept_dokument';
import { schrittbild_speichern } from '#lib/server/schrittbilder';
import { neue_zutat, neuer_schritt, neues_dokument } from '#lib/rezept_dokument';
import { POST as beginnen_post } from '../src/routes/rezepte/aufnehmen/+server';
import { POST as foto_post } from '../src/routes/rezepte/[id]/aufnehmen/foto/+server';
import { POST as stand_post } from '../src/routes/rezepte/[id]/aufnehmen/stand/+server';
import { GET as namen_get } from '../src/routes/waage/v1/namen/+server';
import { load as rezepte_laden } from '../src/routes/rezepte/+page.server';
import { leeren } from './hilfe';

const MIN = 60_000;
let anna: { id: string };
let w: { id: string; name: string };
let abmelden: (() => void) | undefined;

beforeEach(async () => {
	await leeren();
	waage_vergessen();
	aufnahme_vergessen();
	alles_vergessen();
	waagen_setzen(true);
	[anna] = await db.insert(benutzer).values({ oidcSub: 'test:anna', benutzername: 'anna', anzeigename: 'Anna' }).returning();
	w = await waage_anlegen('Küche', null);
	abmelden = waage_verbinden(w, () => {});
});
afterEach(() => {
	abmelden?.();
	waage_vergessen();
	vi.useRealTimers();
});

const hex = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);
const uuid = () => crypto.randomUUID();

/** Meldet wie die Waage, an die Aufnahme, die sie gerade zeigt. */
async function waage(art: string, felder: Record<string, unknown> = {}, id = hex(), jetzt = Date.now()) {
	const a = (await stand()).aufnahme;
	return meldung(w, { art: `aufnahme_${art}`, id, aufnahme: a?.id, ...felder }, jetzt);
}
const legen = (g: number) => meldung(w, { art: 'gewicht', g, stabil: true, ueberlast: false });
async function telefon(rezeptId: string, n: Record<string, unknown>, jetzt = Date.now()) {
	const a = await aufnahme_nachricht(rezeptId, { id: uuid(), ...n }, anna.id, jetzt);
	return a && 'sicht' in a ? a.sicht : null;
}
async function neu() {
	const antwort = await beginnen_post({
		locals: { benutzer: anna },
		request: new Request('http://styr.test/rezepte/aufnehmen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: uuid() }) })
	} as any);
	return ((await antwort.json()) as { rezept: string }).rezept;
}
const vorrat_anlegen = async (name: string, menge: number, einheit: string) => {
	const [l] = await db.insert(lebensmittel).values({ name, kategorie: 'sonstiges', standardEinheit: einheit }).returning();
	const [v] = await db.insert(vorrat).values({ lebensmittelId: l.id, menge, einheit, ort: 'Schrank' } as any).returning();
	await db.insert(vorratCharge).values({ vorratId: v.id, menge });
};

describe('Waage und Telefon zusammen', () => {
	it('von der ersten Zutat bis zum fertigen Rezept', async () => {
		await vorrat_anlegen('Hackfleisch', 500, 'g');
		expect((await meldung(w, { art: 'aufnahme_beginnen', id: hex() })).status).toBe(200);
		let s = (await stand()).aufnahme!;
		expect(s).toMatchObject({ art: 'neu', ansicht: 'wiegen', nr: 1, schritt: null, zurueck: false });
		const id = s.rezept;

		// Etwas liegt still: Styr rät, der Knopf nimmt den ersten Vorschlag.
		await legen(503);
		s = (await stand()).aufnahme!;
		expect(s.vorschlaege[0]).toBe('Hackfleisch');
		expect(waage_sicht()).toMatchObject({ gewicht: { g: 503 }, aufnahme: { rezeptId: id, vorschlaege: ['Hackfleisch'] } });
		await waage('wiegen', { g: 503, name: 'Hackfleisch' });
		s = (await stand()).aufnahme!;
		expect(s).toMatchObject({ ansicht: 'verb', tara: { nr: 1, g: 503 }, zutaten: [{ name: 'Hackfleisch', menge: 503, einheit: 'g', gemessen: true }], zurueck: true });
		expect(s.verben).toHaveLength(12);

		await waage('verb', { verb: 'Anbraten' });
		// Das Telefon trägt dazu ein, was niemand wiegt, und macht ein Foto.
		const t = (await telefon(id, { art: 'zutat_dazu', name: 'Olivenöl', menge: 2, einheit: 'EL' }))!;
		expect(t.dokument.schritte[0].text).toBe('Hackfleisch und Olivenöl anbraten.');
		const foto = uuid();
		const antwort = await foto_post({
			params: { id },
			locals: { benutzer: anna },
			url: new URL(`http://styr.test/?id=${foto}`),
			request: new Request('http://styr.test/', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: new Uint8Array([0xff, 0xd8, 0xff]) })
		} as any);
		expect(antwort.status).toBe(200);
		s = (await stand()).aufnahme!;
		expect(s).toMatchObject({ ansicht: 'uhr', schritt: { verb: 'Anbraten', laeuft: true } });
		expect(s.zutaten.map((z) => z.name)).toEqual(['Hackfleisch', 'Olivenöl']);

		await waage('schritt_fertig');
		await waage('beenden');
		expect((await stand()).aufnahme).toMatchObject({ ansicht: 'durchsehen', titel: 'Hackfleisch mit Olivenöl' });
		// Bis dahin ist es ein Entwurf und steht in keiner Übersicht.
		const uebersicht = async () => ((await rezepte_laden({ cookies: { get: () => undefined } } as any)) as any).rezepte.length;
		expect(await uebersicht()).toBe(0);
		expect(await aufnahme_nachricht(id, { id: uuid(), art: 'fertig', titel: 'Ragù', portionen: 2 }, anna.id)).toEqual({ ende: id });

		const d = (await dokument_lesen(id))!;
		expect(d).toMatchObject({ entwurf: false, dokument: { titel: 'Ragù', portionen: 2, schritte: [{ bildId: foto, dauer_gemessen_s: null }] } });
		expect(d.dokument.schritte[0].zutaten).toMatchObject([{ menge: 500, gemessen: null }, { menge: 2, einheit: 'EL' }]);
		expect((await stand()).aufnahme).toBeUndefined();
		expect(await uebersicht()).toBe(1);
		expect(await fassungen_lesen(id)).toEqual([]);
		// Wer es verpasst hat, erfährt, wo es weitergeht.
		expect(await aufnahme_holen(id)).toEqual({ ende: id });
	});

	it('die Waage kann allein abschließen, mit einem Namen aus den Zutaten', async () => {
		await meldung(w, { art: 'aufnahme_beginnen', id: hex() });
		const id = (await stand()).aufnahme!.rezept;
		await waage('wiegen', { g: 788, name: 'Tomaten' });
		await waage('beenden');
		expect((await waage('fertig', { runden: false })).status).toBe(200);
		expect((await dokument_lesen(id))!.dokument).toMatchObject({ titel: 'Tomaten', schritte: [{ text: 'Tomaten dazugeben.', zutaten: [{ menge: 788 }] }] });
	});

	it('korrigieren an der Waage: Name, Menge, Verb, Zeit, löschen', async () => {
		await meldung(w, { art: 'aufnahme_beginnen', id: hex() });
		await waage('wiegen', { g: 100 });
		await waage('zutat', { name: 'Olivenöl', menge: 2, einheit: 'el' });
		await waage('verb', { verb: 'Mischen' });
		let s = (await stand()).aufnahme!;
		expect(s.zutaten.map((z) => z.name)).toEqual(['Zutat 1', 'Olivenöl']);
		await waage('benennen', { zutat: s.zutaten[0].id, name: 'zucker' });
		await waage('menge', { zutat: s.zutaten[1].id, menge: 3, einheit: 'EL' });
		await waage('verb', { verb: 'Kneten', schritt: s.schritt!.id });
		await waage('zeit', { schritt: s.schritt!.id, sekunden: 600 });
		const d = (await dokument_lesen(s.rezept))!.dokument.schritte[0];
		expect(d).toMatchObject({ text: 'Zucker und Olivenöl kneten.', dauer_s: 600, zutaten: [{ menge: 100 }, { menge: 3, einheit: 'EL' }] });
		await waage('loeschen', { zutat: s.zutaten[1].id });
		s = (await stand()).aufnahme!;
		expect(s.zutaten).toHaveLength(1);
		expect(s.schritt!.text).toBe('Zucker kneten.');
		expect((await waage('verb', {})).status).toBe(400);
		expect((await meldung(w, { art: 'aufnahme_verb', id: hex(), aufnahme: uuid(), verb: 'Mischen' })).status).toBe(409);
	});

	it('eine unbenannte Zutat bleibt „Zutat 1“ und wird kein Lebensmittel', async () => {
		const id = await neu();
		await telefon(id, { art: 'wiegen', g: 120 });
		await aufnahme_nachricht(id, { id: uuid(), art: 'fertig', titel: 'Etwas' }, anna.id);
		expect((await dokument_lesen(id))!.dokument.schritte[0]).toMatchObject({ text: 'Zutat 1 dazugeben.', zutaten: [{ name: 'Zutat 1', lebensmittelId: null }] });
		expect(await db.select().from(lebensmittel)).toEqual([]);
	});
});

describe('Verlässlich', () => {
	it('übersteht einen Neustart mittendrin, die Uhr läuft durch', async () => {
		const t0 = Date.now() - 20 * MIN;
		const id = await neu();
		await telefon(id, { art: 'verb', verb: 'Köcheln' }, t0);
		await telefon(id, { art: 'verb', verb: 'Schneiden' }, t0 + 5 * MIN);
		waage_vergessen();
		aufnahme_vergessen();
		alles_vergessen();
		const s = (await stand()).aufnahme!;
		expect(s).toMatchObject({ ansicht: 'uhr', schritt: { verb: 'Schneiden' }, nebenbei: [{ verb: 'Köcheln' }] });
		expect(s.schritt!.gelaufen_ms).toBeGreaterThanOrEqual(15 * MIN);
		expect(s.nebenbei[0].gelaufen_ms).toBeGreaterThanOrEqual(20 * MIN);
		await telefon(id, { art: 'zurueck' });
		expect((await aufnahme_lesen(id))!.dokument.schritte.map((x) => x.text)).toEqual(['Alles köcheln lassen.']);
	});

	it('zählt eine doppelte Meldung einmal, auch nach einem Neustart und zugleich', async () => {
		await meldung(w, { art: 'aufnahme_beginnen', id: hex() });
		const id = (await stand()).aufnahme!.rezept;
		const eine = hex();
		await waage('wiegen', { g: 500, name: 'Mehl' }, eine);
		waage_vergessen();
		aufnahme_vergessen();
		await waage('wiegen', { g: 500, name: 'Mehl' }, eine);
		const zwei = { id: uuid(), art: 'wiegen', g: 10, name: 'Salz' };
		await Promise.all([aufnahme_nachricht(id, zwei, anna.id), aufnahme_nachricht(id, zwei, anna.id)]);
		expect((await dokument_lesen(id))!.dokument.schritte[0].zutaten.map((z) => [z.name, z.menge])).toEqual([['Mehl', 500], ['Salz', 10]]);
	});

	it('beginnt mit derselben Id nichts Zweites', async () => {
		const id = hex();
		await meldung(w, { art: 'aufnahme_beginnen', id });
		waage_vergessen();
		await meldung(w, { art: 'aufnahme_beginnen', id });
		expect(await db.select().from(aufnahme)).toHaveLength(1);
	});

	it('nimmt eine leere Aufnahme noch einmal, eine angefangene nicht', async () => {
		const id = await neu();
		expect(await neu()).toBe(id);
		await telefon(id, { art: 'wiegen', g: 5 });
		expect(await neu()).not.toBe(id);
	});

	it('nimmt, was zwei Leute zugleich tun', async () => {
		const id = await neu();
		await Promise.all(Array.from({ length: 8 }, (_, i) => telefon(id, { art: 'wiegen', g: 10 + i, name: `Gewürz ${String.fromCharCode(65 + i)}` })));
		expect((await dokument_lesen(id))!.dokument.schritte).toMatchObject([{ zutaten: { length: 8 } }]);
	});

	it('rechnet nachgeholte Handlungen auf ihre Zeit', async () => {
		const id = await neu();
		const jetzt = Date.now();
		await telefon(id, { art: 'verb', verb: 'Backen', her_ms: 40 * MIN }, jetzt);
		await telefon(id, { art: 'schritt_fertig', her_ms: 10 * MIN }, jetzt);
		expect((await aufnahme_lesen(id))!.dokument.schritte[0].dauer_s).toBe(30 * 60);
	});

	it('nimmt mehrere Handlungen nacheinander zurück, auch das Beenden', async () => {
		await meldung(w, { art: 'aufnahme_beginnen', id: hex() });
		const id = (await stand()).aufnahme!.rezept;
		await waage('wiegen', { g: 503, name: 'Mehl' });
		await waage('verb', { verb: 'Kneten' });
		const s = (await stand()).aufnahme!;
		await telefon(id, { art: 'umbenennen', zutat: s.zutaten[0].id, name: 'Dinkelmehl' });
		await waage('beenden');
		const lage = async () => {
			const a = (await aufnahme_lesen(id))!;
			return [a.lage.phase, a.dokument.schritte[0]?.text, a.dokument.schritte[0]?.zutaten[0]?.menge];
		};
		expect(await lage()).toEqual(['durchsehen', 'Dinkelmehl kneten.', 500]);
		await telefon(id, { art: 'zurueck' });
		expect(await lage()).toEqual(['laeuft', 'Dinkelmehl kneten.', 503]);
		await waage('zurueck');
		expect(await lage()).toEqual(['laeuft', 'Mehl kneten.', 503]);
		const nochmal = hex();
		await waage('zurueck', {}, nochmal);
		await waage('zurueck', {}, nochmal);
		expect((await stand()).aufnahme!.ansicht).toBe('verb');
		await waage('zurueck');
		const leer = (await stand()).aufnahme!;
		// Auch die Waage geht mit: Das Gewicht liegt wieder ungewogen da, und die nächste Zutat tariert neu.
		expect(leer).toMatchObject({ ansicht: 'wiegen', schritt: null, zurueck: false, tara: { nr: 2, g: -503 } });
		expect((await waage('zurueck')).status).toBe(200);
	});

	it('nennt der Waage beim Zurücknehmen das Gewicht genau dieser Zutat', async () => {
		await neu();
		await waage('wiegen', { g: 503, name: 'Mehl' });
		await waage('verb', { verb: 'Kneten' });
		await waage('wiegen', { g: 100, name: 'Butter' });
		const tara = async () => {
			await waage('zurueck');
			return (await stand()).aufnahme!.tara;
		};
		expect(await tara()).toEqual({ nr: 3, g: -100 });
		// Das Verb hat nichts gewogen: Die Waage bleibt, wo sie ist.
		expect(await tara()).toEqual({ nr: 3, g: -100 });
		expect(await tara()).toEqual({ nr: 4, g: -503 });
	});

	it('nimmt den Namen, der beim Druck dastand, auch wenn die Vorschläge inzwischen andere sind', async () => {
		await vorrat_anlegen('Hackfleisch', 500, 'g');
		await vorrat_anlegen('Mehl', 1000, 'g');
		await neu();
		await legen(1000);
		const [vorher] = (await stand()).aufnahme!.vorschlaege;
		await legen(500);
		expect((await stand()).aufnahme!.vorschlaege[0]).not.toBe(vorher);
		expect((await waage('wiegen', { g: 500, name: vorher })).status).toBe(200);
		expect((await stand()).aufnahme!.zutaten).toMatchObject([{ name: vorher, menge: 500 }]);
	});

	it('verwirft mit nur_leer nur, wenn nichts eingetragen ist', async () => {
		const id = await neu();
		// Eingetragen, fotografiert, lange gewartet und alles zurückgenommen: Es steht wieder nichts darin.
		const t0 = Date.now() - 60 * MIN;
		const foto = uuid();
		await telefon(id, { art: 'verb', verb: 'Kneten' }, t0);
		await schrittbild_speichern(id, new Uint8Array([1]), 'image/jpeg', foto);
		await telefon(id, { id: foto, art: 'foto', bild: foto }, t0 + 40 * MIN);
		await waage('zurueck');
		await waage('zurueck');
		// Die Waage zeigt noch das Leere, da trägt am Telefon jemand etwas ein.
		await telefon(id, { art: 'wiegen', g: 500, name: 'Mehl' });
		expect(await waage('verwerfen', { nur_leer: true })).toEqual({ status: 409, body: { fehler: 'Inzwischen ist etwas eingetragen.' } });
		expect((await stand()).aufnahme!.zutaten).toHaveLength(1);

		await waage('zurueck');
		expect((await waage('verwerfen', { nur_leer: true })).status).toBe(200);
		expect(await dokument_lesen(id)).toBeNull();
	});

	it('zählt beim Durchsehen die Schritte, auch wenn danach noch etwas nachkommt', async () => {
		const id = await neu();
		await waage('verb', { verb: 'Schneiden' });
		await waage('verb', { verb: 'Anbraten' });
		await waage('wiegen', { g: 300, name: 'Reis' });
		await waage('beenden');
		const s = (await stand()).aufnahme!;
		const { schritte } = (await dokument_lesen(id))!.dokument;
		expect(s).toMatchObject({ ansicht: 'durchsehen', nr: schritte.length, schritt: null, zutaten: [] });
		expect(s.titel).not.toBe('');
		await telefon(id, { art: 'verb', verb: 'Servieren' });
		expect((await stand()).aufnahme).toMatchObject({ ansicht: 'durchsehen', nr: schritte.length + 1, schritt: null });
	});

	it('nimmt nichts zurück, was inzwischen jemand im Editor geschrieben hat', async () => {
		const id = await neu();
		await telefon(id, { art: 'verb', verb: 'Kneten' });
		const s = (await dokument_lesen(id))!;
		s.dokument.schritte[0].text = 'Lange kneten.';
		await dokument_sichern(id, s.dokument, s.version, anna.id, 'bearbeitet');
		const sicht = (await telefon(id, { art: 'zurueck' }))!;
		expect(sicht.zurueck).toBeNull();
		expect(sicht.dokument.schritte[0].text).toBe('Lange kneten.');
	});

	it('meldet live, aber nicht an die Schnittstelle, und verwerfen räumt alles weg', async () => {
		const gehoert: string[] = [];
		const aus = zuhoeren_ereignisse((e) => gehoert.push(e.art));
		const id = await neu();
		await telefon(id, { art: 'wiegen', g: 5 });
		aus();
		expect(gehoert).toContain('aufnahme');
		expect(await aufnahme_nachricht(id, { id: uuid(), art: 'verwerfen' }, anna.id)).toEqual({ ende: null });
		expect(await db.select().from(rezept)).toEqual([]);
		expect(await aufnahme_holen(id)).toEqual({ ende: null });
		expect(await aufnahme_holen(uuid())).toBeNull();
	});

	it('nimmt Gesprochenes und geglättete Sätze an und in einem Zug zurück', async () => {
		const id = await neu();
		const satz = { art: 'satz', text: 'Tomaten dazugeben, köcheln.', zutaten: [{ name: 'Tomaten', menge: 800, einheit: 'g' }, { name: 'Salz' }], sekunden: 2700 };
		const s = (await telefon(id, satz))!.dokument.schritte[0];
		expect(s).toMatchObject({ dauer_s: 2700, platz: 'herd', zutaten: [{ name: 'Tomaten', menge: 800 }, { name: 'Salz', menge: null }] });
		expect(new Set(s.zutaten.map((z) => z.id)).size).toBe(2);
		await telefon(id, { art: 'verb', verb: 'Pürieren' });
		const [eins, zwei] = (await aufnahme_lesen(id))!.dokument.schritte;
		// Den zweiten Satz hat inzwischen jemand anders geschrieben: Er bleibt.
		const saetze = [{ schritt: eins.id, alt: eins.text, neu: 'Tomaten dazugeben und köcheln.' }, { schritt: zwei.id, alt: 'Etwas anderes.', neu: 'Weg.' }];
		expect((await telefon(id, { art: 'saetze', saetze }))!.dokument.schritte.map((x) => x.text)).toEqual(['Tomaten dazugeben und köcheln.', zwei.text]);
		expect((await telefon(id, { art: 'zurueck' }))!.dokument.schritte[0].text).toBe(eins.text);
		await telefon(id, { art: 'zurueck' });
		expect((await telefon(id, { art: 'zurueck' }))!.dokument.schritte.flatMap((x) => x.zutaten)).toEqual([]);
	});

	it('hält vor dem Glätten genau eine Fassung fest, und sie bleibt nach „Fertig“', async () => {
		const id = await neu();
		await telefon(id, { art: 'satz', text: 'Die Tomaten dann dazu tun.' });
		await telefon(id, { art: 'satz', text: 'So dann noch umrühren und mehr.' });
		const texte = async () => (await aufnahme_lesen(id))!.dokument.schritte.map((s) => s.text);
		const alt = await texte();
		const [eins, zwei] = (await aufnahme_lesen(id))!.dokument.schritte;
		await telefon(id, { art: 'saetze', saetze: [{ schritt: eins.id, alt: eins.text, neu: 'Tomaten dazugeben.' }] });
		await telefon(id, { art: 'saetze', saetze: [{ schritt: zwei.id, alt: zwei.text, neu: 'Umrühren und mehr.' }] });
		await aufnahme_nachricht(id, { id: uuid(), art: 'fertig', titel: 'Soße' }, anna.id);
		const fassungen = await db.select().from(rezeptFassung).where(eq(rezeptFassung.rezeptId, id));
		expect(fassungen.map((f) => [f.name, f.inhalt.schritte.map((s) => s.text)])).toEqual([['Vor dem Glätten', alt]]);
	});

	it('lehnt Unverständliches ab', async () => {
		const id = await neu();
		const senden = (body: unknown) =>
			stand_post({ params: { id }, locals: { benutzer: anna }, request: new Request('http://styr.test/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) } as any);
		for (const n of [{}, { id: uuid(), art: 'tanzen' }, { id: uuid(), art: 'wiegen', g: 'viel' }, { id: 'x', art: 'beenden' }, { id: uuid(), art: 'benennen', zutat: 'y', name: 'Mehl' }, { id: uuid(), art: 'satz', text: 'Rühren', zutaten: 'Mehl' }, { id: uuid(), art: 'saetze', saetze: [null] }])
			expect((await senden(n)).status).toBe(400);
		expect((await senden({ id: uuid(), art: 'benennen', zutat: uuid(), name: 'Mehl' })).status).toBe(409);
	});
});

describe('Was die Waage nicht darf', () => {
	it('macht aus einem Entwurf vom Editor keine Aufnahme und löscht ihn nicht', async () => {
		const entwurf = await rezept_anlegen({ ...neues_dokument('Sonntagsbrot'), schritte: [neuer_schritt({ text: 'Teig kneten.' })] }, { wer: anna.id, entwurf: true });
		expect((await meldung(w, { art: 'aufnahme_beginnen', id: hex(), rezept: entwurf })).status).toBe(409);
		expect(await db.select().from(aufnahme)).toEqual([]);
		// Am Telefon begonnen, steigt sie ein, löschen darf sie ihn trotzdem nicht.
		await aufnahme_beginnen({ id: uuid(), rezept: entwurf }, anna.id);
		expect((await meldung(w, { art: 'aufnahme_beginnen', id: hex(), rezept: entwurf })).status).toBe(200);
		expect((await waage('verwerfen')).status).toBe(409);
		expect((await dokument_lesen(entwurf))!.dokument.titel).toBe('Sonntagsbrot');
	});

	it('ein falsch getyptes Feld gilt nie als fehlend', async () => {
		await meldung(w, { art: 'aufnahme_beginnen', id: hex() });
		await waage('wiegen', { g: 500, name: 'Mehl' });
		const davor = await stand();
		const s = davor.aufnahme!.schritt!.id;
		for (const [art, felder] of [
			['verwerfen', { nur_leer: 'true' }], ['verwerfen', { nur_leer: 1 }], ['verwerfen', { nur_leer: null }], ['wiegen', { g: 5, name: 7 }], ['wiegen', { g: 5, name: 'x'.repeat(121) }],
			['wiegen', { g: 5, dazu: 'ja' }], ['wiegen', { g: 5, schritt: 'zwei' }], ['wiegen', { g: 5, tara_nr: '1' }], ['zutat', { name: 'Öl', menge: '2' }], ['zutat', { name: 'Öl', menge: 2, einheit: 4 }],
			['schritt_fertig', { schritt: 3 }], ['loeschen', { schritt: s, zutat: 'x' }], ['fertig', { runden: 'nein' }], ['fertig', { titel: 5 }]
		] as const)
			expect((await waage(art, felder)).status, `${art} ${JSON.stringify(felder)}`).toBe(400);
		for (const n of [{ art: 'gewicht', g: 5, stabil: 'ja' }, { art: 'gewicht', g: 5, ueberlast: 0 }, { art: 'angebot', id: hex(), g: 5, auftrag: 7 }, { art: 'zustand', akku: '80' }, { art: 'aufnahme_beginnen', id: hex(), rezept: 5 }])
			expect((await meldung(w, n)).status, JSON.stringify(n)).toBe(400);
		expect((await stand()).aufnahme).toMatchObject({ zutaten: davor.aufnahme!.zutaten });
		const id = davor.aufnahme!.rezept;
		for (const n of [{ art: 'verwerfen', nur_leer: 'true' }, { art: 'verwerfen', nur_gleich: 1 }, { art: 'wiegen', g: 5, dazu: 1 }, { art: 'wiegen', g: 5, tara_nr: 'x' }, { art: 'runden' }, { art: 'zurueck', ziel: 5 }, { art: 'uebernehmen', stand: '1' }])
			await expect(telefon(id, n), JSON.stringify(n)).rejects.toThrow('Unverständlich.');
		expect(await dokument_lesen(id)).not.toBeNull();
	});

	it('dasselbe Gewicht zählt einmal, gleich ob an der Waage oder am Telefon bestätigt', async () => {
		await meldung(w, { art: 'aufnahme_beginnen', id: hex() });
		await legen(503);
		const id = (await stand()).aufnahme!.rezept;
		const { tara_nr } = waage_sicht().aufnahme!;
		expect((await stand()).aufnahme!.tara.nr).toBe(tara_nr);
		const erste = hex();
		expect((await waage('wiegen', { g: 503, name: 'Mehl', tara_nr }, erste)).status).toBe(200);
		await expect(telefon(id, { art: 'wiegen', g: 503, name: 'Mehl', tara_nr })).rejects.toMatchObject({ status: 409, message: 'Das ist schon eingetragen.' });
		// Dieselbe Meldung noch einmal ist keine zweite.
		waage_vergessen();
		abmelden = waage_verbinden(w, () => {});
		expect((await waage('wiegen', { g: 503, name: 'Mehl', tara_nr }, erste)).status).toBe(200);
		const zweite = (await stand()).aufnahme!.tara.nr;
		await telefon(id, { art: 'wiegen', g: 7, name: 'Hefe', tara_nr: zweite });
		expect((await waage('wiegen', { g: 7, name: 'Hefe', tara_nr: zweite })).status).toBe(409);
		// Ohne die Nummer wie bisher.
		await waage('wiegen', { g: 10, name: 'Salz' });
		expect((await stand()).aufnahme!.zutaten.map((z) => [z.name, z.menge])).toEqual([['Mehl', 503], ['Hefe', 7], ['Salz', 10]]);
	});
});

describe('Ein Gewicht, das spät ankommt', () => {
	it('gibt der Zutat ohne Namen seinen, auch von der Waage, und nur einmal', async () => {
		await meldung(w, { art: 'aufnahme_beginnen', id: hex() });
		const id = (await stand()).aufnahme!.rezept;
		await telefon(id, { art: 'wiegen', g: 503, tara_nr: 0 });
		const meldet = hex();
		const wiegen = () => waage('wiegen', { g: 503, name: 'Mehl', tara_nr: 0 }, meldet);
		expect((await wiegen()).status).toBe(409);
		expect((await stand()).aufnahme!.zutaten).toMatchObject([{ name: 'Mehl', menge: 503 }]);
		expect((await stand()).aufnahme!.tara.nr).toBe(1);
		await waage('zurueck');
		expect((await stand()).aufnahme!.zutaten).toMatchObject([{ name: 'Zutat 1', menge: 503 }]);
		expect((await stand()).aufnahme!.tara.nr).toBe(1);
		// Ging nur die Antwort verloren, kommt dieselbe Meldung noch einmal.
		expect((await wiegen()).status).toBe(409);
		expect((await stand()).aufnahme!.zutaten).toMatchObject([{ name: 'Zutat 1' }]);
	});

	it('beim Nachkochen geht es damit an die Zutat des Rezepts', async () => {
		const original = await rezept_anlegen({ ...neues_dokument('Teig'), schritte: [neuer_schritt({ text: 'Mehl sieben.', zutaten: [neue_zutat({ name: 'Mehl', menge: 500, einheit: 'g' })] })] }, { wer: anna.id });
		await meldung(w, { art: 'aufnahme_beginnen', id: hex(), rezept: original });
		await waage('wiegen', { g: 620, tara_nr: 0 });
		await expect(telefon((await stand()).aufnahme!.rezept, { art: 'wiegen', g: 620, name: 'Mehl', tara_nr: 0 })).rejects.toMatchObject({ status: 409 });
		expect((await stand()).aufnahme!.zutaten).toMatchObject([{ name: 'Mehl', menge: 620, gemessen: true }]);
	});

	it('zählt nur zu der Null, zu der es gehört', async () => {
		const wiegt = (g: number, tara_nr?: number) => meldung(w, { art: 'gewicht', g, stabil: true, ueberlast: false, tara_nr });
		await meldung(w, { art: 'aufnahme_beginnen', id: hex() });
		await wiegt(503, 0);
		expect(waage_sicht().gewicht).toMatchObject({ g: 503 });
		await waage('wiegen', { g: 503, name: 'Mehl', tara_nr: 0 });
		expect(waage_sicht().gewicht).toBeNull();
		expect(await wiegt(503, 0)).toMatchObject({ status: 200 });
		expect(waage_sicht().gewicht).toBeNull();
		await wiegt(7, 1);
		expect(waage_sicht().gewicht).toMatchObject({ g: 7 });
		// Ältere Firmware nennt keine Nummer.
		await wiegt(8);
		expect(waage_sicht().gewicht).toMatchObject({ g: 8 });
		await aufnahme_nachricht((await stand()).aufnahme!.rezept, { id: uuid(), art: 'verwerfen' }, anna.id);
		await stand();
		await wiegt(9, 0);
		expect(waage_sicht().gewicht).toMatchObject({ g: 9 });
	});
});

describe('Nachkochen', () => {
	const anlegen = () =>
		rezept_anlegen(
			{
				...neues_dokument('Pizzateig'),
				schritte: [
					neuer_schritt({ text: 'Mehl und Salz mischen.', zutaten: [neue_zutat({ name: 'Mehl', menge: 500, einheit: 'g' }), neue_zutat({ name: 'Salz', menge: 10, einheit: 'g' })] }),
					neuer_schritt({ text: 'Teig kneten.', dauer_s: 600 })
				]
			},
			{ wer: anna.id }
		);

	it('für andere Portionen sagen Satz und Zeile dasselbe', async () => {
		const original = await rezept_anlegen(
			{
				...neues_dokument('Biskuit'),
				portionen: 4,
				schritte: [
					neuer_schritt({ text: '2 Eier trennen, 1 Ei verquirlen.', zutaten: [neue_zutat({ name: 'Eier', menge: 3 })] }),
					neuer_schritt({ text: '100 g Zucker schlagen, 50 g Zucker darüberstreuen.', zutaten: [neue_zutat({ name: 'Zucker', menge: 150, einheit: 'g', skaliert: false })] })
				]
			},
			{ wer: anna.id }
		);
		const { dokument } = (await dokument_lesen(await aufnahme_beginnen({ id: uuid(), rezept: original, portionen: 8 }, anna.id)))!;
		expect(dokument.schritte.map((s) => [s.text, s.zutaten[0].menge])).toEqual([
			['4 Eier trennen, 2 Eier verquirlen.', 6],
			['100 g Zucker schlagen, 50 g Zucker darüberstreuen.', 150]
		]);
	});

	it('ändert das Original erst beim Übernehmen, dann als neue Fassung', async () => {
		const original = await anlegen();
		const davor = await dokument_lesen(original);
		await meldung(w, { art: 'aufnahme_beginnen', id: hex(), rezept: original }, Date.now() - 30 * MIN);
		let s = (await stand()).aufnahme!;
		expect(s).toMatchObject({ art: 'nachkochen', titel: 'Pizzateig', ansicht: 'uhr', zutaten: [{ name: 'Mehl', menge: 500, gemessen: false }, { name: 'Salz' }] });
		// Gefragt wird zuerst nach dem, was das Rezept noch verlangt.
		await legen(620);
		expect((await stand()).aufnahme!.vorschlaege[0]).toBe('Mehl');
		await waage('wiegen', { g: 620, name: 'Mehl' });
		await legen(11);
		expect((await stand()).aufnahme!.vorschlaege[0]).toBe('Salz');
		await waage('wiegen', { g: 10, name: 'Salz' });
		await waage('schritt_fertig', {}, hex(), Date.now() - 20 * MIN);
		s = (await stand()).aufnahme!;
		expect(s).toMatchObject({ nr: 2, schritt: { text: 'Teig kneten.', dauer_ms: 600_000 } });
		await waage('beenden');
		expect((await stand()).aufnahme).toMatchObject({ ansicht: 'durchsehen', anders: 3 });
		expect((await waage('fertig')).status).toBe(409);
		expect(await dokument_lesen(original)).toEqual(davor);

		const sicht = (await aufnahme_holen(s.rezept)) as any;
		const v = sicht.sicht.abweichungen as { id: string; name: string; alt: string; neu: string }[];
		expect(v.map((x) => [x.name, x.alt, x.neu])).toEqual([['Mehl', '500 g', '620 g'], ['Zeit', '', '10 Min.'], ['Zeit', '10 Min.', '20 Min.']]);
		const mit = [v[0].id, v[2].id];
		expect(await aufnahme_nachricht(s.rezept, { id: uuid(), art: 'uebernehmen', mit, stand: sicht.sicht.abweichungen_stand }, anna.id)).toEqual({ ende: original });
		const nachher = (await dokument_lesen(original))!;
		expect(nachher.dokument).toMatchObject({ titel: 'Pizzateig', schritte: [{ dauer_s: null, zutaten: [{ menge: 620, gemessen: null }, { menge: 10 }] }, { dauer_s: 1200 }] });
		expect(await fassungen_lesen(original)).toHaveLength(1);
		expect(await db.select().from(rezept)).toHaveLength(1);
	});

	it('bestätigt jemand nur eine Markierung, gilt das auch am Rezept', async () => {
		const [eins, zwei] = [neuer_schritt({ text: 'Mehl sieben.' }), neuer_schritt({ text: 'Backen.' })];
		const original = await rezept_anlegen({ ...neues_dokument('Teig'), schritte: [eins, zwei], fraglich: [eins.id, zwei.id] }, { wer: anna.id });
		const antwort = await beginnen_post({ locals: { benutzer: anna }, request: new Request('http://styr.test/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: uuid(), rezept: original }) }) } as any);
		const { rezept: id } = (await antwort.json()) as { rezept: string };
		const kopie = (await dokument_lesen(id))!;
		expect(kopie.dokument.fraglich).toHaveLength(2);
		await dokument_sichern(id, { ...kopie.dokument, fraglich: [kopie.dokument.schritte[1].id] }, kopie.version, anna.id, 'bearbeitet');
		await telefon(id, { art: 'beenden' });
		expect(await aufnahme_nachricht(id, { id: uuid(), art: 'verwerfen', nur_gleich: true }, anna.id)).toEqual({ ende: original });
		expect((await dokument_lesen(original))!.dokument).toMatchObject({ titel: 'Teig', fraglich: [zwei.id] });
		expect(await dokument_lesen(id)).toBeNull();
	});

	it('neue Fotos wandern mit ins Rezept', async () => {
		const original = await anlegen();
		const antwort = await beginnen_post({
			locals: { benutzer: anna },
			request: new Request('http://styr.test/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: uuid(), rezept: original }) })
		} as any);
		const id = (await antwort.json()).rezept;
		const foto = uuid();
		await db.insert(rezeptSchrittBild).values({ id: foto, rezeptId: id, daten: new Uint8Array([1, 2, 3]), groesse: 3 });
		await telefon(id, { art: 'foto', bild: foto });
		const sicht = (await telefon(id, { art: 'beenden' }))!;
		await aufnahme_nachricht(id, { id: uuid(), art: 'uebernehmen', mit: sicht.abweichungen.map((x) => x.id), stand: sicht.abweichungen_stand }, anna.id);
		const bild = (await dokument_lesen(original))!.dokument.schritte[0].bildId!;
		expect(bild).not.toBe(foto);
		expect(await db.select({ r: rezeptSchrittBild.rezeptId, id: rezeptSchrittBild.id }).from(rezeptSchrittBild)).toEqual([{ r: original, id: bild }]);
	});

	it('lässt sich als Variante sichern oder verwerfen, zwei Leute steigen in dieselbe ein', async () => {
		const original = await anlegen();
		await meldung(w, { art: 'aufnahme_beginnen', id: hex(), rezept: original });
		const id = (await stand()).aufnahme!.rezept;
		await meldung(w, { art: 'aufnahme_beginnen', id: hex(), rezept: original });
		expect(await db.select().from(aufnahme)).toHaveLength(1);
		await waage('wiegen', { g: 700, name: 'Mehl' });
		await waage('wiegen', { g: 21, name: 'Hefe' });
		await aufnahme_nachricht(id, { id: uuid(), art: 'fertig' }, anna.id);
		const variante = (await dokument_lesen(id))!;
		expect(variante).toMatchObject({ entwurf: false, varianteVon: original, dokument: { titel: 'Pizzateig (Variante)' } });
		expect(variante.dokument.schritte[0].zutaten.map((z) => [z.name, z.menge])).toEqual([['Mehl', 700], ['Salz', 10], ['Hefe', 20]]);
		expect((await dokument_lesen(original))!.version).toBe(1);

		await meldung(w, { art: 'aufnahme_beginnen', id: hex(), rezept: original });
		await waage('verwerfen');
		expect((await dokument_lesen(original))!.version).toBe(1);
		expect(await db.select().from(rezeptFassung)).toEqual([]);
	});
});

describe('Was die Waage bekommt', () => {
	/** Zählt wie kern/json.c: jeder Wert und jeder Schlüssel ist eine Marke. */
	const marken = (x: unknown): number =>
		Array.isArray(x) ? 1 + x.reduce<number>((n, y) => n + marken(y), 0) : x && typeof x === 'object' ? 1 + Object.values(x).reduce<number>((n, y) => n + 1 + marken(y), 0) : 1;

	it('alte Firmware merkt nichts, und auch neben einem großen Kochschritt passt alles in ihren Puffer', async () => {
		const lang = (n: number) => 'Ä'.repeat(n);
		const r = await rezept_anlegen(
			{
				...neues_dokument('Groß'),
				schritte: [
					neuer_schritt({ text: lang(1900), zutaten: Array.from({ length: 40 }, (_, i) => neue_zutat({ name: `${lang(80)}${i}`, menge: 100 + i, einheit: 'g' })) })
				]
			},
			{ wer: null }
		);
		geraet_beginnen(r);
		const { aufnahme: ohne, nr: _, ...vorher } = await stand();
		expect(ohne).toBeUndefined();
		const id = await neu();
		for (let i = 0; i < 12; i++) await telefon(id, { art: 'zutat_dazu', name: `${lang(150)}${i}`, menge: 1.234, einheit: lang(20) });
		for (const verb of ['Köcheln', 'Backen', 'Ruhen', 'Kochen', 'Mischen']) await telefon(id, { art: 'verb', verb });
		await legen(100);
		const mit = await stand();
		expect(new TextEncoder().encode(JSON.stringify(mit)).length).toBeLessThan(8192);
		expect(marken(mit)).toBeLessThan(768);
		// Dieselben Felder wie bisher, gekürzt nur dort, wo die Firmware ohnehin abschneidet.
		expect(mit.kochen).toMatchObject({ rezept: { id: r }, seite: vorher.kochen!.seite, seiten: vorher.kochen!.seiten });
		expect(mit.kochen!.wiegen).toHaveLength(12);
		expect(mit.vorrat).toBeNull();
		expect(mit.fassungen).toEqual(vorher.fassungen);
		// Blättern geht wie immer.
		expect((await meldung(w, { art: 'weiter', id: hex(), seite: 0 })).status).toBe(200);
		expect((await stand()).kochen!.seite).toBe(1);
	});

	it('die Aufnahme geht dem Kochen vor, solange sie läuft', async () => {
		const r = await rezept_anlegen({ ...neues_dokument('Suppe'), schritte: [neuer_schritt({ text: 'Kochen.' })] }, { wer: null });
		geraet_beginnen(r);
		await stand();
		expect(waage_sicht().kochen).toMatchObject({ rezeptId: r });
		const id = await neu();
		await stand();
		expect(waage_sicht()).toMatchObject({ kochen: null, aufnahme: { rezeptId: id } });
		await aufnahme_nachricht(id, { id: uuid(), art: 'verwerfen' }, anna.id);
		await stand();
		expect(waage_sicht()).toMatchObject({ kochen: { rezeptId: r }, aufnahme: null });
	});

	it('schickt nichts, solange nur die Uhr läuft', async () => {
		const id = await neu();
		await telefon(id, { art: 'verb', verb: 'Kneten' });
		const { nr } = await stand();
		await new Promise((r) => setTimeout(r, 5));
		expect((await stand()).nr).toBe(nr);
	});

	it('eine vergessene Aufnahme belegt die Waage nicht', async () => {
		const id = await neu();
		await db.update(aufnahme).set({ zuletztAm: new Date(Date.now() - 13 * 60 * MIN) }).where(eq(aufnahme.rezeptId, id));
		expect(await laufende_aufnahme()).toBeNull();
		expect(await aufnahme_lesen(id)).not.toBeNull();
	});

	it('nimmt einen gekürzten Vorschlag als den ganzen Namen', async () => {
		const name = `Dinkelvollkornmehl ${'ä'.repeat(60)}`;
		await vorrat_anlegen(name, 500, 'g');
		await meldung(w, { art: 'aufnahme_beginnen', id: hex() });
		await legen(500);
		const s = (await stand()).aufnahme!;
		expect(s.vorschlaege[0]).toMatch(/^Dinkelvollkornmehl .*…$/);
		await waage('wiegen', { g: 500, name: s.vorschlaege[0] });
		expect((await dokument_lesen(s.rezept))!.dokument.schritte[0].zutaten[0].name).toBe(name);
	});

	it('sucht Namen für die Tastatur', async () => {
		await vorrat_anlegen('Milch', 1, 'l');
		const holen = async (q: string) => (await namen_get({ url: new URL(`http://styr.test/?q=${encodeURIComponent(q)}`), locals: { waage: w } } as any)).json();
		expect(await holen('mil')).toEqual({ namen: ['Milch'], eigener: 'Mil' });
		expect(await holen('milch')).toEqual({ namen: ['Milch'], eigener: null });
	});
});
