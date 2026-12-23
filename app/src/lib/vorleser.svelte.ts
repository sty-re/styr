/**
 * Lässt für den Rezepteditor Fotos oder Text lesen (docs/ki.md) und setzt
 * das Ergebnis ein. Solange es läuft, kann man weiterschreiben: Eingesetzt
 * wird erst am Ende, in einem Zug, und ohne etwas Eigenes zu überschreiben
 * (`gelesenes_einsetzen()`). Ein Rückgängig nimmt alles wieder zurück.
 *
 * **Eins nach dem anderen.** Fotos, eingefügter Text und Diktate kommen in der
 * Reihenfolge ins Rezept, in der sie begonnen haben (`der_reihe_nach()`): Das
 * Nächste beginnt erst, wenn das Vorige eingesetzt oder abgebrochen ist.
 *
 * Text geht nie verloren: Kann ihn niemand lesen, oder bricht jemand ab,
 * teilt Styr ihn selbst auf (lib/text_lesen.ts).
 *
 * Ohne Runen, damit sich der Ablauf ohne Browser prüfen lässt.
 */
import { createSubscriber } from 'svelte/reactivity';
import { gelesenes_einsetzen, type Gelesen } from './gelesen';
import { stelle_von } from './rezept_bearbeiten';
import type { Rezeptdokument } from './rezept_dokument';
import type { RezeptEditor, Scheitern } from './rezept_editor.svelte';
import type { Editorleitung } from './rezept_leitung';
import { text_lesen } from './text_lesen';

/** Was nach dem Einsetzen dasteht. `unberuehrt`: Seit dem Beginn hat niemand etwas geändert. */
export type Eingesetzt = { erster: string | null; fraglich: number; unberuehrt: boolean };

export class Vorleser {
	#abonnieren: () => void;
	#melden: () => void = () => {};
	#laeuft: AbortController | null = null;
	#editor: Pick<RezeptEditor, 'dok' | 'aendern' | 'gruppe_beenden'>;
	#leitung: Pick<Editorleitung, 'vorlesen'>;
	#warum: (a: Scheitern) => string;
	#sagen: (text: string) => void;

	constructor(
		editor: Pick<RezeptEditor, 'dok' | 'aendern' | 'gruppe_beenden'>,
		leitung: Pick<Editorleitung, 'vorlesen'>,
		o: { warum: (a: Scheitern) => string; sagen: (text: string) => void }
	) {
		this.#editor = editor;
		this.#leitung = leitung;
		this.#warum = o.warum;
		this.#sagen = o.sagen;
		this.#abonnieren = createSubscriber((melden) => {
			this.#melden = melden;
			return () => (this.#melden = () => {});
		});
	}

	#kette: Promise<unknown> = Promise.resolve();
	/** Beginnt `tun`, wenn alles davor fertig oder abgebrochen ist. Darin nicht noch einmal aufrufen. */
	der_reihe_nach<T>(tun: () => Promise<T>): Promise<T> {
		const lauf = this.#kette.then(tun);
		this.#kette = lauf.catch(() => {});
		return lauf;
	}

	get laeuft(): boolean {
		this.#abonnieren();
		return this.#laeuft !== null;
	}
	abbrechen() {
		this.#laeuft?.abort();
	}

	/** null: abgebrochen, oder es ging nicht. Dann steht schon da, warum. `hinweis`: Erst muss die Person hören, wohin es geht. */
	async fotos(fotos: Blob[]): Promise<Eingesetzt | 'hinweis' | null> {
		const beginn = this.#editor.dok;
		const g = await this.#lassen({ fotos });
		if (g === 'hinweis') return g;
		if (g === null || 'art' in g) {
			if (g) this.#sagen(`${this.#warum(g)} Die Fotos sind noch da.`);
			return null;
		}
		return this.#einsetzen(g, undefined, beginn);
	}

	/** `hinter`: nach welchem Schritt es kommt, null ist ganz vorn. `selbst`: ohne Modell. `gesprochen`: vom Mikrofon. */
	async text(text: string, hinter: string | null, { selbst = false, gesprochen = false } = {}): Promise<Eingesetzt | 'hinweis'> {
		const beginn = this.#editor.dok;
		if (!selbst) {
			const g = await this.#lassen({ text, gesprochen });
			if (g === 'hinweis') return g;
			if (g && !('art' in g)) return this.#einsetzen(g, hinter, beginn);
			if (g) this.#sagen(`${this.#warum(g)} Styr hat den Text selbst aufgeteilt.`);
		}
		return this.#einsetzen(text_lesen(text), hinter, beginn);
	}

	async #lassen(was: { fotos: Blob[] } | { text: string; gesprochen: boolean }): Promise<Gelesen | Scheitern | 'hinweis' | null> {
		const weg = (this.#laeuft = new AbortController());
		this.#melden();
		try {
			const a = await this.#leitung.vorlesen(was, weg.signal);
			return weg.signal.aborted ? null : a.art === 'da' ? a.rezept : a.art === 'hinweis' ? a.art : a;
		} finally {
			if (this.#laeuft === weg) this.#laeuft = null;
			this.#melden();
		}
	}

	#einsetzen(g: Gelesen, hinter: string | null | undefined, beginn: Rezeptdokument): Eingesetzt {
		const unberuehrt = this.#editor.dok === beginn;
		this.#editor.gruppe_beenden();
		this.#editor.aendern((d) => {
			// Gibt es den Schritt nicht mehr, kommt es ans Ende.
			const davor = hinter ? stelle_von(d, hinter) : -1;
			return gelesenes_einsetzen(d, g, { stelle: hinter === null ? 0 : davor < 0 ? undefined : davor + 1, beginn });
		});
		this.#editor.gruppe_beenden();
		return { erster: g.schritte[0]?.id ?? null, fraglich: g.fraglich.length, unberuehrt };
	}
}
