/**
 * Fachliche Fehler: Die Person kann etwas daran ändern (falsche Eingabe,
 * gibt es nicht mehr, geht gerade nicht). Module in `lib/server` werfen
 * sie, die Aufrufer übersetzen: Formularaktionen mit `als_fail()`,
 * `/api/v1/` mit `als_antwort()`, die Befehle in befehle/index.ts.
 */
import { fail, json } from '@sveltejs/kit';
import { DokumentFehler } from '#lib/rezept_dokument';

export class Fachfehler extends Error {
	constructor(
		message: string,
		readonly status: number = 400,
		/** Zusätzliche Felder neben `fehler` in der Antwort. */
		readonly daten: Record<string, unknown> = {}
	) {
		super(message);
		this.name = new.target.name;
	}
}

/** Ein Rezept, das `dokument_pruefen()` ablehnt, ist auch eine falsche Eingabe. `null` bei allem, woran niemand etwas ändern kann. */
export const als_fachfehler = (f: unknown): Fachfehler | null =>
	f instanceof Fachfehler ? f : f instanceof DokumentFehler ? new Fachfehler(f.message) : null;

/** Für Formularaktionen: Fachfehler wird `fail()`, alles andere fliegt weiter. */
export function als_fail(f: unknown) {
	const fach = als_fachfehler(f);
	if (fach) return fail(fach.status, { ...fach.daten, fehler: fach.message });
	throw f;
}

/** Für `/api/v1/`: Fachfehler wird JSON mit `fehler`, alles andere fliegt weiter. */
export function als_antwort(f: unknown): Response {
	const fach = als_fachfehler(f);
	if (fach) return json({ ...fach.daten, fehler: fach.message }, { status: fach.status });
	throw f;
}
