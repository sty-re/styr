/**
 * Ein nachgebauter Anbieter zum Entwickeln und für die Oberflächentests
 * (docs/ki.md): liest nichts, sondern antwortet auf jedes Foto und jeden
 * Text mit demselben Pfannkuchenrezept. Spricht wie ein kompatibler
 * Server, auch für Gesprochenes. Kein Schlüssel, kein Netz.
 *
 *   node werkzeuge/ki-spielen.mjs [Port, Standard 11500]
 *
 * In der .env dazu:
 *   KI_ANBIETER=kompatibel
 *   KI_ADRESSE=http://127.0.0.1:11500/v1
 *   KI_SPRACHE_ADRESSE=http://127.0.0.1:11500/v1
 *
 * Gesprochenes ist immer derselbe Satz, oder was in der Aufnahme als
 * „SAGT:…;“ steht. Steht im Text LANGSAM, dauert es fünf Sekunden; bei KAPUTT kommt ein
 * Fehler.
 */
import { createServer } from 'node:http';

const PORT = Number(process.argv[2]) || 11_500;
const DAUER_MS = 700;

const REZEPT = {
	ist_rezept: true,
	titel: 'Apfelpfannkuchen',
	titel_fraglich: false,
	portionen: 4,
	portionen_fraglich: false,
	dauer_minuten: null,
	quelle: 'Kochbuch, Seite 84',
	hinweise: null,
	schritte: [
		['Mehl, Milch, Eier und Salz glatt rühren.'],
		['Den Teig 20 Minuten ruhen lassen.'],
		['Äpfel schälen und in dünne Spalten schneiden.'],
		['Butter in der Pfanne schmelzen, Apfelspalten 3 Minuten bei mittlerer Hitze anbraten.', true],
		['Teig darübergießen und auf jeder Seite 4 Minuten goldbraun backen.'],
		['Mit Zimt und Zucker bestreuen.']
	].map(([text, fraglich = false]) => ({ abschnitt: null, text, fraglich })),
	zutaten: [
		['250 g Mehl', 1],
		['1/2 l Milch', 1, true],
		['4 Eier', 1],
		['1 Prise Salz', 1],
		['3 Äpfel', 3],
		['60 g Butter', 4],
		['2 EL Zucker', 6],
		['1 TL Zimt', 6, true]
	].map(([zeile, schritt, fraglich = false]) => ({ zeile, schritt, fraglich }))
};

/** Klarer gesagt, ohne etwas zu ändern: So kommen die Vorschläge auch durch die Prüfung. */
const glaetten = (t) =>
	`${t
		.replace(/\s+(?:dann|so|noch|mal|halt)(?=\s)/g, '')
		.replace(/^(?:Die|Den|Das)\s+(\p{Lu})/u, '$1')
		.replace(/dazu tun/g, 'dazugeben')
		.replace(/[.\s]+$/, '')}.`;

/** „Ich hab die Zwiebeln kleingeschnitten und …“ in kurze Stücke. */
const zerlegen = (t) =>
	t
		.replace(/^ich hab(?:e)?(?: jetzt)? /i, '')
		.replace(/kleingeschnitten/g, 'klein schneiden')
		.split(/ und |[.,]\s*/)
		.map((x) => x.trim())
		.filter(Boolean);

function antworten(koerper) {
	const frage = koerper.messages?.at(-1)?.content;
	const text = Array.isArray(frage) ? '' : String(frage);
	if (koerper.response_format?.json_schema?.name === 'saetze') return { saetze: JSON.parse(text).saetze.map((s) => ({ nr: s.nr, text: glaetten(s.text) })) };
	if (koerper.response_format?.json_schema?.name === 'gesprochen') return { teile: zerlegen(text.replace(/<\/?gesagt>/g, '').trim()) };
	return REZEPT;
}

const server = createServer(async (anfrage, antwort) => {
	const teile = [];
	for await (const t of anfrage) teile.push(t);
	const roh = Buffer.concat(teile).toString('utf8');
	const senden = (daten, status = 200) => {
		antwort.writeHead(status, { 'content-type': 'application/json' });
		antwort.end(JSON.stringify(daten));
	};
	const dauer = roh.includes('LANGSAM') ? 5000 : DAUER_MS;
	const uhr = setTimeout(() => {
		if (roh.includes('KAPUTT')) return senden({ error: { message: 'Kaputt, wie gewünscht.' } }, 500);
		if (anfrage.url.endsWith('/audio/transcriptions')) return senden({ text: roh.match(/SAGT:([^;]+);/)?.[1] ?? '800 Gramm Tomaten dazugeben, 45 Minuten köcheln.' });
		if (!anfrage.url.endsWith('/chat/completions')) return senden({ error: { message: 'Diesen Weg gibt es nicht.' } }, 404);
		const inhalt = JSON.stringify(antworten(JSON.parse(roh)));
		senden({ choices: [{ index: 0, message: { role: 'assistant', content: inhalt }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 400 } });
	}, dauer);
	antwort.on('close', () => clearTimeout(uhr));
});
server.listen(PORT, '127.0.0.1', () => console.log(`Nachgebauter Anbieter: http://127.0.0.1:${PORT}/v1`));

// Nach den Oberflächentests bleibt sonst niemand, der ihn beendet.
const eltern = process.ppid;
setInterval(() => process.ppid !== eltern && process.exit(), 2000).unref();
