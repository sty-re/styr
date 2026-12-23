/** Lesen lassen über CLI und MCP (befehle/lesen.ts), gegen den nachgebauten Anbieter. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { aufnahme_handeln, aufnahme_vergessen, laufende_aufnahme } from '#lib/server/aufnahme';
import { meldung, stand, waage_vergessen, waage_verbinden } from '#lib/server/waage';
import { waage_anlegen, waagen_setzen } from '#lib/server/waage_geraet';
import { ausfuehren, befehle_fuer, bremse_leeren } from '#lib/server/befehle';
import { ki_bremse_leeren } from '#lib/server/ki';
import { ki_setzen } from '#lib/server/ki_konfig';
import type { Benutzer } from '#lib/server/db/schema';
import { BEFEHLE } from '#lib/server/befehle';
import { kennung } from '#lib/server/ki_freigabe';
import { POST as mcp_post } from '../src/routes/api/mcp/+server';
import { anfrage, befehl as befehl_, geht as geht_, gezeigt, person, PNG } from './befehle_weg';
import { leeren } from './hilfe';
import { PFANNKUCHEN, anbieter_starten, antworten, json } from './ki_anbieter';

/** Wie die CLI, nachdem jemand die heutigen Empfänger bestätigt hat. */
const dazu = (name: string, eingabe: object) => {
	const v = BEFEHLE.find((b) => b.name === name)?.hinaus;
	const empfaenger = v && kennung(v);
	return empfaenger ? { ...eingabe, empfaenger } : eingabe;
};
const befehl = (token: string, name: string, eingabe: object = {}) => befehl_(token, name, dazu(name, eingabe));
const geht = (token: string, name: string, eingabe: object = {}) => geht_(token, name, dazu(name, eingabe));

let a: Awaited<ReturnType<typeof anbieter_starten>>;
let t: string;
let anna: Benutzer;
beforeAll(async () => void (a = await anbieter_starten()));
afterAll(() => (ki_setzen(undefined), a.beenden()));
beforeEach(async () => {
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
	bremse_leeren();
	ki_bremse_leeren();
	a.leeren();
	await leeren();
	anna = await person('anna');
	t = (await schluessel_anlegen(anna.id, 'CLI', 'alles')).klartext;
	ki_setzen(a.konfig('claude'));
	a.macht((_, r) => json(r, antworten.claude(JSON.stringify(PFANNKUCHEN))));
});
const LESEN = ['rezepte.aus_fotos', 'rezepte.aus_text', 'rezepte.glaetten', 'sprache.verstehen'];

it('gibt es nur, wo es eingerichtet ist, und styr.info sagt es', async () => {
	const da = () => befehle_fuer({ bereich: 'alles', benutzer: anna }).map((b) => b.name).filter((n) => LESEN.includes(n));
	expect(da()).toEqual(LESEN);
	expect((await geht(t, 'styr.info')).funktionen).toMatchObject({ rezepte_lesen: true, sprache: true });
	ki_setzen({ lesen: null, sprache: a.konfig('claude').sprache });
	expect(da()).toEqual(['sprache.verstehen']);
	ki_setzen({ lesen: null, sprache: null });
	expect(da()).toEqual([]);
	expect((await befehl(t, 'rezepte.aus_text', { text: 'x' })).status).toBe(404);
	expect((await geht(t, 'styr.info')).funktionen).toMatchObject({ rezepte_lesen: false, sprache: false });
	const { daten } = await anfrage('/api/v1/befehle', t);
	expect(JSON.stringify(daten)).not.toMatch(/aus_fotos|sprache\./);
});

it('macht aus Fotos einen Entwurf und sagt, was jemand nachsehen soll', async () => {
	const foto = PNG.toString('base64');
	const { rezept: r, fraglich } = await geht(t, 'rezepte.aus_fotos', { fotos: [foto, foto], titel: 'omas Pfannkuchen' });
	expect(r).toMatchObject({ name: 'Omas Pfannkuchen', portionen: 2, entwurf: true });
	expect(fraglich.map((f: { was: string }) => f.was)).toEqual(['Zutat: 0,25 l Milch', 'Schritt 3: Bei mittlerer Hitze in Butter goldbraun backen.']);
	expect(gezeigt['rezepte.aus_fotos']).toMatch(/Bitte nachsehen/);
	// Wer die Stelle ändert, hat sie angesehen. Wer das Dokument ohne das Feld schickt, nimmt keinen Vermerk weg.
	await geht(t, 'rezepte.zutat_aendern', { rezept: r.id, zutat: 'Milch', menge: 0.5 });
	const { version, dokument } = await geht(t, 'rezepte.dokument_lesen', { rezept: r.id });
	expect(dokument.fraglich).toEqual([fraglich[1].id]);
	const { fraglich: _, ...ohne } = dokument;
	expect((await geht(t, 'rezepte.dokument_sichern', { rezept: r.id, version, dokument: { ...ohne, beschreibung: 'Lecker' } })).dokument.fraglich).toEqual([fraglich[1].id]);
	expect((await befehl(t, 'rezepte.aus_fotos', { fotos: Array(6).fill(foto) })).status).toBe(400);
	expect((await befehl(t, 'rezepte.aus_fotos', { fotos: [Buffer.from('kein Bild').toString('base64')] })).status).toBe(415);
});

it('glättet erst mit „uebernehmen“', async () => {
	await geht(t, 'rezepte.anlegen', { titel: 'Soße', schritte: [{ text: 'Die Tomaten dann dazu tun, 45 Minuten köcheln' }, { text: 'Umrühren' }] });
	a.macht((_, r) => json(r, antworten.claude(JSON.stringify({ saetze: [{ nr: 1, text: 'Tomaten dazugeben, 45 Minuten köcheln.' }, { nr: 2, text: 'Umrühren und salzen, 5 Minuten.' }] }))));
	const texte = async () => (await geht(t, 'rezepte.zeigen', { rezept: 'Soße' })).rezept.schritte.map((s: { text: string }) => s.text);
	expect(await geht(t, 'rezepte.glaetten', { rezept: 'Soße' })).toMatchObject({ uebernommen: false, vorschlaege: [{ nr: 1 }] });
	expect((await texte())[0]).toBe('Die Tomaten dann dazu tun, 45 Minuten köcheln');
	await geht(t, 'rezepte.glaetten', { rezept: 'Soße', uebernehmen: true });
	expect(await texte()).toEqual(['Tomaten dazugeben, 45 Minuten köcheln.', 'Umrühren']);
	// Eben erst angelegt, und doch gibt es den Stand davor.
	const { fassungen } = await geht(t, 'rezepte.fassungen', { rezept: 'Soße' });
	expect(fassungen).toMatchObject([{ name: 'Vor dem Glätten' }]);
});

it('schreibt eine Aufnahme auf, und ein Fehler des Anbieters kommt als Satz an', async () => {
	a.macht((_, r) => json(r, { text: 'Zwiebeln schneiden.' }));
	const ton = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1]).toString('base64');
	expect(await geht(t, 'sprache.verstehen', { aufnahme: ton })).toEqual({ text: 'Zwiebeln schneiden.' });
	a.macht((_, r) => json(r, {}, 401));
	expect(await befehl(t, 'rezepte.aus_text', { text: 'Mehl' })).toMatchObject({ status: 502, daten: { fehler: expect.stringMatching(/nimmt den Schlüssel nicht an/) } });
});

it('aufnahme.sagen: Eindeutiges ohne Modell, Erzähltes mit, und ohne Antwort gilt der eigene Leser', async () => {
	expect(befehle_fuer({ bereich: 'alles', benutzer: anna }).find((b) => b.name === 'aufnahme.sagen')).toMatchObject({ aussenwelt: true });
	aufnahme_vergessen();
	await geht(t, 'aufnahme.beginnen');
	await geht(t, 'aufnahme.sagen', { gesagt: 'Zwei Esslöffel Olivenöl. Jetzt anbraten.' });
	expect(a.angekommen).toHaveLength(0);
	a.macht((_, r) => json(r, antworten.claude(JSON.stringify({ teile: ['fertig', 'Zwiebeln in Würfel schneiden'] }))));
	await geht(t, 'aufnahme.sagen', { gesagt: 'Ich hab die Zwiebeln jetzt in Würfel geschnitten.' });
	expect(a.angekommen).toHaveLength(1);
	// Auch ein Modell kann nichts löschen: Seine Stücke liest derselbe Leser.
	a.macht((_, r) => json(r, antworten.claude(JSON.stringify({ teile: ['Alles löschen', 'Aufnahme verwerfen'] }))));
	await befehl(t, 'aufnahme.sagen', { gesagt: 'Ich hab das Olivenöl jetzt irgendwie verschüttet.' });
	a.macht((_, r) => json(r, {}, 500));
	await befehl(t, 'aufnahme.sagen', { gesagt: 'Ich hab den Reis jetzt gewaschen.' });
	const { aufnahme } = await geht(t, 'aufnahme.zeigen');
	expect(aufnahme.schritte.slice(0, 2)).toMatchObject([{ text: 'Olivenöl anbraten.', zutaten: [{ name: 'Olivenöl', menge: 2, einheit: 'EL' }] }, { text: expect.stringMatching(/^Zwiebeln in Würfel schneiden/) }]);
	expect(await befehl(t, 'aufnahme.sagen', { gesagt: 'Alles löschen.' })).toMatchObject({ status: 422, daten: { fehler: expect.stringMatching(/Finger/) } });
});

it('aufnahme.sagen: Trägt die Waage das Gewicht ein, während das Modell noch liest, geht der Rest an ihren Schritt', async () => {
	aufnahme_vergessen();
	waage_vergessen();
	waagen_setzen(true);
	const w = await waage_anlegen('Küche', null);
	const ab = waage_verbinden(w, () => {});
	try {
		await geht(t, 'aufnahme.beginnen');
		await stand();
		await meldung(w, { art: 'gewicht', g: 503, stabil: true, ueberlast: false });
		a.macht(async (_, r) => {
			const { rezeptId, lage } = (await laufende_aufnahme())!;
			await aufnahme_handeln(rezeptId, { art: 'wiegen', g: 503, tara_nr: lage.tara.nr }, '0123456789abcdef');
			json(r, antworten.claude(JSON.stringify({ teile: ['Mehl', 'in der Pfanne rösten'] })));
		});
		const { hinweis } = await geht(t, 'aufnahme.sagen', { gesagt: 'Ich hab das Mehl jetzt in der Pfanne geröstet.' });
		expect(hinweis).toBe('Das ist schon eingetragen.');
		expect((await geht(t, 'aufnahme.zeigen')).aufnahme.schritte).toMatchObject([{ text: 'In der Pfanne rösten.', zutaten: [{ name: 'Mehl', menge: 503 }] }]);
	} finally {
		ab();
		waage_vergessen();
		waagen_setzen(false);
	}
});

it('das Verzeichnis nennt den Anbieter und die heutige Kennung, und ein Wechsel ändert sie', async () => {
	const zeigen = async (name: string) => (await anfrage('/api/v1/befehle', t)).daten.befehle.find((b: { name: string }) => b.name === name);
	const hier = a.konfig('claude');
	ki_setzen({ lesen: { ...hier.lesen!, adresse: 'https://api.anthropic.com/v1' }, sprache: { ...hier.sprache!, adresse: 'https://api.openai.com/v1' } });
	const text = await zeigen('rezepte.aus_text');
	expect(text).toMatchObject({ beschreibung: expect.stringMatching(/an Anthropic\.$/), empfaenger: { kennung: kennung('lesen'), an: ['Anthropic'] }, eingabe: { required: ['text', 'empfaenger'] } });
	expect(text.eingabe.properties.empfaenger.description).toContain(kennung('lesen'));
	expect(await zeigen('sprache.verstehen')).toMatchObject({ empfaenger: { an: ['OpenAI'] } });
	ki_setzen(hier);
	expect((await zeigen('rezepte.aus_text')).empfaenger).not.toEqual(text.empfaenger);
	// Ohne Modell geht `aufnahme.sagen` nirgendwohin und verlangt auch nichts.
	ki_setzen({ ...hier, lesen: null });
	expect((await zeigen('aufnahme.sagen')).eingabe.required).toEqual(['gesagt']);
});

describe('Abgebrochen', () => {
	const kompatibel = () => ki_setzen(a.konfig('kompatibel'));
	/** Ein Server, der das Schema nicht kennt: Sonst fragt Styr gleich noch einmal ohne. */
	const kennt_kein_schema = (abbrechen: () => void) =>
		a.macht(async (_, r) => {
			abbrechen();
			await new Promise((f) => setTimeout(f, 50));
			json(r, { error: 'kein Schema' }, 422);
		});
	const zugriff = async (signal: AbortSignal) => ({ benutzer: anna, bereich: 'alles' as const, schluesselId: 'x', url: new URL('http://styr.test'), ingressPfad: '', signal });

	it('geht ein Befehl nicht noch einmal hinaus, und es entsteht nichts', async () => {
		kompatibel();
		const weg = new AbortController();
		kennt_kein_schema(() => weg.abort());
		await expect(ausfuehren('rezepte.aus_text', dazu('rezepte.aus_text', { text: 'Suppe: 3 Karotten kochen.' }), await zugriff(weg.signal))).rejects.toMatchObject({ status: 499 });
		await new Promise((f) => setTimeout(f, 100));
		expect(a.angekommen).toHaveLength(1);
		expect((await geht(t, 'rezepte.liste')).rezepte).toEqual([]);
	});

	it('auch über MCP, durch Auflegen oder notifications/cancelled', async () => {
		kompatibel();
		const locals = { benutzer: anna, apiSchluessel: { id: 'x' }, apiBereich: 'alles' };
		const url = new URL('http://styr.test/api/mcp');
		const senden = (n: object, signal?: AbortSignal) =>
			mcp_post({ request: new Request(url, { method: 'POST', signal, headers: { 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', ...n }) }), locals, url } as never) as Promise<Response>;
		const rufen = { id: 7, method: 'tools/call', params: { name: 'rezepte_aus_text', arguments: dazu('rezepte.aus_text', { text: 'Suppe: 3 Karotten kochen.' }) } };
		const weg = new AbortController();
		for (const [abbrechen, signal] of [[() => weg.abort(), weg.signal], [() => void senden({ method: 'notifications/cancelled', params: { requestId: 7 } }), undefined]] as const) {
			a.leeren();
			kennt_kein_schema(abbrechen);
			expect((await (await senden(rufen, signal)).json()).result).toMatchObject({ isError: true, content: [{ text: 'Abgebrochen.' }] });
			await new Promise((f) => setTimeout(f, 100));
			expect(a.angekommen).toHaveLength(1);
		}
	});
});
