/**
 * Dieselbe Anfrage noch einmal? Ging nur die Antwort verloren, schickt das
 * Gerät seinen Haken ein zweites Mal (lib/warteschlange.svelte.ts). Hat ihn
 * inzwischen jemand zurückgenommen, soll er dabei nicht wiederkommen.
 *
 * Nur im Speicher: Nach einem Neustart setzt ein Haken höchstens noch einmal,
 * was er schon gesetzt hat.
 */
import { createHash } from 'node:crypto';

const MERKEN_MS = 86_400_000;
const HOECHSTENS = 5000;
const erledigt = new Map<string, number>();

export function schon_da(schluessel: string | null): boolean {
	const um = schluessel ? erledigt.get(schluessel) : undefined;
	return um !== undefined && Date.now() - um < MERKEN_MS;
}

/**
 * Neues trägt einen Schlüssel vom Gerät: Kommt es ein zweites Mal, weil nur
 * die Antwort verloren ging, steht es trotzdem einmal da. Hat jemand die Zeile
 * inzwischen weggeräumt, ist es noch einmal gemeint und bekommt diesen hier.
 * Er ergibt sich aus dem ersten, damit auch der dritte Versuch sie findet.
 */
export function naechster_schluessel(schluessel: string): string {
	const h = createHash('sha256').update(schluessel).digest('hex');
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
/** So oft räumt niemand dieselbe Sache zwischen zwei Versuchen weg. */
export const VERSUCHE = 5;

/** Erst, wenn es wirklich geschehen ist. */
export function erledigt_merken(schluessel: string | null): void {
	if (!schluessel) return;
	erledigt.set(schluessel, Date.now());
	if (erledigt.size > HOECHSTENS) erledigt.delete(erledigt.keys().next().value!);
}
