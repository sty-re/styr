/**
 * Prüft das Lesen von Rezepten mit einem echten Modell (docs/ki.md): die
 * drei Beispielbilder, ein Text, „Sätze glätten“ und beim Aufnehmen
 * Gesagtes, auf Wunsch eigene
 * Fotos und eine Aufnahme. Zeigt das Ergebnis, Dauer und Tokens. Es läuft
 * derselbe Code wie im Server, ohne Datenbank. **Jeder Lauf kostet beim
 * Anbieter Geld**, mit den Vorgaben ein paar Cent.
 *
 *   KI_ANBIETER=claude KI_SCHLUESSEL=… node werkzeuge/ki-pruefen.mjs
 *
 *   --nur <teil>       nur, was so heißt: buch, hand, foto, text, zeile, geteilt, saetze, gesagt
 *   --foto <datei>     eigene Fotos statt der Beispiele, mehrfach: Seiten eines Rezepts
 *   --text <datei>     eigener Text statt des Beispiels
 *   --ton <datei>      eine Aufnahme aufschreiben (KI_SPRACHE_ADRESSE)
 *   --json             dazu das ganze Ergebnis
 *
 * Bei den Beispielen steht fest, was herauskommen muss. Was davon
 * abweicht, steht unter „Auffällig“, dann endet es mit 1.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const { values: o } = parseArgs({
	options: { nur: { type: 'string' }, foto: { type: 'string', multiple: true }, text: { type: 'string' }, ton: { type: 'string' }, json: { type: 'boolean' } }
});

/* Die Module des Servers, mit den Umgebungsvariablen dieses Aufrufs, geprüft wie beim Start (src/env.ts). */
const vite = await createServer({
	configFile: false,
	root: APP,
	logLevel: 'error',
	appType: 'custom',
	server: { middlewareMode: true, hmr: false, watch: null, ws: false },
	optimizeDeps: { noDiscovery: true },
	// SvelteKit verpackt die Prüfungen in env.ts. Hier genügen sie, wie sie dastehen.
	resolve: { alias: { '#lib': join(APP, 'src/lib'), '@sveltejs/kit/env': 'virtual:kit-env' } },
	plugins: [
		{
			name: 'umgebung',
			enforce: 'pre',
			resolveId: (id) => ({ '$app/env/private': '\0umgebung', 'virtual:kit-env': '\0kit' })[id],
			load(id) {
				if (id === '\0kit') return 'export const defineEnvVars = (x) => x;';
				if (id !== '\0umgebung') return null;
				const namen = [...readFileSync(join(APP, 'src/env.ts'), 'utf8').matchAll(/^\t(KI_[A-Z_]+): \{/gm)].map((m) => m[1]);
				return `import { variables } from ${JSON.stringify(join(APP, 'src/env.ts').replaceAll('\\', '/'))};\n${namen.map((n) => `export const ${n} = variables.${n}.schema(process.env.${n});`).join('\n')}`;
			}
		}
	]
});
const laden = (weg) => vite.ssrLoadModule(`/src/lib/${weg}`);
let schlecht = 0;

const TEXT = `Hi Anna, hier wie versprochen die Linsensuppe (reicht für 3):
250g rote Linsen, 1 große Zwiebel, 2 Karotten, 1 EL Öl, 1 TL Kreuzkümmel, 1 l Brühe, Saft einer halben Zitrone
Zwiebel und Karotten klein schneiden und im Öl anbraten so 5 min. dann Kreuzkümmel dazu, kurz rösten.
Linsen und Brühe rein, 20 min köcheln lassen. Pürieren, Zitronensaft dazu, fertig!
LG Ben`;

/** Die ganze Liste in einer Zeile, wie sie in Chats steht. */
const ZEILE = `Kartoffelsuppe für 4 Personen
Zutaten: 500 g Kartoffeln, 2 Zwiebeln, 1 l Gemüsebrühe, 200 ml Sahne, Salz
Zubereitung: Zwiebeln würfeln und anschwitzen. Kartoffeln und Brühe dazugeben, 25 Minuten kochen. Pürieren, Sahne einrühren und salzen.`;

/** Mehl und Butter verteilen sich auf mehrere Schritte. Zusammen bleibt es, was in der Liste steht. */
const GETEILT = `Butterbrot für 8 Personen

Zutaten
500 g Mehl
300 ml Wasser
1 Würfel Hefe
80 g Butter
2 TL Salz

Zubereitung
100 g Mehl mit Wasser und Hefe verrühren und 20 Minuten gehen lassen.
400 g Mehl und das Salz unterkneten.
50 g Butter einarbeiten, 60 Minuten gehen lassen.
Mit der restlichen Butter bestreichen und 35 Minuten bei 220 °C backen.`;

/** Was bei den Beispielen herauskommen muss: Name, Portionen, Zutaten mit Menge, und was fraglich sein soll. */
const BEISPIELE = {
	buch: { titel: /Kürbisgratin/, portionen: 4, zutaten: ['1.2 kg Hokkaido-Kürbis', '250 ml Sahne', '0.5 TL Muskat', 'Pfeffer', '30 g Butter', '40 g Butter', '1 EL Honig'], zeiten: [360, 1500, 900, 300] },
	hand: { titel: /Hefezopf/, portionen: null, zutaten: ['500 g Mehl', '0.25 l Milch', '80 g Zucker', '75 g Butter', '1 TL Zitronenschale'], zeiten: [2700, 1200, 1800], nie: /BANANE|KIs/ },
	foto: { titel: /Gemüsereis/, portionen: 2, zutaten: ['150 g Erbsen', '450 ml Gemüsebrühe', '1 EL Rapsöl', '1 TL Kurkuma'], zeiten: [240, 60, 900, 300], fraglich: /reis/i },
	zeile: { titel: /Kartoffelsuppe/, portionen: 4, zutaten: ['500 g Kartoffeln', '2 Zwiebeln', '1 l Gemüsebrühe', '200 ml Sahne', 'Salz'], zeiten: [1500], summen: { Kartoffeln: 500, Zwiebeln: 2 } },
	geteilt: { titel: /Butterbrot/, portionen: 8, zutaten: ['100 g Mehl', '400 g Mehl', '50 g Butter', '30 g Butter', '2 TL Salz'], zeiten: [1200, 3600, 2100], summen: { Mehl: 500, Butter: 80 } },
	text: { titel: /Linsensuppe/, portionen: 3, zutaten: ['250 g Rote Linsen', '1 EL Öl', '1 TL Kreuzkümmel', '1 l Brühe'], zeiten: [300, 1200], nie: /LG|Hi Anna/ }
};

/** Beim Aufnehmen erzählt: was in den Stücken vorkommen muss, und was nie. */
const GESAGT = [
	['Ich hab jetzt die zwei Zwiebeln kleingeschnitten und mit ungefähr drei Löffeln Olivenöl in der Pfanne angebraten.', [/2 Zwiebeln/, /3 .*Olivenöl/, /schneiden/, /anbraten/]],
	['So, die Linsen sind drin, das waren so, warte, dreihundert, nee, dreihundertfünfzig Gramm, und dann köchelt das jetzt mal zwanzig Minuten.', [/350 ?g.*Linsen/, /20 Min.*köcheln|köcheln.*20 Min/], /300/],
	['Kannst du mal bitte den Tisch decken? Die Kinder kommen gleich.', []]
];

const menge = (z) => [z.menge, z.menge === null ? null : z.einheit, z.name].filter((x) => x !== null).join(' ');
function zeigen({ rezept: r, dauer_ms, tokens, modell }, soll) {
	const f = new Set(r.fraglich);
	const marke = (id) => (f.has(id) ? '  (?)' : '');
	console.log(`${r.titel || 'Ohne Namen'}${marke('titel')}, ${r.portionen ?? 'ohne'} Portionen${marke('portionen')}${r.quelle ? `, Quelle: ${r.quelle}` : ''}`);
	r.schritte.forEach((s, i) => {
		console.log(`${s.abschnitt ? `  ${s.abschnitt}\n` : ''}${String(i + 1).padStart(3)}. ${s.text}${marke(s.id)}`);
		for (const z of s.zutaten) console.log(`       ${menge(z)}${marke(z.id)}`);
	});
	for (const z of r.zutaten) console.log(`  ohne Schritt: ${menge(z)}${marke(z.id)}`);
	if (r.beschreibung) console.log(`  Dazu: ${r.beschreibung}`);
	messwerte({ dauer_ms, tokens, modell });
	if (o.json) console.log(JSON.stringify(r, null, 2));
	if (!soll) return;

	const zutaten = [...r.schritte.flatMap((s) => s.zutaten), ...r.zutaten];
	const auffaellig = [
		!soll.titel.test(r.titel) && `Name: „${r.titel}“`,
		r.portionen !== soll.portionen && `Portionen: ${r.portionen} statt ${soll.portionen}`,
		...soll.zutaten.filter((z) => !zutaten.some((x) => menge(x).toLowerCase() === z.toLowerCase())).map((z) => `Es fehlt: ${z}`),
		...Object.entries(soll.summen ?? {}).flatMap(([name, g]) => {
			const da = zutaten.filter((z) => z.name === name).reduce((s, z) => s + (z.menge ?? 0), 0);
			return da === g ? [] : [`Zusammen ${da} statt ${g}: ${name}`];
		}),
		...soll.zeiten.filter((s) => !r.schritte.some((x) => x.dauer_s === s)).map((s) => `Kein Schritt mit ${s / 60} Minuten`),
		soll.nie?.test(JSON.stringify(r)) && `Steht darin, gehört aber nicht dazu: ${soll.nie}`,
		soll.fraglich && !zutaten.some((z) => f.has(z.id) && soll.fraglich.test(z.name)) && 'Die verdeckte Menge ist nicht als fraglich gekennzeichnet'
	].filter(Boolean);
	for (const a of auffaellig) console.log(`  Auffällig: ${a}`);
	schlecht += auffaellig.length;
}
const messwerte = ({ dauer_ms, tokens, modell }) =>
	console.log(`  ${modell ?? ''}${modell ? ', ' : ''}${(dauer_ms / 1000).toFixed(1)} s${tokens ? `, ${tokens.hinein} Tokens hinein, ${tokens.heraus} heraus` : ''}`);
async function teil(name, titel, tun) {
	if (o.nur && !name.startsWith(o.nur)) return;
	console.log(`\n== ${titel}`);
	try {
		await tun();
	} catch (f) {
		schlecht++;
		console.log(`  Ging nicht: ${f.message}`);
	}
}

try {
	const { ki_konfig, ki_beschreiben } = await laden('server/ki_konfig.ts');
	const { freigeben, kennung } = await laden('server/ki_freigabe.ts');
	// Wer das hier startet, hat den Anbieter selbst hingeschrieben, und gleich steht er noch einmal da.
	const freigabe = (vorgang) => freigeben([vorgang], kennung(vorgang));
	const konfig = ki_konfig();
	if (!konfig.lesen && !konfig.sprache) throw new Error('Nichts eingerichtet. Es fehlen KI_ANBIETER und KI_SCHLUESSEL (docs/ki.md).');
	console.log(ki_beschreiben());
	if (konfig.lesen) {
		const { rezept_von_fotos, rezept_aus_text, fotos_pruefen } = await laden('server/ki_rezept.ts');
		const { saetze_glaetten } = await laden('server/saetze_glaetten.ts');
		const { neuer_schritt, neue_zutat, neues_dokument } = await laden('rezept_dokument.ts');
		const { text_lesen } = await laden('text_lesen.ts');
		const lesen = (dateien) => freigabe('lesen').then((f) => rezept_von_fotos(fotos_pruefen(dateien.map((d) => new Uint8Array(readFileSync(d)))), f));
		const text_lesen_lassen = async (t) => rezept_aus_text(t, await freigabe('lesen'));
		const eigenes = o.foto || o.text || o.ton;
		if (o.foto) await teil('foto', o.foto.join(', '), async () => zeigen(await lesen(o.foto)));
		if (o.text) await teil('text', o.text, async () => zeigen(await text_lesen_lassen(readFileSync(o.text, 'utf8'))));
		if (!eigenes) {
			for (const [name, datei] of [['buch', '1-kochbuchseite'], ['hand', '2-handschrift'], ['foto', '3-schraeges-foto']])
				await teil(name, datei, async () => zeigen(await lesen([join(APP, 'werkzeuge/ki-beispiele', `${datei}.jpg`)]), BEISPIELE[name]));
			await teil('text', 'Text aus einer Mail', async () => zeigen(await text_lesen_lassen(TEXT), BEISPIELE.text));
			await teil('zeile', 'Zutaten in einer Zeile', async () => zeigen(await text_lesen_lassen(ZEILE), BEISPIELE.zeile));
			await teil('geteilt', 'Zutaten auf mehrere Schritte verteilt', async () => zeigen(await text_lesen_lassen(GETEILT), BEISPIELE.geteilt));
			await teil('saetze', 'Sätze glätten', async () => {
				const g = text_lesen('Zwiebel und Karotten klein schneiden und im Öl anbraten so 5 min\nLinsen und Brühe rein, 20 min köcheln lassen auf kleiner Hitze\nPürieren dann noch Zitronensaft dazu');
				const d = { ...neues_dokument('Linsensuppe'), schritte: g.schritte, zutaten: ['Zwiebel', 'Karotten', 'Öl', 'Linsen', 'Brühe', 'Zitronensaft'].map((name) => neue_zutat({ name })) };
				d.schritte.push(neuer_schritt({ text: 'Mit Salz abschmecken.' }));
				const { vorschlaege, verworfen, ...m } = await saetze_glaetten(d, await freigabe('lesen'));
				for (const v of vorschlaege) console.log(`  - ${v.alt}\n  + ${v.neu}`);
				console.log(`  ${vorschlaege.length} Vorschläge, ${verworfen} verworfen, weil sie etwas anderes sagten`);
				messwerte(m);
			});
			await teil('gesagt', 'Beim Aufnehmen gesagt', async () => {
				const { gesagtes_zerlegen } = await laden('server/gesprochen.ts');
				for (const [satz, soll, nie] of GESAGT) {
					const beginn = Date.now();
					const teile = await gesagtes_zerlegen(satz, await freigabe('lesen'), 'pruefen');
					console.log(`  ${satz}\n    → ${teile.join(' | ') || 'nichts'} (${((Date.now() - beginn) / 1000).toFixed(1)} s)`);
					const auffaellig = [...soll.filter((r) => !teile.some((t) => r.test(t))).map((r) => `Es fehlt: ${r}`), (soll.length === 0 ? teile.length > 0 : nie?.test(teile.join(' '))) && 'Das gehört nicht dazu'].filter(Boolean);
					for (const a of auffaellig) console.log(`  Auffällig: ${a}`);
					schlecht += auffaellig.length;
				}
			});
		}
	}
	if (o.ton)
		await teil('ton', o.ton, async () => {
			const { verstehen } = await laden('server/sprache.ts');
			const { text, dauer_ms } = await verstehen(new Uint8Array(readFileSync(o.ton)), await freigabe('aufschreiben'));
			console.log(`  ${text}`);
			messwerte({ dauer_ms, modell: konfig.sprache?.modell });
		});
} catch (f) {
	console.error(f.message);
	schlecht++;
} finally {
	await vite.close();
}
console.log(schlecht ? `\n${schlecht} auffällig.` : '\nAlles wie erwartet.');
process.exit(schlecht ? 1 : 0);
