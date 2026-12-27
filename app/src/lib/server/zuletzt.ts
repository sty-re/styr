/**
 * Was die Geräte zuletzt bekommen haben, je Endpunkt das Neueste zuerst.
 * Die Seite fragt danach, wenn iOS einen Tipp verschluckt hat
 * (lib/angetippt.ts). Nur im Speicher: Nach einem Neustart fehlt höchstens
 * ein Angebot, und in der Datenbank stünde es für nichts.
 */
import { randomUUID } from 'node:crypto';
import type { Gemeldet } from '#lib/angetippt';

const zuletzt = new Map<string, (Gemeldet & { um: number })[]>();
const HOECHSTENS = 10;
const HOECHSTENS_MS = 12 * 3600_000;

/** Eine Mitteilung mit Nummer, fertig zum Verschicken. An der Nummer erkennt die Seite sie in der Mitteilungszentrale wieder. */
export type Fertig = Gemeldet & { inhalt: string };
export function fertig(m: { titel: string; pfad?: string; marke?: string }): Fertig {
	const nr = randomUUID();
	return { nr, pfad: m.pfad ?? '/heute', titel: m.titel, marke: m.marke, inhalt: JSON.stringify({ ...m, nr }) };
}

/** Der Push-Dienst hat sie angenommen. Was sie auf dem Gerät ersetzt, fehlt dort nicht, weil jemand getippt hat. */
export function gemeldet(endpunkt: string, { nr, pfad, titel, marke }: Fertig): void {
	const vorige = (zuletzt.get(endpunkt) ?? []).filter((x) => x.marke !== marke);
	zuletzt.set(endpunkt, [{ nr, pfad, titel, marke, um: Date.now() }, ...vorige].slice(0, HOECHSTENS));
}

/** Was in den letzten `seit_ms` an dieses Gerät ging, höchstens zwölf Stunden zurück. */
export function zuletzt_gemeldet(endpunkt: string, seit_ms: number): Gemeldet[] {
	const ab = Date.now() - Math.min(seit_ms, HOECHSTENS_MS);
	return (zuletzt.get(endpunkt) ?? []).filter((x) => x.um >= ab).map(({ nr, pfad, titel, marke }) => ({ nr, pfad, titel, marke }));
}

/** Die Anmeldung ist tot. */
export const geraet_weg = (endpunkt: string) => void zuletzt.delete(endpunkt);
