/**
 * Stoesst die Spiegelung der Einkaufsliste nach Home Assistant an.
 *
 * Fehlt `HA_TOKEN` oder `HA_BASIS`, passiert nichts – Styr laeuft dann
 * wie bisher. Ein Fehler in HA darf nie die Einkaufsliste in Styr
 * kaputtmachen, deshalb wird nicht gewartet und nur ins Protokoll
 * geschrieben. Die Laeufe werden hintereinandergereiht: Zwei
 * gleichzeitige Abgleiche wuerden beide "fehlt noch" sehen und
 * doppelt eintragen.
 */
import { HA_BASIS, HA_LISTE, HA_TOKEN } from '$app/env/private';
import { spiegeln } from './ha-sync';
import { fuers_log } from './log';

let kette: Promise<unknown> = Promise.resolve();

export function liste_spiegeln(): void {
	if (!HA_BASIS || !HA_TOKEN) return;
	kette = kette
		.then(() => spiegeln({ basis: HA_BASIS!, token: HA_TOKEN!, liste: HA_LISTE }))
		.catch((fehler) => console.error('Spiegelung nach Home Assistant fehlgeschlagen:', fuers_log(fehler)));
}
