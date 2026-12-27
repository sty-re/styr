/**
 * Abhaken wie in Erinnerungen (2026-12-05).
 *
 * 1. **Sofort.** Der Haken erscheint im selben Augenblick, nicht erst,
 *    wenn der Server geantwortet hat (feedback.md: sofort zurückmelden). Gesendet wird im Hintergrund.
 * 2. **Die Zeile wartet.** Sie bleibt abgehakt an ihrer Stelle, sonst
 *    springt die Liste unter dem Finger weg, und der nächste Tipp trifft
 *    die Zeile darunter. Ein zweiter Tipp binnen `HALTEN_MS` nimmt es
 *    zurück, ohne dass überhaupt etwas gesendet wird. Weg gleiten alle
 *    gemeinsam, sobald `RUHE_MS` lang niemand mehr getippt hat (2026-12-27):
 *    Jede für sich ging sonst genau dann, wenn jemand die nächste antippte.
 * 3. **Ehrlich bei Fehlern.** Scheitert das Senden, springt der Haken
 *    zurück, und `absenden()` sagt unten, was unverändert blieb.
 *
 * Gesendet wird der gewünschte Zustand (`ziel`), nicht „umschalten“:
 * Hat jemand anders dieselbe Sache inzwischen abgehakt, schaltet ein zweites
 * Abhaken sie nicht wieder zurück.
 *
 * Seit 2026-12-06 (styr-intern #8) wartet ein Haken auf den vorigen derselben
 * Zeile, solange der noch unterwegs ist, und vergleicht mit dem, was
 * gesendet wurde – nicht mit dem Stand des Servers, der da noch nicht
 * neu geladen ist. Vorher galt ein schnelles Zurücknehmen als „nichts zu
 * senden“, und der erste Haken gewann.
 */
import { SvelteMap } from 'svelte/reactivity';
import { tick } from './haptik';

export const HALTEN_MS = 1400;
export const RUHE_MS = 2500;
/** So lange rücken die übrigen auf. Wer jetzt tippt, zielte noch auf die alte Stelle. */
const GLEITEN_MS = 350;

type Senden = (id: string, ziel: boolean) => Promise<boolean>;

export class Abhaken {
	/** Was die Seite zeigt, solange der Server es noch nicht weiß. */
	#zustand = new SvelteMap<string, boolean>();
	/** Zeilen, die gerade an ihrer alten Stelle warten, und ob das im Wagen ist. */
	#halten = new SvelteMap<string, boolean>();
	#ruhe: ReturnType<typeof setTimeout> | undefined;
	#gleitet = $state(false);
	#uhren = new Map<string, ReturnType<typeof setTimeout>>();
	#fassung = new Map<string, number>();
	/** Der letzte Haken je Zeile, der noch unterwegs ist. */
	#unterwegs = new Map<string, Promise<void>>();
	/** Was zuletzt erfolgreich gesendet wurde, bis der Server es zeigt. */
	#gesendet = new Map<string, boolean>();
	#senden: Senden;

	constructor(senden: Senden) {
		this.#senden = senden;
	}

	/** Angezeigter Zustand: der eigene, solange er unterwegs ist. */
	ist(id: string, vom_server: boolean): boolean {
		return this.#zustand.get(id) ?? vom_server;
	}

	/** Steht die Zeile noch an ihrer alten Stelle? */
	wartet(id: string): boolean {
		return this.#halten.has(id);
	}

	/** Wartet noch irgendeine? */
	get haelt(): boolean {
		return this.#halten.size > 0;
	}

	/** Steht sie im Wagen? Während sie wartet: dort, wo sie war. */
	platz(id: string, vom_server: boolean): boolean {
		return this.#halten.get(id) ?? this.ist(id, vom_server);
	}

	/** Rücken die Zeilen gerade auf? */
	get gleitet(): boolean {
		return this.#gleitet;
	}

	#ordnen() {
		// Rücken sie gerade schon auf, läuft die Uhr dafür weiter: Sonst ließe sich danach nichts mehr antippen.
		if (this.#halten.size === 0) return;
		clearTimeout(this.#ruhe);
		this.#halten.clear();
		this.#gleitet = true;
		this.#ruhe = setTimeout(() => (this.#gleitet = false), GLEITEN_MS);
	}

	tippen(id: string, vom_server: boolean) {
		const jetzt = this.ist(id, vom_server);
		if (!this.#halten.has(id)) this.#halten.set(id, jetzt);
		clearTimeout(this.#ruhe);
		this.#gleitet = false;
		this.#ruhe = setTimeout(() => this.#ordnen(), RUHE_MS);
		this.#zustand.set(id, !jetzt);
		this.#fassung.set(id, (this.#fassung.get(id) ?? 0) + 1);
		tick();
		clearTimeout(this.#uhren.get(id));
		this.#uhren.set(
			id,
			setTimeout(() => void this.#abschicken(id, vom_server), HALTEN_MS)
		);
	}

	async #abschicken(id: string, vom_server: boolean) {
		this.#uhren.delete(id);
		const fassung = this.#fassung.get(id);
		const vorher = this.#unterwegs.get(id);
		const lauf = (async () => {
			if (vorher) await vorher;
			// Seither erneut getippt: Dessen Uhr schickt den neuesten Wunsch.
			if (this.#fassung.get(id) !== fassung) return;
			const ziel = this.#zustand.get(id);
			if (ziel === undefined) return;
			const basis = this.#gesendet.get(id) ?? vom_server;
			// Zweimal getippt: alles wie zuletzt gesendet, nichts zu senden.
			if (ziel !== basis) {
				const ok = await this.#senden(id, ziel);
				if (ok) this.#gesendet.set(id, ziel);
			}
			// Nur aufräumen, wenn seither niemand mehr getippt hat. Bei
			// Erfolg hat absenden() schon neu geladen, bei einem Fehler zeigt
			// die Zeile damit wieder den Stand des Servers.
			if (this.#fassung.get(id) === fassung) {
				this.#zustand.delete(id);
				this.#gesendet.delete(id);
			}
		})();
		this.#unterwegs.set(id, lauf);
		await lauf;
		if (this.#unterwegs.get(id) === lauf) this.#unterwegs.delete(id);
	}

	/** Alles Wartende sofort senden (App geht in den Hintergrund, Seite wird verlassen). */
	alles_senden(vom_server: (id: string) => boolean) {
		this.#ordnen();
		for (const id of [...this.#uhren.keys()]) {
			clearTimeout(this.#uhren.get(id));
			void this.#abschicken(id, vom_server(id));
		}
	}

	/**
	 * Einen wartenden Haken verwerfen, etwa weil die Zeile gleich
	 * gelöscht wird (styr-intern #9): Sonst ginge er 1,4 s später noch an eine
	 * Zeile, die es nicht mehr gibt, und sein „Das hat nicht geklappt.“
	 * verdrängte den Hinweis mit „Rückgängig“.
	 */
	vergessen(id: string) {
		clearTimeout(this.#uhren.get(id));
		this.#uhren.delete(id);
		this.#halten.delete(id);
		this.#zustand.delete(id);
		this.#fassung.set(id, (this.#fassung.get(id) ?? 0) + 1);
	}
}
