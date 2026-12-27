/**
 * Die Küchenwaage am Telefon (2026-12-18, docs/waage.md): Gewicht,
 * Auftrag und Angebot aus `GET /waage`. Geholt wird nach dem Signal
 * `waage` auf `/live` (lib/live.ts), nie im Takt.
 */
import { hoeren } from './live';
import { pfad } from './pfad';
import type { WaageSicht } from './server/waage';

export type { WaageSicht };

export class Waagenblick {
	sicht = $state<WaageSicht | null>(null);
	#laeuft = false;
	#nochmal = false;

	/** Holt den Stand; kommt ein Signal, während geholt wird, wird danach noch einmal geholt. */
	async holen(): Promise<void> {
		if (this.#laeuft) {
			this.#nochmal = true;
			return;
		}
		this.#laeuft = true;
		try {
			// Ohne Frist hielte ein Abruf, der in einer toten Leitung hängt, jeden weiteren auf, und das Gewicht bliebe stehen.
			const a = await fetch(pfad('/waage'), { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
			if (a.ok) this.sicht = (await a.json()) as WaageSicht;
		} catch {
			// Ohne Netz bleibt das letzte Gewicht stehen; der Kanal holt nach.
		} finally {
			this.#laeuft = false;
			if (this.#nochmal) {
				this.#nochmal = false;
				void this.holen();
			}
		}
	}
}

/** Holt den Stand jetzt und nach jedem neuen Gewicht. Gibt das Ende zurück, für `$effect`. */
export function waage_hoeren(blick: Waagenblick): () => void {
	const holen = () => void blick.holen();
	holen();
	return hoeren({ bereiche: { waage: holen }, verbunden: holen });
}

/** 412 → „412 g“, 1250 → „1.250 g“. */
export const gramm_zeigen = (g: number) => `${Math.round(g).toLocaleString('de-DE')} g`;
