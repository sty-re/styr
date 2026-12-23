/** Hilfetexte, gebaut aus dem Verzeichnis des Servers. */
import { strich } from './argumente.mjs';
import { sauber } from './ausgabe.mjs';

const paare = (zeilen) => {
	const breite = Math.max(...zeilen.map(([a]) => a.length));
	return zeilen.map(([a, b]) => `  ${a.padEnd(breite)}  ${b}`.trimEnd()).join('\n');
};
const kurz = (t) => sauber(t).split(/(?<=[.!?]) /)[0];

export function hilfe(befehle) {
	const eigene = paare([
		['styr anmelden <adresse>', 'Dieses Terminal mit Styr verbinden, bestätigt im Browser'],
		['styr status', 'Mit welchem Styr und als wer'],
		['styr abmelden', 'Schlüssel widerrufen und vergessen'],
		['styr mcp [--dateien <ordner>]', 'MCP-Server für Assistenten (stdio), Dateien nur aus diesem Ordner'],
		['styr hilfe <bereich> [befehl]', 'Mehr dazu']
	]);
	const optionen = paare([
		['--json', 'Antwort als JSON, mit allem, was Styr dazu weiß'],
		['--ids', 'IDs dazu anzeigen, für Namen, die nicht eindeutig sind'],
		['--ja', 'Vor dem Löschen nicht nachfragen'],
		['--ausgabe <datei>', 'Bild in eine Datei schreiben, - für die Standardausgabe']
	]);
	const teile = [`Aufruf: styr <bereich> <befehl> [angaben]\n\n${eigene}`];
	if (befehle) {
		const gruppen = Map.groupBy(befehle, (b) => b.gruppe);
		teile.push(`Bereiche\n${paare([...gruppen].map(([g, bs]) => [g, bs.map((b) => strich(b.name.slice(g.length + 1))).join(', ')]))}`);
	} else teile.push('Die Bereiche und Befehle zeigt styr nach dem Anmelden.');
	teile.push(`Optionen\n${optionen}`);
	return teile.join('\n\n');
}

export function gruppe_hilfe(befehle, gruppe) {
	const eigene = befehle.filter((b) => b.gruppe === gruppe);
	return `${paare(eigene.map((b) => [`styr ${gruppe} ${strich(b.name.slice(gruppe.length + 1))}`, kurz(b.beschreibung)]))}\n\nAngaben zu einem Befehl: styr hilfe ${gruppe} <befehl>`;
}

function art(s) {
	// Ein Geheimnis steht nie hinter dem Namen, also auch nicht in der Hilfe.
	if (s.writeOnly) return '';
	if (s.contentEncoding) return { 'application/octet-stream': 'datei', 'audio/*': 'tondatei' }[s.contentMediaType] ?? 'bilddatei';
	if (s.enum) return s.enum.filter((x) => x !== null).join('|');
	const t = [s.type].flat()[0];
	if (s.format === 'date') return 'JJJJ-MM-TT';
	if (s.format === 'uuid') return 'id';
	return { string: 'text', number: 'zahl', integer: 'zahl', boolean: '', array: s.items?.type === 'object' ? 'json' : 'text …', object: 'json' }[t] ?? t;
}

export function befehl_hilfe(b) {
	const felder = Object.entries(b.eingabe.properties ?? {});
	// Danach fragt styr selbst.
	const pflicht = new Set((b.eingabe.required ?? []).filter((n) => n !== 'empfaenger'));
	const [gruppe, name] = b.name.split('.');
	const aufruf = ['styr', gruppe, strich(name), ...felder.filter(([n, s]) => pflicht.has(n) && !s.writeOnly).map(([n]) => `<${strich(n)}>`)].join(' ');
	const geheim = felder.filter(([, s]) => s.writeOnly);
	const teile = [sauber(b.beschreibung), `Aufruf: ${aufruf}${felder.some(([n, s]) => !pflicht.has(n) || s.writeOnly) ? ' [optionen]' : ''}`];
	if (felder.length > 0) {
		teile.push(
			paare(felder.map(([n, s]) => [`--${strich(n)}${art(s) ? ` <${art(s)}>` : ''}`, `${sauber(s.description ?? '')}${s.writeOnly ? (pflicht.has(n) ? ' (nötig, wird verdeckt abgefragt)' : ' (wird verdeckt abgefragt)') : pflicht.has(n) ? ' (nötig)' : ''}`]))
		);
		if (geheim.length > 0) {
			const n = strich(geheim[0][0]);
			teile.push(`Geheimes nimmt styr nie als Argument. Ohne Terminal: --${n}-datei <pfad>, oder --${n}-datei - für die Standardeingabe${geheim.length > 1 ? ', mehrere zusammen mit --eingabe-json -' : ''}.`);
		}
		teile.push('Jedes Feld geht auch aus einer Datei oder der Standardeingabe: --feld-datei <pfad|->.');
	}
	return teile.join('\n\n');
}
