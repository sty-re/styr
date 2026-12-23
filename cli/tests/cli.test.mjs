/** Argumente, Ausgabe und Adressen der CLI. Den Weg zum Server prüft docs/mcp-cli.md › Prüfen. */
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { adresse_lesen, unverschluesselt } from '../lib/anmelden.mjs';
import { befehl_finden, eingabe_lesen, optionen_trennen } from '../lib/argumente.mjs';
import { als_json, anzeige_zeigen, melden, zeile } from '../lib/ausgabe.mjs';
import { befehl_hilfe, gruppe_hilfe, hilfe } from '../lib/hilfe.mjs';

const text = { type: 'string' };
const b = (name, properties = {}, required = []) => ({ name, gruppe: name.split('.')[0], eingabe: { type: 'object', properties, required } });
const eintragen = b('liste.eintragen', { eingabe: text, notiz: text, doppelt: { type: 'boolean' } }, ['eingabe']);
const buchen = b('vorrat.buchen', { menge: { type: 'number' }, vorrat: text, ort: { type: ['string', 'null'] } }, ['menge']);
const zutat = b('rezepte.zutat_hinzufuegen', { rezept: text, eingabe: text }, ['rezept', 'eingabe']);
const BEFEHLE = [b('liste.zeigen', { laden: text }), eintragen, buchen, zutat, b('rezepte.zeigen', { rezept: text }, ['rezept']), b('rezepte.liste', { suche: text })];
const ordner = mkdtempSync(join(tmpdir(), 'styr-cli-'));
const datei = (name, inhalt) => {
	writeFileSync(join(ordner, name), inhalt);
	return join(ordner, name);
};

test('findet Befehle mit Leerzeichen, Punkt, Bindestrich und Umlaut', () => {
	for (const worte of [['rezepte', 'zutat-hinzufügen'], ['rezepte.zutat_hinzufuegen']]) assert.equal(befehl_finden(BEFEHLE, worte).befehl, zutat);
	assert.equal(befehl_finden(BEFEHLE, ['liste', '--laden', 'aldi']).befehl.name, 'liste.zeigen');
	assert.equal(befehl_finden(BEFEHLE, ['rezepte']).befehl.name, 'rezepte.liste');
	assert.throws(() => befehl_finden(BEFEHLE, ['liste', 'foo']), { code: 2 });
});

test('verteilt Wörter auf Pflichtfelder und hängt lose Wörter ans letzte', async () => {
	assert.deepEqual(await eingabe_lesen(eintragen, ['2', 'l', 'Milch', '--doppelt']), { eingabe: '2 l Milch', doppelt: true });
	assert.deepEqual(await eingabe_lesen(zutat, ['Dal', '250', 'g', 'Linsen']), { rezept: 'Dal', eingabe: '250 g Linsen' });
	assert.deepEqual(await eingabe_lesen(buchen, ['-1,5', '--vorrat=Milch', '--ort=']), { menge: -1.5, vorrat: 'Milch', ort: null });
	assert.deepEqual(await eingabe_lesen(BEFEHLE[0], ['aldi']), { laden: 'aldi' });
	const warten = b('rezepte.schritt_aendern', { wartet_auf: { type: ['array', 'null'], items: text } });
	assert.deepEqual(await eingabe_lesen(warten, ['--wartet-auf', '1', '--wartet-auf', '3']), { wartet_auf: ['1', '3'] });
	assert.deepEqual(await eingabe_lesen(warten, ['--wartet-auf=']), { wartet_auf: [] });
	await assert.rejects(eingabe_lesen(buchen, ['viel']), { code: 2 });
	await assert.rejects(eingabe_lesen(buchen, ['1', 'zu', 'viel']), { code: 2 });
	await assert.rejects(eingabe_lesen(eintragen, []), /Es fehlt: eingabe/);
	await assert.rejects(eingabe_lesen(eintragen, ['Milch', '--notiz', '--doppelt']), /braucht einen Wert/);
});

test('liest lange Texte und Antworten anderer Befehle aus Dateien', async () => {
	const lang = b('rezepte.bearbeiten', { rezept: text, anleitung: text }, ['rezept']);
	assert.deepEqual(await eingabe_lesen(lang, ['Dal', '--anleitung-datei', datei('a.txt', 'Eins.\n\nZwei.\n')]), { rezept: 'Dal', anleitung: 'Eins.\n\nZwei.' });
	const zurueck = b('liste.wiederherstellen', { zeilen: { type: 'array', items: { type: 'object' } } }, ['zeilen']);
	const antwort = datei('weg.json', '{"geloescht":[{"id":"1"}],"mehr":1}');
	assert.deepEqual(await eingabe_lesen(zurueck, ['--zeilen-datei', antwort]), { zeilen: [{ id: '1' }] });
});

test('schickt nur echte Bilder los', async () => {
	const setzen = b('rezepte.bild_setzen', { rezept: text, bild: { type: 'string', contentEncoding: 'base64' } }, ['rezept', 'bild']);
	const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
	assert.equal((await eingabe_lesen(setzen, ['Dal', datei('b.png', png)])).bild, png.toString('base64'));
	await assert.rejects(eingabe_lesen(setzen, ['Dal', datei('id_rsa', '-----BEGIN OPENSSH PRIVATE KEY-----')]), /kein Bild/);
});

test('nimmt Geheimes nicht als Argument und wiederholt es nicht', async () => {
	const pw = b('profil.passwort_aendern', { alt: { type: 'string', writeOnly: true } }, ['alt']);
	for (const worte of [['--alt', 'hunter2'], ['--alt=hunter2'], ['hunter2']]) {
		await assert.rejects(eingabe_lesen(pw, worte), (f) => f.code === 2 && !f.message.includes('hunter2'));
	}
	assert.deepEqual(await eingabe_lesen(pw, ['--alt-datei', datei('pw', 'hunter2\n')]), { alt: 'hunter2' });
});

test('trennt gemeinsame Optionen ab', () => {
	assert.deepEqual(optionen_trennen(['liste', '--json', '--ids', 'eintragen', '--', '--json']), { optionen: { json: true, ids: true }, worte: ['liste', 'eintragen', '--', '--json'] });
});

test('zeigt Sätze und Tabellen, IDs nur auf Wunsch und dann ganz', () => {
	const id = '662440d3-7fe7-4ea5-8b11-cc1c95c9d9e9';
	const bloecke = [{ text: 'Milch steht jetzt auf der Liste.', id }, { spalten: ['Posten', 'Menge'], zeilen: [{ werte: [`Milch\x1b[2J\x07 ${'x'.repeat(80)}`, '2 l'], id }] }];
	const ohne = anzeige_zeigen(bloecke, { breite: 60 });
	assert.ok(!ohne.includes(id));
	assert.match(ohne, /^Milch steht jetzt auf der Liste\.\n\nPosten +Menge\nMilch/);
	const mit = anzeige_zeigen(bloecke, { ids: true, breite: 60 });
	assert.equal(mit.split(id).length, 3);
	for (const t of [ohne, mit]) {
		assert.doesNotMatch(t, /[\x00-\x09\x0b-\x1f]/);
		assert.ok(t.split('\n').every((z) => z.length <= 60));
	}
	// Ein Schritt bricht unter seinem Text um, nicht unter der Nummer.
	assert.equal(anzeige_zeigen([{ text: '3.  Tomaten dazugeben und köcheln' }], { breite: 20 }), '3.  Tomaten\n    dazugeben und\n    köcheln');
});

test('nimmt immer https, http nur ausgeschrieben, und warnt dann', () => {
	for (const roh of ['styr.example.net/', 'localhost.example.org', '10.example.org', '192.168.1.20:3000', '[2001:db8::1]']) {
		assert.match(adresse_lesen(roh), /^https:/);
	}
	assert.equal(adresse_lesen('http://styr.example.net/'), 'http://styr.example.net');
	assert.throws(() => adresse_lesen('https://'), { code: 2 });
	for (const a of ['http://localhost.example.org', 'http://10.example.org', 'http://192.168.1.20', 'http://[2001:db8::1]']) assert.ok(unverschluesselt(a), a);
	for (const a of ['https://styr.example.net', 'http://localhost:3000', 'http://127.0.0.1', 'http://[::1]:3000']) assert.ok(!unverschluesselt(a), a);
});

test('schreibt nichts vom Server mit Steuerzeichen ins Terminal, auch keine Feldnamen und Hilfetexte', () => {
	const boese = '\x1b[2J\x9b31m\u202eneg';
	const b = { name: `x.${boese}`, gruppe: 'x', beschreibung: boese, zerstoerend: true, eingabe: { type: 'object', properties: { [boese]: { type: 'string', enum: [boese], description: boese } }, required: [] } };
	const alles = [befehl_hilfe(b), gruppe_hilfe([b], 'x'), hilfe([b]), anzeige_zeigen([{ text: boese, id: boese }, { spalten: [boese], zeilen: [{ werte: [boese], id: boese }] }], { ids: true })];
	const geschrieben = [];
	const { stdout, stderr } = process;
	const echt = [stdout.write, stderr.write];
	stdout.write = stderr.write = (t) => geschrieben.push(t) > 0;
	try {
		for (const t of alles) (zeile(t), melden(t));
	} finally {
		[stdout.write, stderr.write] = echt;
	}
	assert.equal(geschrieben.length, 8);
	for (const t of geschrieben) assert.doesNotMatch(t, /[\x00-\x09\x0b-\x1f\x7f-\x9f\u202e]/);
	// JSON bleibt dasselbe, nur ohne die Zeichen selbst.
	assert.doesNotMatch(als_json({ [boese]: boese }), /[\x1b\x9b\u202e]/);
	assert.deepEqual(JSON.parse(als_json({ [boese]: boese })), { [boese]: boese });
});

test('zeigt Geheimes in der Hilfe nie als Argument', () => {
	const h = befehl_hilfe(b('profil.passwort_aendern', { alt: { type: 'string', writeOnly: true }, neu: { type: 'string', writeOnly: true } }, ['alt', 'neu']));
	assert.doesNotMatch(h, /<alt>|<neu>|--alt <|--neu </);
	assert.match(h, /verdeckt abgefragt/);
	assert.match(h, /--alt-datei -/);
});
