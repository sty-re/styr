/**
 * Fachliche Fehler: Die Person kann etwas daran ändern (falsche Eingabe,
 * gibt es nicht mehr, geht gerade nicht). Module in `lib/server` werfen
 * sie, die Aufrufer übersetzen: Formularaktionen mit `als_fail()`,
 * `/api/v1/` mit `als_antwort()`, die Befehle in befehle/index.ts.
 */
import { fail, json } from '@sveltejs/kit';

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

/** Für Formularaktionen: Fachfehler wird `fail()`, alles andere fliegt weiter. */
export function als_fail(f: unknown) {
	if (f instanceof Fachfehler) return fail(f.status, { fehler: f.message });
	throw f;
}

/** Für `/api/v1/`: Fachfehler wird JSON mit `fehler`, alles andere fliegt weiter. */
export function als_antwort(f: unknown): Response {
	if (f instanceof Fachfehler) return json({ ...f.daten, fehler: f.message }, { status: f.status });
	throw f;
}
