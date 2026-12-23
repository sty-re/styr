/** Argumente, Ausgabe und Adressen der CLI. Den Weg zum Server prüft docs/mcp-cli.md › Prüfen. */
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { adressen } from '../lib/anmelden.mjs';
import { befehl_finden, eingabe_lesen, optionen_trennen } from '../lib/argumente.mjs';
import { ergebnis_zeigen, tabelle } from '../lib/ausgabe.mjs';

const text = { type: 'string' };
const b = (name, properties = {}, required = []) => ({ name, gruppe: name.split('.')[0], eingabe: { type: 'object', properties, required } });
const eintragen = b('liste.eintragen', { eingabe: text, notiz: text, doppelt: { type: 'boolean' } }, ['eingabe']);
const buchen = b('vorrat.buchen', { menge: { type: 'number' }, vorrat: text, ort: { type: ['string', 'null'] } }, ['menge']);
const zutat = b('rezepte.zutat_hinzufuegen', { rezept: text, eingabe: text }, ['rezept', 'eingabe']);
const BEFEHLE = [b('liste.zeigen', { laden: text }), eintragen, buchen, zutat];
const ordner = mkdtempSync(join(tmpdir(), 'styr-cli-'));
const datei = (name, inhalt) => {
	writeFileSync(join(ordner, name), inhalt);
	return join(ordner, name);
};

test('findet Befehle mit Leerzeichen, Punkt, Bindestrich und Umlaut', () => {
	for (const worte of [['rezepte', 'zutat-hinzufügen'], ['rezepte.zutat_hinzufuegen']]) assert.equal(befehl_finden(BEFEHLE, worte).befehl, zutat);
	assert.equal(befehl_finden(BEFEHLE, ['liste', '--laden', 'aldi']).befehl.name, 'liste.zeigen');
	assert.throws(() => befehl_finden(BEFEHLE, ['liste', 'foo']), { code: 2 });
});

test('verteilt Wörter auf Pflichtfelder und hängt lose Wörter ans letzte', async () => {
	assert.deepEqual(await eingabe_lesen(eintragen, ['2', 'l', 'Milch', '--doppelt']), { eingabe: '2 l Milch', doppelt: true });
	assert.deepEqual(await eingabe_lesen(zutat, ['Dal', '250', 'g', 'Linsen']), { rezept: 'Dal', eingabe: '250 g Linsen' });
	assert.deepEqual(await eingabe_lesen(buchen, ['-1,5', '--vorrat=Milch', '--ort=']), { menge: -1.5, vorrat: 'Milch', ort: null });
	assert.deepEqual(await eingabe_lesen(BEFEHLE[0], ['aldi']), { laden: 'aldi' });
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
	assert.deepEqual(optionen_trennen(['liste', '--json', 'eintragen', '--', '--json']), { optionen: { json: true }, worte: ['liste', 'eintragen', '--', '--json'] });
});

test('zeigt Tabellen ohne Steuerzeichen und kürzt nie die ID', () => {
	const id = '662440d3-7fe7-4ea5-8b11-cc1c95c9d9e9';
	const zeilen = [{ name: `Milch\x1b[2J\x07 ${'x'.repeat(80)}`, id }];
	const t = tabelle(zeilen, ['name', 'id'], 60);
	assert.doesNotMatch(t, /[\x00-\x09\x0b-\x1f]/);
	assert.ok(t.includes(id) && t.split('\n').every((z) => z.length <= 60));
	assert.equal(ergebnis_zeigen({ posten: { name: 'Milch', menge: 1.5 } }, ['name', 'menge']), 'name   menge\nMilch  1,5');
	assert.doesNotMatch(ergebnis_zeigen({ anleitung: 'a\n\x1b]0;x\x07b' }), /\x1b/);
});

test('ergänzt https, http nur im eigenen Netz', () => {
	assert.deepEqual(adressen('styr.example.net/'), ['https://styr.example.net']);
	assert.deepEqual(adressen('192.168.1.20:3000'), ['https://192.168.1.20:3000', 'http://192.168.1.20:3000']);
	assert.deepEqual(adressen('http://styr.example.net'), ['http://styr.example.net']);
	assert.throws(() => adressen('https://'), { code: 2 });
});
