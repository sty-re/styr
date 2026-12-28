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
import { empfaenger, freigeben, kennung } from '../ki_freigabe';
import { fuers_log } from '../log';
import { bloecke, type Block } from './anzeige';
import type { Befehl, Ergebnis, Zugriff } from './befehl';
import { pruefen, type JsonSchema } from './felder';
import { befehle as aufnahme } from './aufnahme';
import { befehle as codes } from './codes';
import { befehle as einstellungen } from './einstellungen';
import { befehle as essensplan } from './essensplan';
import { befehle as heute } from './heute';
import { befehle as kassenbon } from './kassenbon';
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
	...kassenbon,
	...waage,
	...einstellungen
];
const nach_name = new Map(BEFEHLE.map((b) => [b.name, b]));

/** `liste` in `liste.eintragen`: danach lässt sich das Verzeichnis eingrenzen. */
export const gruppe_von = (b: Befehl) => b.name.slice(0, b.name.indexOf('.'));
export const GRUPPEN = [...new Set(BEFEHLE.map(gruppe_von))];

/** Schickt dieser Befehl in diesem Styr etwas an einen Anbieter? */
const geht_hinaus = (b: Befehl) => b.hinaus !== undefined && kennung(b.hinaus) !== null;
const mit_empfaenger = (b: Befehl, description: string): JsonSchema => ({
	...b.eingabe,
	properties: { ...b.eingabe.properties, empfaenger: { type: 'string', description, maxLength: 64 } },
	required: [...new Set([...(b.eingabe.required ?? []), 'empfaenger'])]
});

/** Der Befehl, wie dieser Bereich ihn bekommt. */
function fassung(b: Befehl, bereich: Zugriff['bereich']): Befehl {
	if (geht_hinaus(b)) b = { ...b, eingabe: mit_empfaenger(b, 'Kennung der Empfänger, die jemand gesehen hat') };
	return bereich === 'liste' && b.schmal ? { ...b, ...b.schmal } : b;
}

/** Der, den Kvit beim Anklopfen bekommt (lib/server/kvit.ts), öffnet nur die Befehle für Kassenbons. */
const darf = (bereich: Zugriff['bereich'], b: Befehl) => (bereich === 'kassenbon' ? gruppe_von(b) === 'kassenbon' : bereich_reicht(bereich, b.geltungsbereich));

/** Was dieser Schlüssel darf, in fester Reihenfolge und in seiner Fassung. */
export const befehle_fuer = (z: Pick<Zugriff, 'bereich' | 'benutzer'>): Befehl[] =>
	BEFEHLE.filter((b) => b.an() && darf(z.bereich, b) && (z.benutzer || !b.nur_person)).map((b) =>
		fassung(b, z.bereich)
	);

/** Dasselbe zum Zeigen: Wer etwas hinausschickt, nennt die heutigen Empfänger und ihre Kennung. */
export const verzeichnis = (z: Pick<Zugriff, 'bereich' | 'benutzer'>): Promise<(Befehl & { empfaenger?: { kennung: string; an: string[]; satz: string } })[]> =>
	Promise.all(
		befehle_fuer(z).map(async (b) => {
			const e = b.hinaus && (await empfaenger(b.hinaus));
			if (!e) return b;
			const { merkmal: _, ...zeigen } = e;
			return { ...b, beschreibung: `${b.beschreibung} ${e.satz}`, eingabe: mit_empfaenger(b, `Kennung der heutigen Empfänger: ${e.kennung}. ${e.satz} Nur angeben, wenn das für die Person in Ordnung ist.`), empfaenger: zeigen };
		})
	);

/** Ein Befehl, wie ihn `GET /api/v1/befehle` beschreibt. */
export const befehl_zeigen = (b: Awaited<ReturnType<typeof verzeichnis>>[number]) => ({
	name: b.name,
	gruppe: gruppe_von(b),
	beschreibung: b.beschreibung,
	geltungsbereich: b.geltungsbereich,
	lesend: b.art === 'lesend',
	zerstoerend: b.art === 'zerstoerend',
	idempotent: b.idempotent,
	eingabe: b.eingabe,
	...(b.empfaenger ? { empfaenger: b.empfaenger } : {})
});

/** Wer die Anfrage schickt. Nur mit Schlüssel: Eine Sitzung im Browser gibt keine Befehle. */
export function zugriff_lesen(locals: App.Locals, url: URL, signal?: AbortSignal): Zugriff {
	if (!locals.apiSchluessel || !locals.apiBereich || locals.apiBereich === 'klopfen') {
		throw new Fachfehler('Hier geht es nur mit einem Schlüssel (Authorization: Bearer styr_…).', 401);
	}
	return {
		benutzer: locals.benutzer ?? null,
		bereich: locals.apiBereich,
		schluesselId: locals.apiSchluessel.id,
		url,
		ingressPfad: locals.ingressPfad ?? '',
		signal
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
	if (!darf(z.bereich, b)) {
		throw new Fachfehler(`„${name}“ braucht einen Schlüssel mit Bereich „${b.geltungsbereich}“, dieser hat „${z.bereich}“.`, 403);
	}
	if (b.nur_person && !z.benutzer) throw new Fachfehler(`„${name}“ braucht einen Schlüssel, der einer Person gehört.`, 403);
	if (!bremse.erlaubt(z.schluesselId)) throw new Fachfehler('Zu viele Befehle auf einmal. Bitte eine Minute warten.', 429);
	// Zuerst, wohin es geht: Ohne passende Empfänger geschieht nichts.
	if (geht_hinaus(b)) z = { ...z, freigabe: await freigeben([b.hinaus!], (eingabe as Record<string, unknown> | null)?.empfaenger) };
	const mangel = pruefen(b.eingabe, eingabe);
	if (mangel) throw new Fachfehler(mangel);
	try {
		const ergebnis = await b.tun(eingabe as Record<string, unknown>, z);
		if (b.art !== 'lesend') console.log(`[befehl] ${name} von ${z.benutzer?.benutzername ?? 'System'}`);
		return ergebnis;
	} catch (f) {
		const fach = als_fachfehler(f);
		if (fach) throw fach;
		if (z.signal?.aborted) throw new Fachfehler('Abgebrochen.', 499);
		if (passt_nicht(f)) throw new Fachfehler('Diese Angaben passen nicht zusammen. Gibt es alle genannten IDs?');
		console.error(`[befehl] ${name}: ${fuers_log(f)}`);
		throw new Fachfehler('Das hat nicht geklappt. Näheres steht im Log von Styr.', 500);
	}
}
