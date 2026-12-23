/** Der Weg ins Terminal: ohne Steuerzeichen, in der Breite des Fensters. Was dasteht, baut der Server. */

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

/** Eine Zeile in die Breite des Fensters gesetzt. Der Umbruch rückt so weit ein wie die Zeile selbst, hinter „3.  “ auch. */
function umbrechen(zeile_roh, breite) {
	if ([...zeile_roh].length <= breite) return zeile_roh;
	const einzug = zeile_roh.match(/^\s*(?:\d+\.\s+)?/)[0].length;
	const zeilen = [zeile_roh.slice(0, einzug)];
	for (const wort of zeile_roh.slice(einzug).split(' ')) {
		const letzte = zeilen.at(-1);
		const leer = zeilen.length === 1 ? letzte.length === einzug : letzte.trim() === '';
		if (leer) zeilen[zeilen.length - 1] += wort;
		else if ([...letzte].length + 1 + [...wort].length <= breite) zeilen[zeilen.length - 1] += ` ${wort}`;
		else zeilen.push(' '.repeat(einzug) + wort);
	}
	return zeilen.join('\n');
}

function tabelle({ spalten, zeilen }, ids, breite) {
	const mit_ids = ids && zeilen.some((z) => z.id);
	const eine_zeile = (t) => sauber(t).replace(/\s*\n\s*/g, ' ');
	const alle = [[...spalten, ...(mit_ids ? ['ID'] : [])], ...zeilen.map((z) => [...z.werte, ...(mit_ids ? [z.id ?? ''] : [])])].map((z) => z.map(eine_zeile));
	const breiten = alle[0].map((_, i) => Math.max(...alle.map((z) => [...z[i]].length)));
	// Zu breit fürs Fenster: Die längste Spalte gibt nach, eine ID nie, die braucht man ganz.
	const kuerzbar = mit_ids ? breiten.length - 1 : breiten.length;
	let zu_viel = breiten.reduce((a, b) => a + b + 2, -2) - breite;
	while (zu_viel > 0) {
		const i = breiten.slice(0, kuerzbar).reduce((m, b, j, a) => (b > a[m] ? j : m), 0);
		if (kuerzbar === 0 || breiten[i] <= 12) break;
		const kuerzer = Math.min(zu_viel, breiten[i] - 12);
		breiten[i] -= kuerzer;
		zu_viel -= kuerzer;
	}
	const zelle = (t, i) => {
		const z = [...t];
		return z.length > breiten[i] ? `${z.slice(0, breiten[i] - 1).join('')}…` : t + ' '.repeat(breiten[i] - z.length);
	};
	return alle.map((z) => z.map(zelle).join('  ').trimEnd()).join('\n');
}

/**
 * Was der Server für Menschen zurückgibt (`anzeige`): Sätze und Tabellen,
 * eine Leerzeile dazwischen. IDs stehen nur mit `ids` da.
 */
export function anzeige_zeigen(bloecke, { ids = false, breite = process.stdout.isTTY ? process.stdout.columns : Infinity } = {}) {
	const lesbar = Math.min(breite, 100);
	return bloecke
		.map((b) => {
			if (b.spalten) return tabelle(b, ids, breite);
			const text = sauber(b.text).split('\n').map((z) => umbrechen(z, breite === Infinity ? breite : lesbar)).join('\n');
			return ids && b.id ? `${text}\nID ${sauber(b.id)}` : text;
		})
		.join('\n\n');
}
