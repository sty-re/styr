/**
 * Was ein Befehl ist. Jeder Bereich (Liste, Vorrat …) hat eine Datei in
 * diesem Ordner, index.ts sammelt sie ein. Ein neuer Befehl braucht nur
 * einen Eintrag in seiner Datei: HTTP, MCP und CLI kennen ihn dann.
 */
import type { ApiBereich } from '../api_schluessel';
import type { Benutzer } from '../db/schema';
import { Fachfehler } from '../fehler';
import type { Freigabe, Vorgang } from '../ki_freigabe';
import type { Anzeige } from './anzeige';
import { objekt, type Eingabe, type Felder, type JsonSchema } from './felder';

/** Wer den Befehl gibt und über welche Adresse. */
export type Zugriff = {
	/** `null` nur bei Systemschlüsseln, die nie an Befehle mit Bereich `alles` kommen. */
	benutzer: Benutzer | null;
	/** `kassenbon`: Kvit kommt mit einem Schlüssel, der nur die Befehle für Kassenbons öffnet (lib/server/kvit.ts). */
	bereich: ApiBereich | 'kassenbon';
	schluesselId: string;
	url: URL;
	ingressPfad: string;
	/** Bricht ab, wenn der Aufrufer geht. Alles, was hinausgeht, bekommt es mit. */
	signal?: AbortSignal;
	/** Bei Befehlen mit `hinaus`: Jemand hat die Empfänger gesehen. Fehlt nur, wenn dafür nichts eingerichtet ist. */
	freigabe?: Freigabe;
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
	/**
	 * Schickt etwas an den Anbieter für diesen Vorgang (docs/ki.md). Der Befehl
	 * bekommt damit von selbst das Pflichtfeld `empfaenger`, und `tun` die
	 * `freigabe`, ohne die nichts hinausgeht.
	 */
	hinaus?: Vorgang;
	/** Hängt an einem freiwilligen Dienst: ausgeschaltet fehlt der Befehl im Verzeichnis. */
	an: () => boolean;
	/** Braucht eine Person hinter dem Schlüssel: Systemschlüssel bekommen ihn nicht angeboten. */
	nur_person: boolean;
	/**
	 * Fassung für Schlüssel mit Bereich `liste`, wenn sie weniger dürfen als
	 * die mit `haushalt`: weniger Felder, weniger in der Antwort.
	 */
	schmal?: Pick<Befehl, 'beschreibung' | 'eingabe' | 'anzeige' | 'tun'>;
	eingabe: JsonSchema;
	/** Was die CLI Menschen zeigt: ein Satz oder eine Tabelle, ohne Ids und Feldnamen (anzeige.ts). */
	anzeige: (ergebnis: Ergebnis, eingabe: Record<string, unknown>) => Anzeige;
	/**
	 * Formularaktionen (`/liste?/hinzufuegen`) und schreibende Endpunkte
	 * (`POST /api/v1/liste`), die dieser Befehl abdeckt. Ein Test prüft
	 * damit, dass Befehle alles können, was die Oberfläche kann.
	 */
	deckt: string[];
	tun: (eingabe: Record<string, unknown>, z: Zugriff) => Promise<Ergebnis>;
};

/** Nur Einkaufsliste: höchstens, was `/api/liste` schon konnte. */
export const schmale_fassung = <F extends Felder, R extends object>(b: {
	beschreibung: string;
	felder: F;
	tun: (e: Eingabe<F>, z: Zugriff) => Promise<R>;
	anzeige: (r: NoInfer<R>, e: Eingabe<F>) => Anzeige;
}): Befehl['schmal'] => ({
	beschreibung: b.beschreibung,
	eingabe: objekt(b.felder),
	anzeige: b.anzeige as unknown as Befehl['anzeige'],
	tun: b.tun as unknown as Befehl['tun']
});

export function befehl<F extends Felder, R extends object>(b: {
	name: string;
	beschreibung: string;
	/** Ohne Angabe `alles`. */
	geltungsbereich?: ApiBereich;
	art: Befehl['art'];
	idempotent?: boolean;
	aussenwelt?: boolean;
	hinaus?: Vorgang;
	/** Ohne Angabe immer. */
	an?: () => boolean;
	/** Ohne Angabe bei allen mit Bereich `alles`. */
	nur_person?: boolean;
	schmal?: Befehl['schmal'];
	felder: F;
	deckt?: string[];
	tun: (e: Eingabe<F>, z: Zugriff) => Promise<R>;
	/** Steht nach `tun`, damit TypeScript das Ergebnis kennt. */
	anzeige: (r: NoInfer<R>, e: Eingabe<F>) => Anzeige;
}): Befehl {
	const { felder, ...rest } = b;
	return {
		geltungsbereich: 'alles',
		aussenwelt: b.hinaus !== undefined,
		an: () => true,
		deckt: [],
		nur_person: (b.geltungsbereich ?? 'alles') === 'alles',
		...rest,
		idempotent: b.idempotent ?? b.art === 'lesend',
		eingabe: objekt(felder),
		tun: b.tun as unknown as Befehl['tun'],
		anzeige: b.anzeige as unknown as Befehl['anzeige']
	};
}

/** Die Person hinter dem Schlüssel. */
export function person(z: Zugriff): Benutzer {
	if (!z.benutzer) throw new Fachfehler('Dieser Schlüssel gehört keiner Person.', 403);
	return z.benutzer;
}
