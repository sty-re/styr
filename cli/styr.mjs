#!/usr/bin/env node
/**
 * `styr`: Styr im Terminal. Was es kann, sagt der Server
 * (`GET /api/v1/befehle`), hier steht nur, wie man es aufruft und zeigt.
 * Anleitung: docs/mcp-cli.md.
 */
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { abmelden, anmelden, status } from './lib/anmelden.mjs';
import { befehl_finden, eingabe_lesen, optionen_trennen } from './lib/argumente.mjs';
import { als_json, anzeige_zeigen, melden, sauber, zeile } from './lib/ausgabe.mjs';
import { Abbruch, AUFRUF } from './lib/fehler.mjs';
import { befehl_hilfe, gruppe_hilfe, hilfe } from './lib/hilfe.mjs';
import { mcp } from './lib/mcp.mjs';
import { empfaenger_klaeren } from './lib/empfaenger.mjs';
import { aufrufen } from './lib/netz.mjs';
import { zugang_lesen } from './lib/zugang.mjs';

async function verzeichnis() {
	const zugang = zugang_lesen();
	const { befehle, bereich } = await aufrufen(zugang, '/api/v1/befehle');
	return { zugang, befehle, bereich };
}

async function bestaetigt(befehl, optionen) {
	if (!befehl.zerstoerend || optionen.ja || !process.stdin.isTTY || !process.stderr.isTTY) return true;
	const frage = createInterface({ input: process.stdin, output: process.stderr });
	const antwort = await frage.question(`${sauber(befehl.beschreibung)}\nWirklich? [j/N] `);
	frage.close();
	return /^(j|ja|y|yes)$/i.test(antwort.trim());
}

async function hauptprogramm(argv) {
	const [erstes, ...rest] = argv;
	if (erstes === '--version' || erstes === '-v') {
		const { default: paket } = await import('./package.json', { with: { type: 'json' } });
		return zeile(paket.version);
	}
	if (erstes === 'anmelden') return anmelden(rest);
	if (erstes === 'abmelden') return abmelden();
	if (erstes === 'status') return status(rest);
	if (erstes === 'mcp') return mcp(rest);
	if (erstes === undefined || ['hilfe', 'help', '--hilfe', '--help', '-h'].includes(erstes)) {
		let befehle = null;
		try {
			({ befehle } = await verzeichnis());
		} catch (f) {
			// Ohne Anmeldung gibt es trotzdem Hilfe, nur ohne die Befehle des Servers.
			if (!(f instanceof Abbruch) || rest.length > 0) throw f;
		}
		if (rest.length === 0) return zeile(hilfe(befehle));
		const { befehl, gruppe } = befehl_finden(befehle, rest);
		return zeile(rest.length > 1 && befehl ? befehl_hilfe(befehl) : gruppe_hilfe(befehle, gruppe));
	}

	const { zugang, befehle, bereich } = await verzeichnis();
	const { optionen, worte } = optionen_trennen(argv);
	const { befehl, gruppe, uebrig, ausdruecklich } = befehl_finden(befehle, worte, bereich);
	if (optionen.hilfe || !befehl) {
		if (befehl && ausdruecklich) return zeile(befehl_hilfe(befehl));
		return zeile(gruppe_hilfe(befehle, gruppe));
	}
	const eingabe = await eingabe_lesen(befehl, uebrig);
	if (!(await bestaetigt(befehl, optionen))) throw new Abbruch('Abgebrochen.', 1);
	await empfaenger_klaeren(zugang, befehl, eingabe);
	const { ergebnis, anzeige } = await aufrufen(zugang, `/api/v1/befehle/${befehl.name}?anzeige=1`, eingabe);

	if (optionen.ausgabe !== undefined) {
		const bild = Object.values(ergebnis).find((w) => w && typeof w.base64 === 'string');
		if (!bild) throw new Abbruch('Dieser Befehl liefert kein Bild, --ausgabe passt hier nicht.', AUFRUF);
		const bytes = Buffer.from(bild.base64, 'base64');
		if (optionen.ausgabe === '-') return void process.stdout.write(bytes);
		writeFileSync(optionen.ausgabe, bytes);
		return melden(`${optionen.ausgabe} (${bild.typ}, ${bytes.length} Bytes)`);
	}
	zeile(optionen.json ? als_json(ergebnis) : anzeige_zeigen(anzeige, { ids: optionen.ids }) || 'Erledigt.');
}

// `styr … | head` schließt die Leitung früh; das ist kein Fehler.
process.stdout.on('error', (f) => process.exit(f.code === 'EPIPE' ? 0 : 1));

try {
	await hauptprogramm(process.argv.slice(2));
} catch (f) {
	const json = process.argv.includes('--json');
	if (!(f instanceof Abbruch)) {
		melden(`styr: ${f?.stack ?? f}`);
		process.exitCode = 5;
	} else {
		melden(json ? als_json({ ...f.daten, fehler: f.message }, 0) : `styr: ${f.message}`);
		process.exitCode = f.code;
	}
}
