/**
 * Das Verzeichnis aller Befehle und ihre Ausführung – die gemeinsame
 * Grundlage von `POST /api/v1/befehle/{name}`, MCP (../mcp.ts) und CLI
 * (cli/). Erklärt in docs/mcp-cli.md.
 *
 * Rechte: Ein Befehl läuft nur mit einem Schlüssel, dessen Bereich
 * reicht (`liste` ⊂ `haushalt` ⊂ `alles`). `alles` handelt als die Person,
 * der der Schlüssel gehört.
 */
import { bereich_reicht, type ApiBereich } from '../api_schluessel';
import { drossel } from '../drossel';
import { Fachfehler, als_fachfehler } from '../fehler';
import { fuers_log } from '../log';
import { bloecke, type Block } from './anzeige';
import type { Befehl, Ergebnis, Zugriff } from './befehl';
import { pruefen } from './felder';
import { befehle as aufnahme } from './aufnahme';
import { befehle as codes } from './codes';
import { befehle as einstellungen } from './einstellungen';
import { befehle as essensplan } from './essensplan';
import { befehle as heute } from './heute';
import { befehle as kochen } from './kochen';
import { befehle as lebensmittel } from './lebensmittel';
import { befehle as lesen } from './lesen';
import { befehle as liste } from './liste';
import { befehle as rezepte } from './rezepte';
import { befehle as scan } from './scan';
import { befehle as vorrat } from './vorrat';
import { befehle as waage } from './waage';

export type { Befehl, Ergebnis, Zugriff } from './befehl';

export const BEFEHLE: readonly Befehl[] = [
	...heute,
	...liste,
	...vorrat,
	...essensplan,
	...rezepte,
	...lesen,
	...kochen,
	...aufnahme,
	...lebensmittel,
	...scan,
	...codes,
	...waage,
	...einstellungen
];
const nach_name = new Map(BEFEHLE.map((b) => [b.name, b]));

/** `liste` in `liste.eintragen`: danach lässt sich das Verzeichnis eingrenzen. */
export const gruppe_von = (b: Befehl) => b.name.slice(0, b.name.indexOf('.'));
export const GRUPPEN = [...new Set(BEFEHLE.map(gruppe_von))];

/** Der Befehl, wie dieser Bereich ihn bekommt. */
const fassung = (b: Befehl, bereich: ApiBereich): Befehl => (bereich === 'liste' && b.schmal ? { ...b, ...b.schmal } : b);

/** Was dieser Schlüssel darf, in fester Reihenfolge und in seiner Fassung. */
export const befehle_fuer = (z: Pick<Zugriff, 'bereich' | 'benutzer'>): Befehl[] =>
	BEFEHLE.filter((b) => b.an() && bereich_reicht(z.bereich, b.geltungsbereich) && (z.benutzer || !b.nur_person)).map((b) =>
		fassung(b, z.bereich)
	);

/** Ein Befehl, wie ihn `GET /api/v1/befehle` beschreibt. */
export const befehl_zeigen = (b: Befehl) => ({
	name: b.name,
	gruppe: gruppe_von(b),
	beschreibung: b.beschreibung,
	geltungsbereich: b.geltungsbereich,
	lesend: b.art === 'lesend',
	zerstoerend: b.art === 'zerstoerend',
	idempotent: b.idempotent,
	eingabe: b.eingabe
});

/** Wer die Anfrage schickt. Nur mit Schlüssel: Eine Sitzung im Browser gibt keine Befehle. */
export function zugriff_lesen(locals: App.Locals, url: URL): Zugriff {
	if (!locals.apiSchluessel || !locals.apiBereich) {
		throw new Fachfehler('Hier geht es nur mit einem Schlüssel (Authorization: Bearer styr_…).', 401);
	}
	return {
		benutzer: locals.benutzer ?? null,
		bereich: locals.apiBereich,
		schluesselId: locals.apiSchluessel.id,
		url,
		ingressPfad: locals.ingressPfad ?? ''
	};
}

/** Reichlich für Mensch und Assistent, aber eine Endlosschleife fällt auf. */
const bremse = drossel(300, 60_000);
export const bremse_leeren = () => bremse.leeren();

/** SQLSTATE 22 und 23: Die Angaben passen nicht (etwa eine ID, die es nicht gibt). Alles andere ist ein Fehler von Styr. */
function passt_nicht(f: unknown): boolean {
	const code = (f as { code?: unknown })?.code ?? (f as { cause?: { code?: unknown } })?.cause?.code;
	return typeof code === 'string' && /^2[23]/.test(code);
}

/** Das Ergebnis eines eben ausgeführten Befehls für Menschen. */
export const anzeigen = (name: string, ergebnis: Ergebnis, eingabe: unknown, z: Zugriff): Block[] =>
	bloecke(fassung(nach_name.get(name)!, z.bereich).anzeige(ergebnis, eingabe as Record<string, unknown>));

/** Prüft Recht und Eingabe und führt aus. Wirft nur `Fachfehler`. */
export async function ausfuehren(name: string, eingabe: unknown, z: Zugriff): Promise<Ergebnis> {
	const voll = nach_name.get(name);
	const b = voll && fassung(voll, z.bereich);
	if (!b) throw new Fachfehler(`Den Befehl „${name}“ gibt es nicht.`, 404);
	if (!b.an()) throw new Fachfehler(`„${name}“ ist in diesem Styr ausgeschaltet.`, 404);
	if (!bereich_reicht(z.bereich, b.geltungsbereich)) {
		throw new Fachfehler(`„${name}“ braucht einen Schlüssel mit Bereich „${b.geltungsbereich}“, dieser hat „${z.bereich}“.`, 403);
	}
	if (b.nur_person && !z.benutzer) throw new Fachfehler(`„${name}“ braucht einen Schlüssel, der einer Person gehört.`, 403);
	if (!bremse.erlaubt(z.schluesselId)) throw new Fachfehler('Zu viele Befehle auf einmal. Bitte eine Minute warten.', 429);
	const mangel = pruefen(b.eingabe, eingabe);
	if (mangel) throw new Fachfehler(mangel);
	try {
		const ergebnis = await b.tun(eingabe as Record<string, unknown>, z);
		if (b.art !== 'lesend') console.log(`[befehl] ${name} von ${z.benutzer?.benutzername ?? 'System'}`);
		return ergebnis;
	} catch (f) {
		const fach = als_fachfehler(f);
		if (fach) throw fach;
		if (passt_nicht(f)) throw new Fachfehler('Diese Angaben passen nicht zusammen. Gibt es alle genannten IDs?');
		console.error(`[befehl] ${name}: ${fuers_log(f)}`);
		throw new Fachfehler('Das hat nicht geklappt. Näheres steht im Log von Styr.', 500);
	}
}
