/** Das Programm als Ganzes, gegen einen nachgestellten Server: Wohin geht der Schlüssel, und welche Dateien verlassen den Rechner? */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STYR = fileURLToPath(new URL('../styr.mjs', import.meta.url));
const SCHLUESSEL = `styr_${'a'.repeat(32)}`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const basis = mkdtempSync(join(tmpdir(), 'styr-programm-'));
const frei = join(basis, 'frei');
const privat = join(basis, 'privat');

const bild = { type: 'string', contentEncoding: 'base64', contentMediaType: 'image/*' };
const werkzeug = (name, properties) => ({ name, gruppe: name.split('.')[0], eingabe: { type: 'object', properties } });
const TON = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1]);
/** Was der Server heute als Empfänger nennt. */
let empfaenger = { kennung: 'k-1', an: ['Anthropic'], satz: 'Das geht an Anthropic.' };
const BEFEHLE = [
	{ ...werkzeug('rezepte.aus_text', { text: { type: 'string' }, empfaenger: { type: 'string' } }), get empfaenger() { return empfaenger; } },
	werkzeug('rezepte.aus_fotos', { fotos: { type: 'array', items: bild, maxItems: 2 } }),
	werkzeug('sprache.verstehen', { aufnahme: { ...bild, contentMediaType: 'audio/*' } }),
	werkzeug('rezepte.bild_setzen', { rezept: { type: 'string' }, bild }), werkzeug('liste.eintragen', { eingabe: { type: 'string' } })
];

/** Was beim Server ankam. */
let anfragen = [];
let server;
let adresse;
before(async () => {
	mkdirSync(frei);
	mkdirSync(privat);
	writeFileSync(join(frei, 'foto.png'), PNG);
	writeFileSync(join(frei, 'notiz.txt'), 'geheim');
	writeFileSync(join(frei, 'ton.webm'), TON);
	writeFileSync(join(frei, 'riesig.png'), Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]));
	writeFileSync(join(privat, 'ausweis.png'), PNG);
	// Verknüpfte Ordner gehen unter Windows auch ohne Adminrechte.
	symlinkSync(privat, join(frei, 'verweis'), 'junction');
	server = createServer((req, res) => {
		let text = '';
		req.on('data', (d) => (text += d));
		req.on('end', () => {
			anfragen.push({ url: req.url, schluessel: req.headers.authorization, koerper: text ? JSON.parse(text) : null });
			res.setHeader('content-type', 'application/json');
			if (req.url === '/api/v1/befehle') return res.end(JSON.stringify({ version: '1', bereich: 'alles', person: 'Anna', befehle: BEFEHLE }));
			if (req.url.startsWith('/api/v1/befehle/')) return res.end(JSON.stringify({ befehl: 'x', ergebnis: { eingetragen: 0 }, anzeige: [{ text: 'Es fehlt nichts.', id: 'id-1' }] }));
			res.end(JSON.stringify({ jsonrpc: '2.0', id: 0, result: { ok: true } }));
		});
	});
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	adresse = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
	server.close();
	// Erst der Verweis selbst, dann der Rest: So geht nie etwas durch ihn hindurch.
	rmSync(join(frei, 'verweis'), { force: true, recursive: false });
	rmSync(basis, { recursive: true, force: true });
});

function styr(argumente, eingabe = '', umgebung = {}) {
	return new Promise((fertig) => {
		const k = spawn(process.execPath, [STYR, ...argumente], { env: { ...process.env, STYR_KONFIG: join(basis, 'konfig'), STYR_ADRESSE: '', STYR_SCHLUESSEL: '', ...umgebung } });
		let aus = '';
		let fehler = '';
		k.stdout.on('data', (d) => (aus += d));
		k.stderr.on('data', (d) => (fehler += d));
		k.on('close', (code) => fertig({ code, aus, fehler }));
		k.stdin.end(eingabe);
	});
}

test('schickt den Schlüssel nie über http, wenn das nicht dasteht', async () => {
	anfragen = [];
	const ohne = await styr(['anmelden', adresse.replace('http://', ''), '--schluessel-stdin'], SCHLUESSEL);
	assert.equal(ohne.code, 5);
	assert.deepEqual(anfragen, []);
	assert.match(ohne.fehler, /http:\/\/ ausschreiben/);

	const mit = await styr(['anmelden', adresse, '--schluessel-stdin'], SCHLUESSEL);
	assert.equal(mit.code, 0, mit.fehler);
	assert.equal(anfragen[0].schluessel, `Bearer ${SCHLUESSEL}`);
});

test('zeigt Menschen den Satz vom Server, IDs mit --ids und Daten mit --json', async () => {
	const zugang = { STYR_ADRESSE: adresse, STYR_SCHLUESSEL: SCHLUESSEL };
	const zeigen = async (...mehr) => (await styr(['liste', 'eintragen', '--eingabe', 'Milch', ...mehr], '', zugang)).aus;
	assert.equal(await zeigen(), 'Es fehlt nichts.\n');
	assert.equal(await zeigen('--ids'), 'Es fehlt nichts.\nID id-1\n');
	assert.deepEqual(JSON.parse(await zeigen('--json')), { eingetragen: 0 });
});

/** Schickt Nachrichten durch `styr mcp` und gibt die Antworten nach Id zurück. */
async function mcp(nachrichten, ...argumente) {
	const r = await styr(['mcp', ...argumente], nachrichten.map((n) => (typeof n === 'string' ? n : JSON.stringify(n))).join('\n'), { STYR_ADRESSE: adresse, STYR_SCHLUESSEL: SCHLUESSEL });
	assert.equal(r.code, 0, r.fehler);
	return r.aus.trim().split('\n').map((z) => JSON.parse(z));
}
const setzen = (id, wert, { name = 'rezepte_bild_setzen', feld = 'bild' } = {}) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: { [feld]: wert } } });
const url = (...teile) => pathToFileURL(join(...teile)).href;

test('gibt über MCP von selbst keine Datei her', async () => {
	anfragen = [];
	const [a] = await mcp([setzen(1, url(frei, 'foto.png'))]);
	assert.match(a.error.message, /gesperrt.*--dateien/);
	assert.ok(!anfragen.some((x) => x.url.startsWith('/api/mcp')));
});

test('liest mit --dateien nur Passendes aus dem Ordner', async () => {
	anfragen = [];
	const faelle = [
		[setzen(1, url(privat, 'ausweis.png')), /nicht im freigegebenen Ordner/],
		[setzen(2, `${pathToFileURL(frei).href}/../privat/ausweis.png`), /nicht im freigegebenen Ordner/],
		[setzen(3, url(frei, 'verweis', 'ausweis.png')), /führt aus dem freigegebenen Ordner hinaus/],
		[setzen(4, 'file://boese.example/freigabe/x.png'), /nicht im freigegebenen Ordner/],
		[setzen(5, url(frei, 'riesig.png')), /zu groß/],
		[setzen(6, url(frei, 'notiz.txt')), /kein Bild/],
		[setzen(7, url(frei, 'verweis')), /hinaus|keine Datei/],
		[setzen(8, url(frei, 'foto.png'), { name: 'gibt_es_nicht' }), /Werkzeug.*gibt es nicht/]
	];
	const antworten = await mcp(faelle.map(([n]) => n), '--dateien', frei);
	for (const [n, satz] of faelle) assert.match(antworten.find((a) => a.id === n.id)?.error?.message ?? 'ging durch', satz);
	assert.ok(!anfragen.some((x) => x.url.startsWith('/api/mcp')));

	// Außerhalb der gewählten Bereiche gibt es das Werkzeug nicht.
	const [eng] = await mcp([setzen(1, url(frei, 'foto.png'))], '--dateien', frei, '--bereiche', 'liste');
	assert.match(eng.error.message, /gibt es nicht/);

	const [gut, text] = await mcp([setzen(1, url(frei, 'foto.png')), setzen(2, url(frei, 'foto.png'), { name: 'liste_eintragen', feld: 'eingabe' })], '--dateien', frei).then((l) => l.sort((a, b) => a.id - b.id));
	assert.ok(gut.result && text.result);
	const an = anfragen.filter((x) => x.url === '/api/mcp').map((x) => x.koerper.params.arguments);
	assert.ok(an.some((x) => x.bild === PNG.toString('base64')));
	// In einem Textfeld bleibt es Text.
	assert.ok(an.some((x) => x.eingabe === url(frei, 'foto.png')));
});

test('liest nach unverständlichen Zeilen weiter', async () => {
	const antworten = await mcp(['null', '7', '[]', '{"id":3}', 'kaputt', { jsonrpc: '2.0', id: 9, method: 'ping' }]);
	assert.deepEqual(antworten.map((a) => a.error?.code ?? a.id), [-32600, -32600, -32600, -32600, -32700, 9]);
	assert.equal(antworten[3].id, 3);
});

test('mehrere Fotos und Aufnahmen gehen durch dieselbe Prüfung', async () => {
	anfragen = [];
	const fotos = (id, ...x) => setzen(id, x, { name: 'rezepte_aus_fotos', feld: 'fotos' });
	const aufnahme = (id, x) => setzen(id, x, { name: 'sprache_verstehen', feld: 'aufnahme' });
	const [gut, png] = [url(frei, 'foto.png'), PNG.toString('base64')];
	const faelle = [
		[fotos(1, gut, url(privat, 'ausweis.png')), /nicht im freigegebenen Ordner/],
		[fotos(2, png, url(frei, 'notiz.txt')), /kein Bild/],
		[fotos(3, gut, gut, gut), /höchstens 2/],
		[aufnahme(4, url(frei, 'notiz.txt')), /keine Tonaufnahme/]
	];
	const antworten = await mcp(faelle.map(([n]) => n), '--dateien', frei);
	for (const [n, satz] of faelle) assert.match(antworten.find((a) => a.id === n.id)?.error?.message ?? 'ging durch', satz);
	assert.ok(!anfragen.some((x) => x.url.startsWith('/api/mcp')));
	const [gesperrt] = await mcp([fotos(1, gut)]);
	assert.match(gesperrt.error.message, /gesperrt/);

	await mcp([fotos(1, gut, png), aufnahme(2, url(frei, 'ton.webm'))], '--dateien', frei);
	const an = anfragen.filter((x) => x.url === '/api/mcp').map((x) => x.koerper.params.arguments);
	assert.deepEqual(an.find((x) => x.fotos)?.fotos, [png, png]);
	assert.equal(an.find((x) => x.aufnahme)?.aufnahme, TON.toString('base64'));
});

test('fragt, wohin es geht, und merkt es sich je Server, bis es sich ändert', async () => {
	const zugang = { STYR_ADRESSE: adresse, STYR_SCHLUESSEL: SCHLUESSEL };
	const lesen = (...mehr) => styr(['rezepte', 'aus-text', 'Mehl', ...mehr], '', zugang);
	const gesendet = () => anfragen.filter((x) => x.url.startsWith('/api/v1/befehle/')).map((x) => x.koerper);
	anfragen = [];
	// Ohne Terminal kann niemand antworten: Es geht nichts hinaus, und da steht, wie es geht.
	const ohne = await lesen();
	assert.equal(ohne.code, 1);
	assert.match(ohne.fehler, /geht an Anthropic\..*--empfaenger k-1/s);
	assert.deepEqual(gesendet(), []);
	assert.equal((await lesen('--empfaenger', 'k-1')).code, 0);
	assert.deepEqual(gesendet(), [{ text: 'Mehl', empfaenger: 'k-1' }]);

	// Einmal im Terminal bestätigt.
	process.env.STYR_KONFIG = join(basis, 'konfig');
	const { empfaenger_merken } = await import('../lib/zugang.mjs');
	empfaenger_merken(adresse, 'k-1');
	assert.equal((await lesen()).code, 0);
	assert.equal((await styr(['rezepte', 'aus-text', 'Mehl'], '', { ...zugang, STYR_ADRESSE: adresse.replace('127.0.0.1', 'localhost') })).code, 1);
	empfaenger = { kennung: 'k-2', an: ['OpenAI'], satz: 'Das geht an OpenAI.' };
	const danach = await lesen();
	assert.match(danach.fehler, /geht an OpenAI/);
	assert.equal(gesendet().length, 2);
});

test('HEIC und AVIF sind keine Tonaufnahme', async () => {
	const kopf = (marke) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${marke}`), Buffer.alloc(12)]);
	const { ton_als_base64 } = await import('../lib/bild.mjs');
	for (const marke of ['heic', 'heix', 'mif1', 'avif', 'avis']) assert.throws(() => ton_als_base64(kopf(marke), 'x'), /keine Tonaufnahme/, marke);
	for (const marke of ['M4A ', 'mp42', 'isom', 'iso5']) assert.ok(ton_als_base64(kopf(marke), 'x'), marke);
});
