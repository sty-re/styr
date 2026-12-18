#!/usr/bin/env node
// Baut die beiden statischen Seiten von Styr:
//
//   node website/bauen.mjs
//
//   website/dist/sty.re/        Startseite (inhalt/start.md)
//   website/dist/docs.sty.re/   Doku (inhalt/docs/*.md)
//
//   node website/bauen.mjs --beta
//
// baut dasselbe für die Vorschau: Verweise zeigen auf beta.sty.re und
// beta-docs.sty.re, robots.txt sperrt alles. Die Ordner heißen gleich.
//
// Ohne Abhängigkeiten, Node 22 oder neuer. Die Seite „Umgebungsvariablen“
// entsteht aus app/src/env.ts. Am Ende prüft ein Linkprüfer jeden
// internen Verweis; ein toter Link bricht den Bau ab, ein fehlendes Bild
// gibt eine Warnung.

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const HIER = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HIER, '..');
const DIST = join(HIER, 'dist');
const INHALT = join(HIER, 'inhalt');
const BILDER = join(HIER, 'bilder');

export const START = 'https://sty.re';
export const DOCS = 'https://docs.sty.re';
const REPO_URL = 'https://github.com/sty-re/styr';
const LIZENZ_URL = `${REPO_URL}/blob/main/LICENSE`;
/**
 * Bauunterlagen der Styr-Waage (Gehäuse, Platinen, Firmware). Solange das
 * Repo privat ist, bleibt das leer, und {{waage-baudaten}} in den Seiten
 * erzeugt nichts. Mit einer Adresse erscheint dort ein Absatz mit Link.
 */
const WAAGE_BAUDATEN_URL = 'https://github.com/sty-re/styr-waage';
const BESCHREIBUNG = 'Styr ist eine selbst gehostete App für den Haushalt: Einkaufsliste, Vorrat, Essensplan und Rezepte.';

const warnungen = new Set();
const warnen = (text) => warnungen.add(text);
const abbrechen = (text) => {
	console.error(`\nBau abgebrochen: ${text}`);
	process.exit(1);
};

/* ------------------------------------------------------------------ */
/* Markdown                                                            */
/* ------------------------------------------------------------------ */

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Anker aus einer Überschrift: „Was beim ersten Start passiert“ → was-beim-ersten-start-passiert */
export function anker(text) {
	return text
		.toLowerCase()
		.replace(/<[^>]+>/g, '')
		.replace(/ä/g, 'ae')
		.replace(/ö/g, 'oe')
		.replace(/ü/g, 'ue')
		.replace(/ß/g, 'ss')
		.replace(/&[a-z]+;/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

/** Breite und Höhe einer PNG- oder JPEG-Datei aus ihrem Kopf. */
function bildmass(datei) {
	const b = readFileSync(datei);
	if (b.readUInt32BE(0) === 0x89504e47) return { breite: b.readUInt32BE(16), hoehe: b.readUInt32BE(20) };
	if (b[0] === 0xff && b[1] === 0xd8) {
		let i = 2;
		while (i < b.length) {
			if (b[i] !== 0xff) break;
			const marke = b[i + 1];
			const laenge = b.readUInt16BE(i + 2);
			if (marke >= 0xc0 && marke <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marke)) return { breite: b.readUInt16BE(i + 7), hoehe: b.readUInt16BE(i + 5) };
			i += 2 + laenge;
		}
	}
	abbrechen(`${relative(HIER, datei)}: Maße nicht lesbar (nur PNG und JPEG).`);
}

/** Platzhalter in den Seiten. {{waage-baudaten}} wird nichts, solange WAAGE_BAUDATEN_URL leer ist. */
function platzhalter(md) {
	const baudaten = WAAGE_BAUDATEN_URL ? `Gehäuse, Platinen und Firmware liegen [auf GitHub](${WAAGE_BAUDATEN_URL}).` : '';
	return md.replace(/^\{\{waage-baudaten\}\}[ \t]*$/gm, baudaten);
}

/** Bild mit heller und dunkler Fassung: bild:liste → bilder/liste-hell.png und liste-dunkel.png */
function bild_html(alt, ziel, titel, ctx) {
	if (ziel.startsWith('bild:')) {
		const name = ziel.slice(5);
		ctx.bilder.add(`${name}-hell.png`);
		ctx.bilder.add(`${name}-dunkel.png`);
		const img =
			`<picture><source srcset="/bilder/${name}-dunkel.png" media="(prefers-color-scheme: dark)">` +
			`<img src="/bilder/${name}-hell.png" alt="${esc(alt)}" width="393" height="852" loading="lazy" decoding="async"></picture>`;
		return titel ? `<figure class="foto">${img}<figcaption>${inline(titel, ctx)}</figcaption></figure>` : `<figure class="foto">${img}</figure>`;
	}
	// Eigene Bilder aus website/bilder/: Maße aus der Datei, Bildunterschrift aus dem Titel.
	const eigen = /^\/bilder\/(.+)$/.exec(ziel);
	if (eigen) {
		ctx.bilder.add(eigen[1]);
		const datei = join(BILDER, eigen[1]);
		const mass = existsSync(datei) ? bildmass(datei) : null;
		const img = `<img src="${esc(ziel)}" alt="${esc(alt)}"${mass ? ` width="${mass.breite}" height="${mass.hoehe}"` : ''} loading="lazy" decoding="async">`;
		return `<figure class="bild">${img}${titel ? `<figcaption>${inline(titel, ctx)}</figcaption>` : ''}</figure>`;
	}
	return `<img src="${esc(ziel)}" alt="${esc(alt)}" loading="lazy">`;
}

/** Inline: `code`, **fett**, *kursiv*, [Link](ziel), ![Bild](ziel "Titel"). */
export function inline(text, ctx = { bilder: new Set() }) {
	const halten = [];
	const halte = (html) => {
		halten.push(html);
		return `\u0000${halten.length - 1}\u0000`;
	};
	let s = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, alt, ziel, titel) => halte(bild_html(alt, ziel, titel, ctx)));
	s = s.replace(/`([^`]+)`/g, (_, c) => halte(`<code>${esc(c)}</code>`));
	s = esc(s);
	s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, ziel) => {
		const extern = /^https?:\/\//.test(ziel) && !ziel.startsWith(START) && !ziel.startsWith(DOCS);
		return `<a href="${ziel}"${extern ? ' rel="noopener"' : ''}>${t}</a>`;
	});
	s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
	s = s.replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>');
	while (/\u0000\d+\u0000/.test(s)) s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => halten[Number(i)]);
	return s;
}

const ist_liste = (z) => /^(\s*)([-*]|\d+\.)\s+/.exec(z);
const ist_tabelle = (z, n) => /^\s*\|/.test(z) && n !== undefined && /^\s*\|?\s*:?-{3,}/.test(n);

/** Blöcke: Überschriften, Absätze, Listen (auch verschachtelt), Code, Tabellen. */
export function markdown(text, ctx = { bilder: new Set(), ueberschriften: [] }) {
	const zeilen = text.replace(/\r\n/g, '\n').split('\n');
	const aus = [];
	let i = 0;
	const beginnt_block = (z, n) => /^\s*```/.test(z) || /^#{1,4}\s/.test(z) || ist_liste(z) || ist_tabelle(z, n);

	while (i < zeilen.length) {
		const z = zeilen[i];
		if (!z.trim()) {
			i++;
			continue;
		}
		// Code
		const zaun = /^(\s*)```\s*([\w-]*)\s*$/.exec(z);
		if (zaun) {
			const sprache = zaun[2];
			const inhalt = [];
			i++;
			while (i < zeilen.length && !/^\s*```\s*$/.test(zeilen[i])) inhalt.push(zeilen[i++]);
			if (i >= zeilen.length) throw new Error('Codeblock ohne schließende ```');
			i++;
			const kopierbar = ['sh', 'bash', 'shell', 'console', 'env', 'yaml', 'json', 'nginx', 'caddy', 'text', ''].includes(sprache);
			aus.push(
				`<div class="code"><pre${sprache ? ` data-sprache="${sprache}"` : ''}><code>${esc(inhalt.join('\n'))}</code></pre>` +
					(kopierbar ? '<button type="button" class="kopieren" hidden>Kopieren</button>' : '') +
					'</div>'
			);
			continue;
		}
		// Überschrift
		const h = /^(#{1,4})\s+(.*)$/.exec(z);
		if (h) {
			const stufe = h[1].length;
			const html = inline(h[2].trim(), ctx);
			const id = anker(html);
			ctx.ueberschriften?.push({ stufe, text: h[2].trim(), id });
			aus.push(stufe === 1 ? `<h1>${html}</h1>` : `<h${stufe} id="${id}">${html}</h${stufe}>`);
			i++;
			continue;
		}
		// Tabelle
		if (ist_tabelle(z, zeilen[i + 1])) {
			const zellen = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
			const kopf = zellen(z);
			i += 2;
			const rumpf = [];
			while (i < zeilen.length && /^\s*\|/.test(zeilen[i])) rumpf.push(zellen(zeilen[i++]));
			aus.push(
				'<div class="tabelle"><table><thead><tr>' +
					kopf.map((c) => `<th>${inline(c, ctx)}</th>`).join('') +
					'</tr></thead><tbody>' +
					rumpf.map((r) => '<tr>' + r.map((c) => `<td>${inline(c, ctx)}</td>`).join('') + '</tr>').join('') +
					'</tbody></table></div>'
			);
			continue;
		}
		// Liste
		const l = ist_liste(z);
		if (l) {
			const einzug = l[1].length;
			const geordnet = /\d/.test(l[2]);
			const punkte = [];
			let eng = true;
			while (i < zeilen.length) {
				const m = ist_liste(zeilen[i]);
				if (!m || m[1].length !== einzug || /\d/.test(m[2]) !== geordnet) break;
				const breite = m[0].length;
				const teile = [zeilen[i].slice(breite)];
				i++;
				while (i < zeilen.length) {
					const n = zeilen[i];
					if (!n.trim()) {
						// Leerzeile: gehört dazu, wenn danach eingerückt weitergeht.
						const weiter = zeilen[i + 1];
						if (weiter !== undefined && weiter.trim() && /^\s+/.test(weiter) && weiter.search(/\S/) >= breite) {
							teile.push('');
							eng = false;
							i++;
							continue;
						}
						break;
					}
					const ein = n.search(/\S/);
					if (ein >= breite) {
						teile.push(n.slice(breite));
						i++;
						continue;
					}
					if (ein > einzug && ist_liste(n)) {
						teile.push(n.slice(Math.min(ein, breite)));
						i++;
						continue;
					}
					if (ein <= einzug && (ist_liste(n) || beginnt_block(n, zeilen[i + 1]))) break;
					// Fortsetzungszeile ohne Einzug
					teile.push(n.trim());
					i++;
				}
				punkte.push(teile.join('\n'));
				// Leerzeile zwischen zwei Punkten derselben Liste
				if (zeilen[i] !== undefined && !zeilen[i].trim()) {
					const n = zeilen[i + 1];
					const m2 = n && ist_liste(n);
					if (m2 && m2[1].length === einzug && /\d/.test(m2[2]) === geordnet) {
						eng = false;
						i++;
					}
				}
			}
			const tag = geordnet ? 'ol' : 'ul';
			aus.push(
				`<${tag}>` +
					punkte
						.map((p) => {
							let html = markdown(p, { ...ctx, ueberschriften: null });
							if (eng) html = html.replace(/^<p>([\s\S]*?)<\/p>/, '$1');
							return `<li>${html}</li>`;
						})
						.join('') +
					`</${tag}>`
			);
			continue;
		}
		// HTML-Block, unverändert
		if (/^<(div|section|nav|figure|p|ul|ol|dl)\b/.test(z)) {
			const block = [];
			while (i < zeilen.length && zeilen[i].trim()) block.push(zeilen[i++]);
			aus.push(block.join('\n'));
			continue;
		}
		// Absatz
		const absatz = [];
		while (i < zeilen.length && zeilen[i].trim() && !(absatz.length && beginnt_block(zeilen[i], zeilen[i + 1]))) {
			absatz.push(zeilen[i++].trim());
		}
		const html = inline(absatz.join('\n'), ctx);
		// Ein Absatz aus lauter Fotos wird zur Bildreihe.
		if (/^(<figure class="foto">[\s\S]*?<\/figure>\s*)+$/.test(html)) aus.push(`<div class="fotos">${html}</div>`);
		// Ein eigenes Bild allein steht breit, mehrere hintereinander werden eine Reihe.
		else if (/^(<figure class="bild">[\s\S]*?<\/figure>\s*)+$/.test(html))
			aus.push(html.match(/<figure class="bild">/g).length > 1 ? `<div class="bilder">${html}</div>` : html);
		else aus.push(`<p>${html}</p>`);
	}
	return aus.join('\n');
}

/** Kopf zwischen --- und --- als einfache Schlüssel: Wert-Zeilen. */
function vorspann(text, datei) {
	const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
	if (!m) abbrechen(`${datei} hat keinen Kopf (--- titel, beschreibung ---).`);
	const kopf = {};
	for (const z of m[1].split(/\r?\n/)) {
		const k = /^(\w+):\s*(.*)$/.exec(z);
		if (k) kopf[k[1]] = k[2].trim();
	}
	for (const pflicht of ['titel', 'beschreibung']) if (!kopf[pflicht]) abbrechen(`${datei}: „${pflicht}“ fehlt im Kopf.`);
	return { kopf, rumpf: text.slice(m[0].length) };
}

/* ------------------------------------------------------------------ */
/* Umgebungsvariablen aus app/src/env.ts                               */
/* ------------------------------------------------------------------ */

/**
 * Lädt env.ts mit einem Ersatz für defineEnvVars und liest jede Variable:
 * Name, Beschreibung, Pflicht (Schema wirft ohne Wert) und Standard (was
 * das Schema ohne Wert liefert).
 */
async function umgebungsvariablen() {
	const pfad = join(REPO, 'app/src/env.ts');
	if (!existsSync(pfad)) abbrechen(`${pfad} fehlt.`);
	const quelle = readFileSync(pfad, 'utf8');
	const import_zeile = /^import\s*\{\s*defineEnvVars\s*\}\s*from\s*['"]@sveltejs\/kit\/env['"];?\s*$/m;
	if (!import_zeile.test(quelle)) abbrechen('app/src/env.ts: Die Zeile „import { defineEnvVars } from \'@sveltejs/kit/env\'“ fehlt. Den Parser in website/bauen.mjs anpassen.');
	if (/^import\s/m.test(quelle.replace(import_zeile, ''))) abbrechen('app/src/env.ts importiert mehr als defineEnvVars. Den Ersatz in website/bauen.mjs ergänzen.');

	const ordner = mkdtempSync(join(tmpdir(), 'styr-env-'));
	const kopie = join(ordner, 'env.ts');
	writeFileSync(kopie, quelle.replace(import_zeile, 'const defineEnvVars = (x: any) => x;'));

	const auswerten = `
		const m = await import(${JSON.stringify(pathToFileURL(kopie).href)});
		const aus = [];
		for (const [name, v] of Object.entries(m.variables)) {
			let pflicht = false, standard;
			try { standard = v.schema(undefined); } catch { pflicht = true; }
			if (typeof standard === 'boolean' || (Array.isArray(standard) && standard.length === 0)) standard = undefined;
			if (Array.isArray(standard)) standard = standard.join(' ');
			aus.push({ name, beschreibung: v.description ?? '', pflicht, standard: standard === undefined ? null : String(standard), oeffentlich: !!v.public });
		}
		process.stdout.write(JSON.stringify(aus));`;
	const lauf = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', auswerten], {
		encoding: 'utf8'
	});
	rmSync(ordner, { recursive: true, force: true });
	if (lauf.status !== 0) abbrechen(`app/src/env.ts ließ sich nicht auswerten:\n${lauf.stderr}`);
	let liste;
	try {
		liste = JSON.parse(lauf.stdout);
	} catch {
		abbrechen(`Unerwartete Ausgabe beim Lesen von env.ts: ${lauf.stdout.slice(0, 200)}`);
	}
	if (!Array.isArray(liste) || liste.length === 0) abbrechen('app/src/env.ts: keine Variablen gefunden.');

	// Gruppen nach dem Anfang des Namens. Was neu ist und nirgends passt,
	// landet unter „Weitere“, damit keine Variable fehlt.
	const GRUPPEN = [
		[/^(DATABASE_URL|DB_|SCHEIN_)/, 'Datenbank und Entwicklung'],
		[/^OIDC_/, 'Anmeldung über OIDC'],
		[/^LOKALE_KONTEN$/, 'Lokale Konten'],
		[/^VAPID_/, 'Mitteilungen (Web Push)'],
		[/^HA_/, 'Home Assistant'],
		[/^(OFF_|OPEN_FOOD)/, 'Open Food Facts']
	];
	for (const v of liste) {
		if (!v.beschreibung) abbrechen(`app/src/env.ts: ${v.name} hat keine description.`);
		v.gruppe = GRUPPEN.find(([m]) => m.test(v.name))?.[1] ?? 'Weitere';
	}
	const rang = (g) => (g === 'Weitere' ? 99 : GRUPPEN.findIndex(([, n]) => n === g));
	liste.sort((x, y) => rang(x.gruppe) - rang(y.gruppe));
	return liste;
}

function variablen_markdown(liste) {
	const gruppen = new Map();
	for (const v of liste) {
		if (!gruppen.has(v.gruppe)) gruppen.set(v.gruppe, []);
		gruppen.get(v.gruppe).push(v);
	}
	const md = [];
	for (const [gruppe, vs] of gruppen) {
		md.push(`## ${gruppe}`, '');
		for (const v of vs) {
			const art = v.pflicht ? 'Pflicht' : v.standard !== null ? `Standard: \`${v.standard}\`` : 'freiwillig';
			md.push(`### ${v.name}`, '', `${art}. ${v.beschreibung}`, '');
		}
	}
	return md.join('\n');
}

function variablen_html(liste) {
	const gruppen = new Map();
	for (const v of liste) {
		if (!gruppen.has(v.gruppe)) gruppen.set(v.gruppe, []);
		gruppen.get(v.gruppe).push(v);
	}
	const ueberschriften = [];
	let html = '';
	for (const [gruppe, vs] of gruppen) {
		const id = anker(gruppe);
		ueberschriften.push({ stufe: 2, text: gruppe, id });
		html += `<h2 id="${id}">${esc(gruppe)}</h2>\n<dl class="variablen">`;
		for (const v of vs) {
			const art = v.pflicht
				? '<span class="art">Pflicht</span>'
				: v.standard !== null
					? `<span class="art">Standard <code>${esc(v.standard)}</code></span>`
					: '<span class="art">freiwillig</span>';
			html += `<dt id="${v.name.toLowerCase()}"><code>${v.name}</code>${art}</dt><dd>${inline(v.beschreibung)}</dd>`;
		}
		html += '</dl>\n';
	}
	return { html, ueberschriften };
}

/* ------------------------------------------------------------------ */
/* Seitenrahmen                                                        */
/* ------------------------------------------------------------------ */

const SYMBOL_KLEIN = '/symbol-192.png';

/**
 * Das Styr-Zeichen ohne App-Kachel: Glas mit ausgespartem Haken, in der
 * Farbe des umgebenden Texts (currentColor). Gleiche Geometrie wie
 * app/static/symbol.svg, nur der Ausschnitt um das Glas.
 */
function marke(klasse, hoehe, beschriftung = '') {
	const breite = Math.round((hoehe * 54) / 71);
	const id = `aussparung-${klasse}`;
	const a11y = beschriftung ? `role="img" aria-label="${esc(beschriftung)}"` : 'aria-hidden="true"';
	return `<svg class="${klasse}" ${a11y} viewBox="23 15 54 71" width="${breite}" height="${hoehe}"><mask id="${id}"><rect x="23" y="15" width="54" height="71" fill="#fff"/><polyline points="36,59 46,69 64,49" fill="none" stroke="#000" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></mask><g fill="currentColor" mask="url(#${id})"><rect x="31" y="15" width="38" height="12" rx="4"/><rect x="23" y="31" width="54" height="55" rx="14"/></g></svg>`;
}

/**
 * Das Zeichen der Styr-Waage ohne App-Kachel: Wiegeplatte über dem
 * Gehäuse, Display und Drehknopf ausgespart, in currentColor. Gleiche
 * Formen wie das Waagen-Symbol im Profil-README der Org
 * (sty-re/.github, profile/bilder/symbol-waage.svg).
 */
function waage_zeichen(klasse, beschriftung) {
	const id = 'aussparung-waage';
	return `<svg class="${klasse}" role="img" aria-label="${esc(beschriftung)}" viewBox="17 27 66 53" width="79" height="63"><mask id="${id}"><rect x="17" y="27" width="66" height="53" fill="#fff"/><rect x="31" y="53" width="22" height="17" rx="4" fill="#000"/><circle cx="65" cy="61.5" r="7" fill="#000"/></mask><g fill="currentColor" mask="url(#${id})"><rect x="17" y="27" width="66" height="11" rx="4"/><rect x="21" y="43" width="58" height="37" rx="13"/></g></svg>`;
}

/** Zeichen, die eine Unterseite mit `zeichen:` im Kopf neben ihren Auftakt stellen kann. */
const ZEICHEN = {
	waage: () => waage_zeichen('symbol zeichen-waage', 'Zeichen der Styr-Waage')
};

function kopf_html({ titel, beschreibung, url, bild, bild_alt = 'Styr' }) {
	return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titel)}</title>
<meta name="description" content="${esc(beschreibung)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Styr">
<meta property="og:locale" content="de_DE">
<meta property="og:title" content="${esc(titel)}">
<meta property="og:description" content="${esc(beschreibung)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${bild}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(bild_alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1c1c1e" media="(prefers-color-scheme: dark)">
<link rel="icon" type="image/svg+xml" href="/marke.svg">
<link rel="icon" type="image/png" sizes="192x192" href="${SYMBOL_KLEIN}">
<link rel="apple-touch-icon" href="/symbol-180.png">
<link rel="alternate" type="text/plain" title="llms.txt" href="/llms.txt">
<link rel="stylesheet" href="/stil.css">
</head>`;
}

function leiste(aktiv) {
	const a = (wo) => (aktiv === wo ? ' aria-current="page"' : '');
	return `<header class="leiste"><div class="rahmen leiste-innen">
<a class="marke" href="${START}/">${marke('marke-zeichen', 24)}Styr</a>
<nav aria-label="Hauptnavigation"><a href="${DOCS}/"${a('docs')}>Doku</a><a href="${REPO_URL}" rel="noopener">GitHub</a></nav>
</div></header>`;
}

const fuss = `<footer class="fuss"><div class="rahmen">
<p>Styr ist freie Software unter der <a href="${LIZENZ_URL}" rel="noopener">AGPL-3.0</a>. Quellcode auf <a href="${REPO_URL}" rel="noopener">GitHub</a>.</p>
</div></footer>`;

const SKRIPT = `<script>
for (const k of document.querySelectorAll('.code .kopieren')) {
	if (!navigator.clipboard) continue;
	k.hidden = false;
	k.addEventListener('click', async () => {
		const text = k.parentElement.querySelector('code').innerText;
		try { await navigator.clipboard.writeText(text); k.textContent = 'Kopiert'; }
		catch { k.textContent = 'Nicht kopiert'; }
		setTimeout(() => (k.textContent = 'Kopieren'), 2000);
	});
}
</script>`;

/* ------------------------------------------------------------------ */
/* Bau                                                                 */
/* ------------------------------------------------------------------ */

function schreiben(datei, inhalt) {
	mkdirSync(dirname(datei), { recursive: true });
	writeFileSync(datei, inhalt);
}

function sitemap(urls) {
	return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n')}
</urlset>
`;
}

const robots = (basis) => `User-agent: *\nAllow: /\n\nSitemap: ${basis}/sitemap.xml\n`;

async function bauen() {
	rmSync(DIST, { recursive: true, force: true });
	const ZIEL_START = join(DIST, 'sty.re');
	const ZIEL_DOCS = join(DIST, 'docs.sty.re');
	const benutzte_bilder = new Map(); // Datei → Seiten

	// Gemeinsame Dateien: Stil, Symbol (Bytes aus app/static), og-Bild
	for (const ziel of [ZIEL_START, ZIEL_DOCS]) {
		mkdirSync(ziel, { recursive: true });
		copyFileSync(join(HIER, 'stil.css'), join(ziel, 'stil.css'));
		for (const s of ['symbol-180.png', 'symbol-192.png', 'symbol-512.png']) {
			const q = join(REPO, 'app/static', s);
			if (!existsSync(q)) abbrechen(`app/static/${s} fehlt.`);
			copyFileSync(q, join(ziel, s));
		}
		copyFileSync(join(BILDER, 'marke.svg'), join(ziel, 'marke.svg'));
		if (existsSync(join(BILDER, 'og.png'))) {
			mkdirSync(join(ziel, 'bilder'), { recursive: true });
			copyFileSync(join(BILDER, 'og.png'), join(ziel, 'bilder/og.png'));
		} else warnen('bilder/og.png fehlt. Erzeugen mit: node website/werkzeuge/og-bild.mjs');
	}

	const merken = (ctx, seite) => {
		for (const b of ctx.bilder) {
			if (!benutzte_bilder.has(b)) benutzte_bilder.set(b, new Set());
			benutzte_bilder.get(b).add(seite);
		}
	};

	/* --- Doku ------------------------------------------------------- */
	const variablen = await umgebungsvariablen();
	const dateien = readdirSync(join(INHALT, 'docs')).filter((d) => d.endsWith('.md'));
	const seiten = dateien
		.map((d) => {
			const roh = readFileSync(join(INHALT, 'docs', d), 'utf8');
			const { kopf, rumpf } = vorspann(roh, `inhalt/docs/${d}`);
			const slug = d.replace(/\.md$/, '');
			return {
				slug,
				pfad: slug === 'index' ? '/' : `/${slug}/`,
				titel: kopf.titel,
				navtitel: kopf.nav ?? kopf.titel,
				beschreibung: kopf.beschreibung,
				reihe: Number(kopf.reihe ?? 99),
				og: kopf.og,
				og_alt: kopf.og_alt,
				rumpf: platzhalter(rumpf)
			};
		})
		.sort((a, b) => a.reihe - b.reihe || a.slug.localeCompare(b.slug));
	if (!seiten.some((s) => s.slug === 'index')) abbrechen('inhalt/docs/index.md fehlt.');

	const nav = (aktiv) =>
		`<nav class="seiten" aria-label="Seiten der Doku"><ul>` +
		seiten
			.filter((s) => s.slug !== 'index')
			.map((s) => `<li><a href="${s.pfad}"${s.slug === aktiv ? ' aria-current="page"' : ''}>${esc(s.navtitel)}</a></li>`)
			.join('') +
		'</ul></nav>';

	const llms_voll = [`# Styr: Doku\n\n> ${BESCHREIBUNG}\n`];
	for (const s of seiten) {
		const ctx = { bilder: new Set(), ueberschriften: [] };
		let rumpf_md = s.rumpf;
		let html;
		if (rumpf_md.includes('{{umgebungsvariablen}}')) {
			const [vor, nach] = rumpf_md.split('{{umgebungsvariablen}}');
			const v = variablen_html(variablen);
			html = markdown(vor, ctx) + v.html + markdown(nach, ctx);
			rumpf_md = vor + variablen_markdown(variablen) + nach;
		} else html = markdown(rumpf_md, ctx);
		if (s.slug === 'index') {
			html +=
				'<ul class="inhalt">' +
				seiten
					.filter((x) => x.slug !== 'index')
					.map((x) => `<li><a href="${x.pfad}">${esc(x.titel)}</a><span>${esc(x.beschreibung)}</span></li>`)
					.join('') +
				'</ul>';
		}
		if (s.og) ctx.bilder.add(s.og);
		merken(ctx, `docs${s.pfad}`);
		const url = `${DOCS}${s.pfad}`;
		const titel = s.slug === 'index' ? 'Styr Doku' : `${s.titel} – Styr Doku`;
		const seite = `${kopf_html({ titel, beschreibung: s.beschreibung, url, bild: `${DOCS}/bilder/${s.og ?? 'og.png'}`, bild_alt: s.og_alt })}
<body class="doku">
${leiste('docs')}
<div class="rahmen doku-raster">
<details class="seitenmenue"><summary>Seiten</summary>${nav(s.slug)}</details>
<aside class="seitenleiste">${nav(s.slug)}</aside>
<main class="text">
${html}
</main>
</div>
${fuss}
${SKRIPT}
</body>
</html>
`;
		schreiben(join(ZIEL_DOCS, s.pfad, 'index.html'), seite);
		llms_voll.push(`\n---\n\n# ${s.titel}\n\nQuelle: ${url}\n\n${rumpf_md.replace(/^# .*\n/m, '').trim()}\n`);
	}

	// Weitere Seiten von sty.re: jede Datei in inhalt/ außer start.md wird /<name>/.
	const unterseiten = readdirSync(INHALT)
		.filter((d) => d.endsWith('.md') && d !== 'start.md')
		.map((d) => {
			const { kopf, rumpf } = vorspann(readFileSync(join(INHALT, d), 'utf8'), `inhalt/${d}`);
			return { pfad: `/${d.replace(/\.md$/, '')}/`, titel: kopf.titel, beschreibung: kopf.beschreibung, og: kopf.og, og_alt: kopf.og_alt, zeichen: kopf.zeichen, datei: d, rumpf: platzhalter(rumpf) };
		});

	const llms_kurz = (wo) => `# Styr

> ${BESCHREIBUNG} Styr läuft als Docker-Compose-Stack mit PostgreSQL und wird als Web-App auf dem Home-Bildschirm benutzt. Freie Software unter der AGPL-3.0.

Die Oberfläche und die Doku sind auf Deutsch.

## Doku

${seiten.map((s) => `- [${s.titel}](${DOCS}${s.pfad}): ${s.beschreibung}`).join('\n')}

## Weiteres

- [Startseite](${START}/): Überblick mit Bildschirmfotos
${unterseiten.map((u) => `- [${u.titel}](${START}${u.pfad}): ${u.beschreibung}`).join('\n')}
- [Quellcode](${REPO_URL}): GitHub
- [Alle Doku-Seiten in einer Datei](${wo}/llms-full.txt)
`;

	const docs_404 = `${kopf_html({ titel: 'Seite nicht gefunden – Styr Doku', beschreibung: 'Diese Seite gibt es nicht.', url: `${DOCS}/404.html`, bild: `${DOCS}/bilder/og.png` })}
<body class="doku">
${leiste('docs')}
<div class="rahmen doku-raster">
<details class="seitenmenue"><summary>Seiten</summary>${nav('')}</details>
<aside class="seitenleiste">${nav('')}</aside>
<main class="text"><h1>Seite nicht gefunden</h1><p>Diese Seite gibt es nicht. Links stehen die Seiten der Doku.</p></main>
</div>
${fuss}
</body>
</html>
`;
	schreiben(join(ZIEL_DOCS, '404.html'), docs_404);
	schreiben(join(ZIEL_DOCS, 'sitemap.xml'), sitemap(seiten.map((s) => `${DOCS}${s.pfad}`)));
	schreiben(join(ZIEL_DOCS, 'robots.txt'), robots(DOCS));

	/* --- Startseite ------------------------------------------------- */
	{
		const roh = readFileSync(join(INHALT, 'start.md'), 'utf8');
		const { kopf, rumpf } = vorspann(roh, 'inhalt/start.md');
		const ctx = { bilder: new Set(), ueberschriften: [] };
		// Der Teil vor <!-- auftakt --> steht neben dem Symbol.
		const [oben, ...rest] = rumpf.split(/^<!-- auftakt -->\r?$/m);
		if (!rest.length) abbrechen('inhalt/start.md: Die Zeile <!-- auftakt --> fehlt.');
		const html_oben = markdown(oben, ctx);
		const html_rest = markdown(rest.join('\n'), ctx);
		merken(ctx, 'sty.re/');
		const seite = `${kopf_html({ titel: kopf.titel, beschreibung: kopf.beschreibung, url: `${START}/`, bild: `${START}/bilder/og.png` })}
<body class="start">
${leiste('start')}
<main class="rahmen">
<section class="auftakt">
${marke('symbol', 104, 'Styr-Zeichen: ein Vorratsglas mit Haken')}
<div>
${html_oben}
</div>
</section>
${html_rest}
</main>
${fuss}
${SKRIPT}
</body>
</html>
`;
		schreiben(join(ZIEL_START, 'index.html'), seite);
		schreiben(
			join(ZIEL_START, '404.html'),
			`${kopf_html({ titel: 'Seite nicht gefunden – Styr', beschreibung: 'Diese Seite gibt es nicht.', url: `${START}/404.html`, bild: `${START}/bilder/og.png` })}
<body class="start">
${leiste('start')}
<main class="rahmen text"><h1>Seite nicht gefunden</h1><p>Diese Seite gibt es nicht. Weiter zur <a href="/">Startseite</a> oder zur <a href="${DOCS}/">Doku</a>.</p></main>
${fuss}
</body>
</html>
`
		);
		for (const u of unterseiten) {
			const ctx = { bilder: new Set(), ueberschriften: [] };
			let html;
			if (u.zeichen) {
				// Mit Zeichen: Der Teil vor <!-- auftakt --> steht daneben, wie auf der Startseite.
				const zeichen = ZEICHEN[u.zeichen];
				if (!zeichen) abbrechen(`inhalt/${u.datei}: Unbekanntes Zeichen „${u.zeichen}“, bekannt sind ${Object.keys(ZEICHEN).join(', ')}.`);
				const [oben, ...rest] = u.rumpf.split(/^<!-- auftakt -->\r?$/m);
				if (!rest.length) abbrechen(`inhalt/${u.datei}: Mit zeichen: braucht es die Zeile <!-- auftakt -->.`);
				const html_oben = markdown(oben, ctx);
				// Das erste Bild steht oben und lädt gleich.
				const html_rest = markdown(rest.join('\n'), ctx).replace(' loading="lazy"', '');
				html = `<section class="auftakt">\n${zeichen()}\n<div>\n${html_oben}\n</div>\n</section>\n${html_rest}`;
			} else {
				// Das erste Bild steht oben und lädt gleich.
				html = markdown(u.rumpf, ctx).replace(' loading="lazy"', '');
			}
			if (u.og) ctx.bilder.add(u.og);
			merken(ctx, `sty.re${u.pfad}`);
			schreiben(
				join(ZIEL_START, u.pfad, 'index.html'),
				`${kopf_html({ titel: u.titel, beschreibung: u.beschreibung, url: `${START}${u.pfad}`, bild: `${START}/bilder/${u.og ?? 'og.png'}`, bild_alt: u.og_alt })}
<body class="start">
${leiste('start')}
<main class="rahmen seite">
${html}
</main>
${fuss}
${SKRIPT}
</body>
</html>
`
			);
		}
		schreiben(join(ZIEL_START, 'sitemap.xml'), sitemap([`${START}/`, ...unterseiten.map((u) => `${START}${u.pfad}`)]));
		schreiben(join(ZIEL_START, 'robots.txt'), robots(START));
	}

	/* --- llms.txt --------------------------------------------------- */
	for (const u of unterseiten) llms_voll.push(`\n---\n\n# ${u.titel}\n\nQuelle: ${START}${u.pfad}\n\n${u.rumpf.replace(/^# .*\n/m, '').trim()}\n`);
	for (const [wo, ziel] of [[DOCS, ZIEL_DOCS], [START, ZIEL_START]]) {
		schreiben(join(ziel, 'llms.txt'), llms_kurz(wo));
		schreiben(join(ziel, 'llms-full.txt'), llms_voll.join(''));
	}

	/* --- Bilder ----------------------------------------------------- */
	for (const [bild, wo] of benutzte_bilder) {
		const q = join(BILDER, bild);
		if (!existsSync(q)) {
			warnen(`Bild fehlt: website/bilder/${bild} (auf ${[...wo].join(', ')})`);
			continue;
		}
		for (const seite of wo) {
			const ziel = seite.startsWith('docs') ? ZIEL_DOCS : ZIEL_START;
			mkdirSync(dirname(join(ziel, 'bilder', bild)), { recursive: true });
			copyFileSync(q, join(ziel, 'bilder', bild));
		}
	}

	/* --- Prüfen ----------------------------------------------------- */
	linkpruefer({ [START]: ZIEL_START, [DOCS]: ZIEL_DOCS }, new Set(benutzte_bilder.keys()));
	variablen_pruefen(variablen);

	const anzahl = (d) => alle_dateien(d).filter((f) => f.endsWith('.html')).length;
	console.log(`sty.re:      ${anzahl(ZIEL_START)} Seiten  → ${relative(process.cwd(), ZIEL_START)}`);
	console.log(`docs.sty.re: ${anzahl(ZIEL_DOCS)} Seiten  → ${relative(process.cwd(), ZIEL_DOCS)}`);
	console.log(`Umgebungsvariablen aus app/src/env.ts: ${variablen.length}`);
	for (const w of warnungen) console.warn(`Warnung: ${w}`);
	if (process.argv.includes('--beta')) beta(ZIEL_START, ZIEL_DOCS);
}

/**
 * Vorschau: dieselben Dateien, nur mit den beta-Adressen. Geprüft wird
 * vorher mit den echten Adressen, hier wird nur noch ersetzt. Die Doku
 * kommt auf einen eigenen Namen statt unter /docs/, weil alle Verweise
 * wurzelrelativ sind.
 */
const BETA = { [DOCS]: 'https://beta-docs.sty.re', [START]: 'https://beta.sty.re' };
function beta(ZIEL_START, ZIEL_DOCS) {
	for (const ordner of [ZIEL_START, ZIEL_DOCS]) {
		for (const datei of alle_dateien(ordner).filter((f) => /\.(html|xml|txt)$/.test(f))) {
			let text = readFileSync(datei, 'utf8');
			for (const [echt, vorschau] of Object.entries(BETA)) text = text.replaceAll(echt, vorschau);
			writeFileSync(datei, text);
		}
		writeFileSync(join(ordner, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
	}
	console.log('Fassung für beta.sty.re und beta-docs.sty.re');
}

function alle_dateien(ordner) {
	const aus = [];
	for (const n of readdirSync(ordner)) {
		const p = join(ordner, n);
		if (statSync(p).isDirectory()) aus.push(...alle_dateien(p));
		else aus.push(p);
	}
	return aus;
}

/**
 * Jeder Verweis auf sty.re oder docs.sty.re (absolut, wurzelrelativ oder
 * mit Anker) muss auf eine erzeugte Datei zeigen, ein Anker auf eine id
 * dort. Fehlende Bilder aus bilder/ sind nur eine Warnung.
 */
function linkpruefer(seiten, erwartete_bilder) {
	const ids = new Map();
	const ids_von = (datei) => {
		if (!ids.has(datei)) ids.set(datei, new Set([...readFileSync(datei, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
		return ids.get(datei);
	};
	const tot = [];
	for (const [basis, ordner] of Object.entries(seiten)) {
		for (const datei of alle_dateien(ordner).filter((f) => f.endsWith('.html'))) {
			const html = readFileSync(datei, 'utf8');
			for (const m of html.matchAll(/\s(?:href|src|srcset)="([^"]+)"/g)) {
				let ziel = m[1].replace(/&amp;/g, '&');
				if (/^(mailto:|#$)/.test(ziel)) continue;
				let wurzel = ordner;
				if (/^https?:\/\//.test(ziel)) {
					const passend = Object.keys(seiten).find((b) => ziel === b || ziel.startsWith(`${b}/`) || ziel.startsWith(`${b}#`));
					if (!passend) continue;
					wurzel = seiten[passend];
					ziel = ziel.slice(passend.length) || '/';
				} else if (ziel.startsWith('#')) {
					ziel = '/' + relative(ordner, datei).replace(/\\/g, '/').replace(/index\.html$/, '') + ziel;
				} else if (!ziel.startsWith('/')) {
					tot.push(`${relative(DIST, datei)}: relativer Link ${ziel} (bitte wurzelrelativ schreiben)`);
					continue;
				}
				const [pfad, frag] = ziel.split('#');
				let f = join(wurzel, decodeURI(pfad));
				if (pfad.endsWith('/')) f = join(f, 'index.html');
				if (!existsSync(f)) {
					const bild = /^\/bilder\/(.+)$/.exec(pfad);
					if (bild && erwartete_bilder.has(bild[1])) continue; // schon als Warnung gemeldet
					tot.push(`${relative(DIST, datei)} → ${m[1]}`);
					continue;
				}
				if (frag && f.endsWith('.html') && !ids_von(f).has(frag)) tot.push(`${relative(DIST, datei)} → ${m[1]} (Anker fehlt)`);
			}
		}
	}
	if (tot.length) abbrechen(`tote interne Links:\n  ${tot.join('\n  ')}`);
}

/** Variablen, die die Doku nennt, sollte es in env.ts oder der Compose-Datei geben. */
function variablen_pruefen(variablen) {
	const bekannt = new Set(variablen.map((v) => v.name));
	const compose = readFileSync(join(REPO, 'docker/docker-compose.yml'), 'utf8') + readFileSync(join(REPO, 'app/start.sh'), 'utf8');
	for (const m of compose.matchAll(/\b([A-Z][A-Z0-9]*_[A-Z0-9_]+|ORIGIN|TZ|PORT)\b/g)) bekannt.add(m[1]);
	for (const d of readdirSync(join(INHALT, 'docs'))) {
		const text = readFileSync(join(INHALT, 'docs', d), 'utf8');
		for (const m of text.matchAll(/`((?:OIDC|HA|VAPID|OFF|OPEN|LOKALE|DB|METRIK|STYR|SCHEIN)_[A-Z0-9_]+)/g)) {
			if (!bekannt.has(m[1])) warnen(`inhalt/docs/${d} nennt ${m[1]}, das es in app/src/env.ts noch nicht gibt.`);
		}
	}
}

await bauen();
