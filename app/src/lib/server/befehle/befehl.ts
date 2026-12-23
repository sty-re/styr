/**
 * Was ein Befehl ist. Jeder Bereich (Liste, Vorrat …) hat eine Datei in
 * diesem Ordner, index.ts sammelt sie ein. Ein neuer Befehl braucht nur
 * einen Eintrag in seiner Datei: HTTP, MCP und CLI kennen ihn dann.
 */
import type { ApiBereich } from '../api_schluessel';
import type { Benutzer } from '../db/schema';
import { Fachfehler } from '../fehler';
import { objekt, type Eingabe, type Felder, type JsonSchema } from './felder';

/** Wer den Befehl gibt und über welche Adresse. */
export type Zugriff = {
	/** `null` nur bei Systemschlüsseln, die nie an Befehle mit Bereich `alles` kommen. */
	benutzer: Benutzer | null;
	bereich: ApiBereich;
	schluesselId: string;
	url: URL;
	ingressPfad: string;
};

/** Ein Bild in der Antwort: über HTTP als base64, über MCP als Bildinhalt. */
export class Bild {
	constructor(
		readonly typ: string,
		readonly daten: Uint8Array
	) {}
	toJSON() {
		return { typ: this.typ, groesse: this.daten.byteLength, base64: Buffer.from(this.daten).toString('base64') };
	}
}

export type Ergebnis = Record<string, unknown>;

export type Befehl = {
	/** `bereich.taetigkeit`, etwa `liste.eintragen`. */
	name: string;
	beschreibung: string;
	/** Welchen Geltungsbereich ein Schlüssel mindestens braucht. */
	geltungsbereich: ApiBereich;
	/** `zerstoerend`: löscht oder überschreibt, was sich nicht von selbst wiederherstellt. */
	art: 'lesend' | 'schreibend' | 'zerstoerend';
	/** Zweimal dasselbe hat keine weitere Wirkung. */
	idempotent: boolean;
	/** Fragt etwas außerhalb von Styr (Webseite, Open Food Facts). */
	aussenwelt: boolean;
	/** Hängt an einem freiwilligen Dienst: ausgeschaltet fehlt der Befehl im Verzeichnis. */
	an: () => boolean;
	eingabe: JsonSchema;
	/** Spalten, die die CLI bei Listen zeigt; ohne Angabe wählt sie selbst. */
	spalten?: string[];
	/**
	 * Formularaktionen (`/liste?/hinzufuegen`) und schreibende Endpunkte
	 * (`POST /api/v1/liste`), die dieser Befehl abdeckt. Ein Test prüft
	 * damit, dass Befehle alles können, was die Oberfläche kann.
	 */
	deckt: string[];
	tun: (eingabe: Record<string, unknown>, z: Zugriff) => Promise<Ergebnis>;
};

export function befehl<F extends Felder>(b: {
	name: string;
	beschreibung: string;
	/** Ohne Angabe `alles`. */
	geltungsbereich?: ApiBereich;
	art: Befehl['art'];
	idempotent?: boolean;
	aussenwelt?: boolean;
	/** Ohne Angabe immer. */
	an?: () => boolean;
	felder: F;
	spalten?: string[];
	deckt?: string[];
	tun: (e: Eingabe<F>, z: Zugriff) => Promise<Ergebnis>;
}): Befehl {
	const { felder, ...rest } = b;
	return {
		geltungsbereich: 'alles',
		aussenwelt: false,
		an: () => true,
		deckt: [],
		...rest,
		idempotent: b.idempotent ?? b.art === 'lesend',
		eingabe: objekt(felder),
		tun: b.tun as unknown as Befehl['tun']
	};
}

/** Die Person hinter dem Schlüssel. */
export function person(z: Zugriff): Benutzer {
	if (!z.benutzer) throw new Fachfehler('Dieser Schlüssel gehört keiner Person.', 403);
	return z.benutzer;
}
