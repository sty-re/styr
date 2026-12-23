/** Ergebnisse für Menschen: Werte als Zeilen, Listen als schlichte Tabelle. */

/**
 * Steuerzeichen und Zeichen, die die Leserichtung drehen. Ein Posten auf der
 * Liste kann von jemand anderem stammen, und auch Feldnamen und Hilfetexte
 * kommen vom Server: Nichts davon soll das Terminal umfärben, leeren oder
 * Eingaben vortäuschen.
 */
const STEUER = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;
export const sauber = (t) => String(t).replace(STEUER, ' ');

/** Der einzige Weg ins Terminal, außer für Bytes (`--ausgabe -`) und MCP. */
export const zeile = (t) => void process.stdout.write(`${sauber(t)}\n`);
/** Hinweise, Fragen und Fehler: nie in die Ausgabe, die jemand weiterverarbeitet. */
export const melden = (t, ende = '\n') => void process.stderr.write(`${sauber(t)}${ende}`);
/** JSON bleibt gültig und dasselbe, nur geschrieben mit \u… statt mit dem Zeichen selbst. */
export const als_json = (x, einzug = 2) =>
	JSON.stringify(x, null, einzug).replace(STEUER, (z) => (z === '\t' ? z : `\\u${z.charCodeAt(0).toString(16).padStart(4, '0')}`));

const ist_objekt = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const ist_bild = (x) => ist_objekt(x) && typeof x.base64 === 'string';
const leer = (x) => x === null || x === undefined || x === '';
/** Passt in eine Zeile oder Zelle: Text, Zahl oder eine Liste davon. */
const ist_wert = (x) => (Array.isArray(x) ? x.every((y) => typeof y !== 'object') : typeof x !== 'object');
const titel = (k) => sauber(k).replace(/\s*\n\s*/g, ' ').replaceAll('_', ' ').replace(/([a-zäöü])([A-Z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`);

function wert(x) {
	if (leer(x)) return '';
	if (Array.isArray(x)) return x.map(wert).join(', ');
	if (typeof x === 'boolean') return x ? 'ja' : 'nein';
	if (typeof x === 'number') return String(x).replace('.', ',');
	// Zeitpunkte in der Zeitzone des Terminals, Tage bleiben Tage.
	if (typeof x === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(x)) {
		const d = new Date(x);
		const zwei = (n) => String(n).padStart(2, '0');
		return x.endsWith('T00:00:00.000Z') ? x.slice(0, 10) : `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())} ${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
	}
	return sauber(x);
}

function spalten_waehlen(zeilen, wunsch) {
	const gefuellt = (k) => zeilen.some((z) => !leer(z[k]) && z[k].length !== 0 && ist_wert(z[k]));
	const passend = (wunsch ?? []).filter((k) => zeilen.some((z) => k in z));
	if (passend.length > 1) return passend.filter(gefuellt);
	const alle = [...new Set(zeilen.flatMap((z) => Object.keys(z)))].filter(gefuellt);
	const id = alle.filter((k) => k === 'id');
	return [...alle.filter((k) => k !== 'id' && !/(_id|Id|_url)$/.test(k)), ...id];
}

export function tabelle(zeilen, wunsch, breite = process.stdout.isTTY ? process.stdout.columns : Infinity) {
	const spalten = spalten_waehlen(zeilen, wunsch);
	if (spalten.length === 0) return zeilen.map(() => '…').join('\n');
	const werte = zeilen.map((z) => spalten.map((k) => wert(z[k]).replace(/\s*\n\s*/g, ' ')));
	const kopf = spalten.map(titel);
	const breiten = kopf.map((k, i) => Math.max(k.length, ...werte.map((w) => [...w[i]].length)));
	// Zu breit fürs Fenster: Die längste Spalte gibt nach, eine ID nie, die braucht man ganz.
	let zu_viel = breiten.reduce((a, b) => a + b + 2, -2) - (breite ?? Infinity);
	while (zu_viel > 0) {
		const i = breiten.reduce((m, b, j) => (!/id$/i.test(spalten[j]) && b > (breiten[m] ?? 0) ? j : m), -1);
		if (i < 0 || breiten[i] <= 12) break;
		const kuerzer = Math.min(zu_viel, breiten[i] - 12);
		breiten[i] -= kuerzer;
		zu_viel -= kuerzer;
	}
	const zelle = (t, i) => {
		const z = [...t];
		return z.length > breiten[i] ? `${z.slice(0, breiten[i] - 1).join('')}…` : t + ' '.repeat(breiten[i] - z.length);
	};
	return [kopf, ...werte].map((z) => z.map(zelle).join('  ').trimEnd()).join('\n');
}

export function ergebnis_zeigen(ergebnis, spalten) {
	const bloecke = [];
	const gehen = (o, vor) => {
		const name = (k) => (vor ? `${vor} ${titel(k)}` : titel(k));
		const da = Object.entries(o).filter(([, x]) => !leer(x));
		const zeilig = ([, x]) => ist_bild(x) || (ist_wert(x) && !(typeof x === 'string' && x.includes('\n')));
		// Erst die kurzen Angaben, dann Tabellen, Untergeordnetes und lange Texte.
		const zeilen = da.filter(zeilig).map(([k, x]) => {
			if (ist_bild(x)) return `${name(k)}: ${x.typ}, ${Math.ceil(x.groesse / 1024)} kB, speichern mit --ausgabe <datei>`;
			return `${name(k)}: ${Array.isArray(x) && x.length === 0 ? '–' : wert(x)}`;
		});
		if (zeilen.length > 0) bloecke.push(zeilen.join('\n'));
		for (const [k, x] of da.filter((e) => !zeilig(e))) {
			if (Array.isArray(x)) bloecke.push(`${name(k)}\n${tabelle(x, spalten)}`);
			else if (typeof x === 'string') bloecke.push(`${name(k)}\n${sauber(x.trimEnd())}`);
			// Ein einzelnes Ding, das alle Spalten hat, ist eine Tabelle mit einer Zeile.
			else if (spalten?.every((s) => s in x)) bloecke.push(tabelle([x], spalten));
			// Steht es allein da, braucht es seinen Namen nicht vor jeder Zeile.
			else gehen(x, da.length === 1 ? '' : name(k));
		}
	};
	gehen(ergebnis, '');
	return bloecke.join('\n\n') || 'Nichts da.';
}
