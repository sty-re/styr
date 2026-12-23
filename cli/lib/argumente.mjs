/** Von den Wörtern im Terminal zur Eingabe eines Befehls, geführt vom JSON-Schema des Servers. */
import { readFileSync } from 'node:fs';
import { Abbruch, AUFRUF } from './fehler.mjs';
import { melden } from './ausgabe.mjs';
import { bild_als_base64, ton_als_base64 } from './bild.mjs';

const falsch = (satz) => new Abbruch(satz, AUFRUF);

/** `zutat-hinzufügen` → `zutat_hinzufuegen` */
const glatt = (t) =>
	t.toLowerCase().replaceAll('-', '_').replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss');
export const strich = (t) => t.replaceAll('_', '-');

/** Optionen, die für jeden Befehl gelten. Alles andere bleibt in `worte`. */
export function optionen_trennen(argv) {
	const optionen = {};
	const worte = [];
	for (let i = 0; i < argv.length; i++) {
		const w = argv[i];
		if (w === '--') {
			worte.push(...argv.slice(i));
			break;
		}
		if (w === '--json') optionen.json = true;
		else if (w === '--ids') optionen.ids = true;
		else if (w === '--ja') optionen.ja = true;
		else if (w === '--hilfe' || w === '--help' || w === '-h') optionen.hilfe = true;
		else if (w === '--ausgabe' || w.startsWith('--ausgabe=')) {
			optionen.ausgabe = w.includes('=') ? w.slice(w.indexOf('=') + 1) : argv[++i];
			if (!optionen.ausgabe) throw falsch('--ausgabe braucht einen Dateinamen (oder - für die Standardausgabe).');
		} else worte.push(w);
	}
	return { optionen, worte };
}

/** `liste eintragen …`, `liste.eintragen …` oder nur `liste` (dann der Befehl, der anzeigt). */
export function befehl_finden(befehle, worte, bereich = 'alles') {
	const gruppen = [...new Set(befehle.map((b) => b.gruppe))];
	const [g, ...punkt] = glatt(worte[0] ?? '').split('.');
	if (!gruppen.includes(g)) {
		const recht = bereich === 'alles' ? '' : ` Dieser Schlüssel darf nur „${bereich}“.`;
		throw falsch(`„${worte[0]}“ kenne ich nicht.${recht} Bereiche: ${gruppen.join(', ')}. Mehr mit: styr hilfe`);
	}
	const zweites = punkt.length > 0 ? punkt.join('.') : worte[1];
	const uebrig = worte.slice(punkt.length > 0 ? 1 : 2);
	if (zweites !== undefined && !zweites.startsWith('-')) {
		const befehl = befehle.find((b) => b.name === `${g}.${glatt(zweites)}`);
		if (!befehl) {
			const namen = befehle.filter((b) => b.gruppe === g).map((b) => strich(b.name.slice(g.length + 1)));
			throw falsch(`„styr ${g} ${zweites}“ gibt es nicht. Es gibt: ${namen.join(', ')}.`);
		}
		return { befehl, gruppe: g, uebrig, ausdruecklich: true };
	}
	// `styr rezepte` zeigt die Liste, nicht ein einzelnes Rezept: Das bräuchte einen Namen.
	const befehl = ['zeigen', 'liste', 'info'].map((n) => befehle.find((b) => b.name === `${g}.${n}` && !b.eingabe.required?.length)).find(Boolean) ?? null;
	return { befehl, gruppe: g, uebrig: worte.slice(1), ausdruecklich: false };
}

const arten = (s) => [s.type ?? []].flat();
const ist = (s, art) => arten(s).includes(art);
const nicht_hier = (n) => `„${n}“ ist geheim und gehört nicht auf die Kommandozeile. Mit --${strich(n)} ohne Wert fragt styr danach, sonst --${strich(n)}-datei <pfad>.`;
const freier_text = (s) => ist(s, 'string') && !s.enum && !s.format && !s.contentEncoding && !s.writeOnly;

/** stdin nur einmal lesen, auch wenn zwei Felder „-“ sagen. */
let stdin_gelesen = false;
function bytes_lesen(pfad) {
	if (pfad === '-') {
		if (stdin_gelesen) throw falsch('Die Standardeingabe (-) lässt sich nur für ein Feld benutzen.');
		stdin_gelesen = true;
	}
	try {
		return readFileSync(pfad === '-' ? 0 : pfad);
	} catch (f) {
		if (pfad === '-' && f.code === 'EOF') return Buffer.alloc(0);
		throw falsch(`${pfad === '-' ? 'Die Standardeingabe' : pfad} lässt sich nicht lesen (${f.code}).`);
	}
}
const text_lesen = (pfad) => bytes_lesen(pfad).toString('utf8').replace(/^\uFEFF/, '').replace(/\r?\n$/, '');

function wert_lesen(name, schema, roh) {
	const feld = `--${strich(name)}`;
	if (schema.contentEncoding === 'base64') {
		const bytes = bytes_lesen(roh);
		if (schema.contentMediaType === 'audio/*') return ton_als_base64(bytes, roh);
		return schema.contentMediaType === 'application/octet-stream' ? bytes.toString('base64') : bild_als_base64(bytes, roh);
	}
	if (roh === '' && ist(schema, 'null')) return null;
	if (ist(schema, 'number') || ist(schema, 'integer')) {
		const n = Number(roh.trim().replace(',', '.'));
		if (roh.trim() === '' || !Number.isFinite(n)) throw falsch(`${feld} braucht eine Zahl, nicht „${roh}“.`);
		return n;
	}
	if (ist(schema, 'boolean')) {
		if (/^(ja|an|true|1)$/i.test(roh)) return true;
		if (/^(nein|aus|false|0)$/i.test(roh)) return false;
		throw falsch(`${feld} braucht ja oder nein, nicht „${roh}“.`);
	}
	if (ist(schema, 'array') || ist(schema, 'object')) {
		let wert;
		try {
			wert = JSON.parse(roh);
		} catch {
			throw falsch(`${feld} braucht JSON. Länger geht es mit ${feld}-datei.`);
		}
		// Die ganze Antwort eines löschenden Befehls (--json) reicht zum Wiederherstellen.
		return ist(schema, 'array') && Array.isArray(wert?.geloescht) ? wert.geloescht : wert;
	}
	return roh;
}

/** Fragt ein Geheimnis ab, ohne es zu zeigen. */
function geheim_fragen(name, beschreibung) {
	const { stdin } = process;
	if (!stdin.isTTY) throw falsch(`„${name}“ ist geheim und kommt aus einer Datei oder der Standardeingabe: --${strich(name)}-datei -`);
	return new Promise((fertig, abbrechen) => {
		melden(`${beschreibung}: `, '');
		stdin.setRawMode(true);
		stdin.setEncoding('utf8');
		stdin.resume();
		let wert = '';
		const ende = (f) => {
			stdin.setRawMode(false);
			stdin.pause();
			stdin.off('data', taste);
			melden('');
			f();
		};
		const taste = (stueck) => {
			for (const z of stueck) {
				if (z === '\r' || z === '\n') return ende(() => fertig(wert));
				if (z === '\u0003') return ende(() => abbrechen(new Abbruch('Abgebrochen.', 1)));
				if (z === '\u007f' || z === '\b') wert = [...wert].slice(0, -1).join('');
				else if (z >= ' ') wert += z;
			}
		};
		stdin.on('data', taste);
	});
}

/** Baut die Eingabe. Pflichtfelder gehen auch ohne Namen, in ihrer Reihenfolge. */
export async function eingabe_lesen(befehl, worte) {
	const felder = befehl.eingabe.properties ?? {};
	// Wohin etwas geht, klärt empfaenger.mjs. Kein loses Wort landet dort.
	const pflicht = (befehl.eingabe.required ?? []).filter((n) => n !== 'empfaenger');
	const eingabe = {};
	const geheim = new Set();
	const frei = [];

	const setzen = (name, wert) => {
		const s = felder[name];
		// Listen wachsen mit jeder Nennung: --vorrat Mehl --vorrat Eier
		if (ist(s, 'array') && !Array.isArray(wert)) eingabe[name] = [...(eingabe[name] ?? []), wert];
		else eingabe[name] = wert;
	};
	const lesen = (name, roh) => {
		const s = felder[name];
		// `--wartet-auf=` heißt: auf keinen.
		if (roh === '' && ist(s, 'array')) return void (eingabe[name] = []);
		return setzen(name, ist(s, 'array') && !ist(s.items ?? {}, 'object') ? wert_lesen(name, s.items ?? {}, roh) : wert_lesen(name, s, roh));
	};

	for (let i = 0; i < worte.length; i++) {
		const w = worte[i];
		if (w === '--') {
			frei.push(...worte.slice(i + 1));
			break;
		}
		if (!w.startsWith('--')) {
			frei.push(w);
			continue;
		}
		const gleich = w.indexOf('=');
		let name = glatt(gleich < 0 ? w.slice(2) : w.slice(2, gleich));
		const naechstes = () => {
			if (gleich >= 0) return w.slice(gleich + 1);
			if (worte[i + 1] === undefined || (worte[i + 1].startsWith('--') && worte[i + 1] !== '--')) throw falsch(`${w} braucht einen Wert.`);
			return worte[++i];
		};
		if (name === 'eingabe_json') {
			try {
				// Nur, was der Befehl kennt: So passt auch die Antwort eines anderen Befehls.
				const o = JSON.parse(text_lesen(naechstes()));
				for (const k of Object.keys(felder)) if (Object.hasOwn(o, k)) eingabe[k] = o[k];
			} catch (f) {
				throw f instanceof Abbruch ? f : falsch('--eingabe-json braucht eine Datei mit einem JSON-Objekt.');
			}
		} else if (Object.hasOwn(felder, name)) {
			const s = felder[name];
			if (s.writeOnly) {
				// Steht doch etwas dahinter, nicht wiederholen, was es war.
				if (gleich >= 0 || (worte[i + 1] !== undefined && !worte[i + 1].startsWith('--'))) throw falsch(nicht_hier(name));
				geheim.add(name);
			}
			else if (ist(s, 'boolean') && gleich < 0) setzen(name, true);
			else lesen(name, naechstes());
		} else if (name.startsWith('kein_') && Object.hasOwn(felder, name.slice(5)) && ist(felder[name.slice(5)], 'boolean')) {
			setzen(name.slice(5), false);
		} else if (name.endsWith('_datei') && Object.hasOwn(felder, (name = name.slice(0, -6)))) {
			const s = felder[name];
			const pfad = naechstes();
			setzen(name, s.contentEncoding ? wert_lesen(name, s, pfad) : ist(s, 'array') || ist(s, 'object') ? wert_lesen(name, s, text_lesen(pfad)) : text_lesen(pfad));
		} else {
			const bekannt = Object.keys(felder).map((f) => `--${strich(f)}`);
			throw falsch(`${w} gibt es hier nicht.${bekannt.length > 0 ? ` Es gibt: ${bekannt.join(', ')}.` : ''}`);
		}
	}

	// Bei Befehlen mit Geheimnis könnte das lose Wort das Geheimnis sein.
	const wort = (w) => (Object.values(felder).some((s) => s.writeOnly) ? 'Ein Wort' : `„${w}“`);
	const offen = pflicht.filter((n) => eingabe[n] === undefined && !felder[n].writeOnly);
	// Ohne Pflichtfeld gilt ein loses Wort dem ersten freien: `styr rezepte liste nudel`
	const ziele = offen.length > 0 ? offen : pflicht.length === 0 ? Object.keys(felder).filter((n) => n !== 'empfaenger' && eingabe[n] === undefined).slice(0, 1) : [];
	if (frei.length > 0 && ziele.length === 0) throw falsch(`${wort(frei[0])} passt hier nicht mehr hin. Hilfe: styr hilfe ${strich(befehl.name.replace('.', ' '))}`);
	for (const [i, name] of ziele.entries()) {
		if (frei.length === 0) break;
		const letztes = i === ziele.length - 1;
		if (letztes && ist(felder[name], 'array')) while (frei.length > 0) lesen(name, frei.shift());
		// `styr liste eintragen 2 l Milch` geht auch ohne Anführungszeichen.
		else if (letztes && freier_text(felder[name])) lesen(name, frei.splice(0).join(' '));
		else lesen(name, frei.shift());
	}
	if (frei.length > 0) throw falsch(`${wort(frei[0])} ist zu viel. Namen mit Leerzeichen in Anführungszeichen setzen.`);

	for (const n of pflicht) if (felder[n].writeOnly && eingabe[n] === undefined) geheim.add(n);
	for (const n of geheim) eingabe[n] = await geheim_fragen(n, felder[n].description ?? n);

	const fehlt = pflicht.filter((n) => eingabe[n] === undefined);
	if (fehlt.length > 0) throw falsch(`Es fehlt: ${fehlt.map(strich).join(', ')}. Hilfe: styr hilfe ${strich(befehl.name.replace('.', ' '))}`);
	return eingabe;
}
