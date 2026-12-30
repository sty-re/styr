/**
 * Hinaus geht nur, was jemand mit genau diesen Empfängern gesehen hat
 * (lib/server/ki_freigabe.ts). Hier steht jeder Weg nach draußen: Kommt ein
 * neuer dazu, wird das hier rot, bis er durch die Freigabe geht oder
 * begründet keine braucht.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { BEFEHLE, bremse_leeren } from '#lib/server/befehle';
import { privat } from '#lib/server/abruf';
import { ki_bremse_leeren, schicken } from '#lib/server/ki';
import { Freigabe, freigeben, kennung } from '#lib/server/ki_freigabe';
import { ki_setzen } from '#lib/server/ki_konfig';
import type { Benutzer } from '#lib/server/db/schema';
import { neuer_schritt, neues_dokument } from '#lib/rezept_dokument';
import { befehl, person, PNG } from './befehle_weg';
import { leeren } from './hilfe';
import { PFANNKUCHEN, anbieter_starten, antworten, json } from './ki_anbieter';

const dateien = (ordner: string): string[] =>
	readdirSync(ordner, { recursive: true, withFileTypes: true })
		.filter((d) => d.isFile() && /\.(?:ts|svelte)$/.test(d.name))
		.map((d) => `${d.parentPath}/${d.name}`.replaceAll('\\', '/').replace(/^.*?src\//, 'src/'));
const SERVER = [...dateien('src/lib/server'), ...dateien('src/routes').filter((d) => d.endsWith('.ts')), 'src/hooks.server.ts'];
const ohne_kommentare = (d: string) => readFileSync(d, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const mit = (muster: RegExp) => SERVER.filter((d) => muster.test(ohne_kommentare(d))).sort();

/** Alles, womit der Server jemanden anspricht, und warum es keine Freigabe braucht. */
const NACH_DRAUSSEN: Record<string, string> = {
	'src/lib/server/abgleich.ts': 'Anmeldung beim eigenen OIDC-Anbieter',
	'src/lib/server/absender.ts': 'spricht niemanden an, zählt nur Adressen zusammen (isIPv6)',
	'src/lib/server/anbieter.ts': 'Anmeldung beim eigenen OIDC-Anbieter',
	'src/lib/server/bild_abruf.ts': 'das Profilbild unter der Adresse, die der eigene OIDC-Anbieter nennt',
	'src/lib/server/ha-sync.ts': 'eigenes Home Assistant aus HA_BASIS: die Einkaufsliste',
	'src/lib/server/ki_konfig.ts': 'spricht niemanden an, prüft nur Adressen (isIP, DNS)',
	'src/lib/server/ki.ts': 'FREIGABE: die einzige Tür zu einem Anbieter',
	'src/lib/server/abruf.ts': 'Rezept von einem Link, den jemand eingibt, und Open Food Facts: nur Adresse oder Strichcode',
	'src/lib/server/auth.ts': 'Anmeldung beim eigenen OIDC-Anbieter',
	'src/lib/server/klopfen.ts': 'Pleje und Kvit nebenan: nur unter der Adresse, die sich aus der eigenen ergibt',
	'src/lib/server/kvit.ts': 'Kvit, vom Haushalt selbst verbunden: sein Schlüssel und der Wink, dass getrennt ist',
	'src/lib/server/metriken.ts': 'eigener Metrikserver aus METRIK_URL',
	'src/lib/server/pflege.ts': 'Pleje, vom Haushalt selbst verbunden',
	'src/lib/server/push.ts': 'Mitteilungen an Geräte, die jemand angemeldet hat',
	'src/lib/server/verbund.ts': 'Pleje, vom Haushalt selbst verbunden'
};

/** Jeder Weg im Browser, der bei einem Anbieter endet. */
const TON = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2]);
const als_json = (koerper: object): RequestInit => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(koerper) });
const fotos = () => {
	const f = new FormData();
	f.append('foto', new Blob([PNG]), 'a.png');
	return { body: f };
};
const ROUTEN: Record<string, (() => RequestInit)[]> = {
	'src/routes/rezepte/lesen/+server.ts': [fotos, () => als_json({ text: 'Mehl' })],
	'src/routes/rezepte/glaetten/+server.ts': [() => als_json({ dokument: { ...neues_dokument('X'), schritte: [neuer_schritt({ text: 'Salzen.' })] } })],
	'src/routes/rezepte/sprache/+server.ts': [() => ({ headers: { 'content-type': 'audio/webm' }, body: TON })],
	'src/routes/rezepte/sprache/zerlegen/+server.ts': [() => als_json({ text: 'Salz' })]
};
const BEFEHL_EINGABEN: Record<string, object> = {
	'rezepte.aus_fotos': { fotos: [PNG.toString('base64')] },
	'rezepte.aus_text': { text: 'Mehl' },
	'rezepte.glaetten': { rezept: 'Soße' },
	'sprache.verstehen': { aufnahme: TON.toString('base64') },
	'aufnahme.sagen': { gesagt: 'Ich hab die Zwiebeln kleingeschnitten.' }
};
/** Module, deren Aufruf bei einem Anbieter endet. */
const FRAGT = /#lib\/server\/(?:ki_rezept|saetze_glaetten|sprache|gesprochen|ki)'|'\.\.\/(?:ki_rezept|saetze_glaetten|sprache|gesprochen|ki)'/;
const RUFT = /\b(?:rezept_von_fotos|rezept_aus_text|saetze_glaetten|verstehen|gesagtes_deuten|gesagtes_zerlegen|fragen|schicken)\)?\(/;

describe('Alle Wege nach draußen', () => {
	it('stehen hier, und nur einer führt zu einem Anbieter', () => {
		// Ohne die Kopfzeilen `sec-fetch-…`.
		const da = mit(/(?<![\w.']|\bsec-)fetch\b(?!'|:|\?:)|\bnew (?:WebSocket|EventSource)\(|from '(?:node:https?|node:http2|node:net|node:tls|node:dgram|undici|openid-client|web-push|ws)'/);
		expect(da, 'Ein neuer Weg nach draußen: durch schicken() in ki.ts, oder hier begründen').toEqual(Object.keys(NACH_DRAUSSEN).sort());
		// Adresse und Schlüssel der Anbieter kennt nur, wer durch die Freigabe geht oder nur zeigt, ob etwas eingerichtet ist (haushalt.ts).
		expect(mit(/\bki_konfig\(\)/)).toEqual(['src/lib/server/haushalt.ts', 'src/lib/server/ki.ts', 'src/lib/server/ki_freigabe.ts', 'src/lib/server/ki_hinweis.ts', 'src/lib/server/ki_konfig.ts', 'src/lib/server/sprache.ts']);
		expect(mit(/\bschicken\(/).filter((d) => /ki'|ki\.ts/.test(d) || /from '\.\/ki'/.test(ohne_kommentare(d)))).toEqual(['src/lib/server/ki.ts', 'src/lib/server/sprache.ts']);
		expect(mit(/new Freigabe\(/)).toEqual(['src/lib/server/ki_freigabe.ts']);
	});

	it('jede Route und jeder Befehl davon ist unten durchgespielt', () => {
		expect(SERVER.filter((d) => d.startsWith('src/routes') && FRAGT.test(ohne_kommentare(d))).sort()).toEqual(Object.keys(ROUTEN).sort());
		expect(BEFEHLE.filter((b) => b.hinaus).map((b) => b.name).sort()).toEqual(Object.keys(BEFEHL_EINGABEN).sort());
		expect(BEFEHLE.filter((b) => !b.hinaus && RUFT.test(b.tun.toString())).map((b) => b.name)).toEqual([]);
	});
});

describe('Ohne passende Empfänger', () => {
	let a: Awaited<ReturnType<typeof anbieter_starten>>;
	let anna: Benutzer;
	let t: string;
	beforeAll(async () => void (a = await anbieter_starten()));
	afterAll(() => (ki_setzen(undefined), a.beenden()));
	beforeEach(async () => {
		for (const art of ['log', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		a.leeren();
		bremse_leeren();
		ki_bremse_leeren();
		await leeren();
		anna = await person('anna');
		t = (await schluessel_anlegen(anna.id, 'CLI', 'alles')).klartext;
		ki_setzen(a.konfig('claude'));
		a.macht((_, r) => json(r, antworten.claude(JSON.stringify(PFANNKUCHEN))));
	});
	/** Die Kennungen von gestern, als beides woanders lief. */
	const gestern = () => {
		const heute = a.konfig('claude');
		ki_setzen({ lesen: { ...heute.lesen!, adresse: 'http://10.1.2.3/v1' }, sprache: { ...heute.sprache!, adresse: 'http://10.1.2.3/v1' } });
		const k = (['lesen', 'sprache', 'aufschreiben'] as const).map((v) => kennung(v)!);
		ki_setzen(heute);
		return k;
	};

	it.each(Object.keys(ROUTEN))('schickt %s nichts', async (datei) => {
		const { POST } = await import(`../${datei}`);
		for (const ziel of [null, '', ...gestern()])
			for (const init of ROUTEN[datei]) {
				const { headers = {}, ...rest } = init();
				const request = new Request('http://styr.test/x', { method: 'POST', ...rest, headers: { ...(headers as object), ...(ziel === null ? {} : { 'x-styr-ziel': ziel }) } });
				const r: Response = await POST({ request, locals: { benutzer: anna } });
				expect([r.status, Object.keys(await r.json())]).toEqual([409, ['hinweis']]);
			}
		expect(a.angekommen).toHaveLength(0);
	});

	it.each(Object.keys(BEFEHL_EINGABEN))('schickt %s nichts und sagt, an wen es heute ginge', async (name) => {
		const eingabe = BEFEHL_EINGABEN[name];
		const heute = kennung(BEFEHLE.find((b) => b.name === name)!.hinaus!);
		for (const empfaenger of [undefined, '', ...gestern()]) {
			const r = await befehl(t, name, { ...eingabe, ...(empfaenger === undefined ? {} : { empfaenger }) });
			expect(r).toMatchObject({ status: 409, daten: { fehler: expect.stringContaining(heute!), empfaenger: { kennung: heute, an: [], satz: 'Das bleibt im eigenen Netz.' } } });
		}
		expect(a.angekommen).toHaveLength(0);
	});

	it('eine Freigabe lässt sich nicht selbst ausstellen, und sie gilt nur für die gezeigten Empfänger', async () => {
		expect(() => new Freigabe(Symbol('nur freigeben()') as never, 'lesen')).toThrow(/nur freigeben/);
		const f = await freigeben(['lesen'], kennung('lesen'));
		const o = { freigabe: f, zeit_ms: 1000, variable: 'X', modell: 'x' };
		await expect(schicken('http://woanders.invalid/v1', { headers: {}, body: '{}' }, o)).rejects.toMatchObject({ status: 409 });
		await expect(schicken(`${a.adresse}/x`, { headers: {}, body: '{}' }, { ...o, freigabe: undefined as never })).rejects.toThrow(TypeError);
		expect(a.angekommen).toHaveLength(0);
	});
});

it('Adressen im eigenen Netz, auch als IPv6 geschrieben, sind von außen nicht zu holen', () => {
	for (const ip of ['10.0.0.1', '127.0.0.1', '100.64.0.1', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:c0a8:105']) expect(privat(ip), ip).toBe(true);
	for (const ip of ['8.8.8.8', '100.128.0.1', '172.32.0.1', '2606:4700::1111', '::ffff:808:808']) expect(privat(ip), ip).toBe(false);
});
