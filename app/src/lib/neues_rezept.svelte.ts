/**
 * „+“ für ein neues Rezept (2026-12-06).
 *
 * Vorher stand rechts über der Übersicht ein Eingabefeld „Name oder
 * Link zum Rezept“ – es sah aus wie eine zweite Suche. Jetzt legt ein
 * „+“ in der Akzentfarbe an, wie in Notizen und Erinnerungen: am Mac
 * und iPad quer im Kopf der Rezeptspalte, am iPhone oben neben dem
 * Avatar. Beide öffnen denselben kleinen Dialog (Eingabedialog.svelte),
 * der an rezepte/+layout.svelte hängt.
 *
 * Abgeschickt wird an die Aktion `anlegen` von /rezepte – auch von der
 * Seite eines Rezepts aus. Die leitet zum neuen Rezept weiter; ein Link
 * statt eines Namens holt das Rezept von der Webseite
 * (lib/server/rezept_import.ts), das dauert ein, zwei Sekunden.
 */
import { deserialize } from '$app/forms';
import { goto } from '$app/navigation';
import { am_netz, neu_laden, offline } from './netz';
import { pfad } from './pfad';

export const neues_rezept = $state({
	offen: false,
	/** Während des Imports: von welcher Seite geholt wird. */
	holt: null as string | null,
	beschaeftigt: false,
	fehler: null as string | null
});

const ist_link = (t: string) => /^(https?:\/\/|[\w-]+(\.[\w-]+)+\/)\S*$/i.test(t.trim());
const host = (t: string) => {
	try {
		return new URL(/^https?:/i.test(t) ? t : `https://${t}`).hostname.replace(/^www\./, '');
	} catch {
		return 'der Seite';
	}
};

export function neues_rezept_oeffnen() {
	neues_rezept.fehler = null;
	neues_rezept.offen = true;
}

export function neues_rezept_schliessen() {
	neues_rezept.offen = false;
	neues_rezept.fehler = null;
}

export async function neues_rezept_anlegen(eingabe: string) {
	const roh = eingabe.trim();
	if (!roh || neues_rezept.beschaeftigt) return;
	if (offline()) {
		neues_rezept.fehler = 'Keine Verbindung – später noch einmal versuchen.';
		return;
	}
	neues_rezept.fehler = null;
	neues_rezept.beschaeftigt = true;
	neues_rezept.holt = ist_link(roh) ? host(roh) : null;
	const daten = new FormData();
	daten.set('titel', roh);
	try {
		const antwort = await fetch(pfad('/rezepte?/anlegen'), {
			method: 'POST',
			body: daten,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const ergebnis = deserialize(await antwort.text());
		if (ergebnis.type === 'redirect') {
			// Wer während des Imports abgebrochen hat, bleibt, wo er ist –
			// das Rezept steht trotzdem in der Liste.
			const noch_offen = neues_rezept.offen;
			neues_rezept_schliessen();
			if (noch_offen) await goto(pfad(ergebnis.location), { invalidateAll: true });
			else await neu_laden();
			return;
		}
		neues_rezept.fehler =
			ergebnis.type === 'failure' && typeof ergebnis.data?.fehler === 'string'
				? ergebnis.data.fehler
				: 'Das hat nicht geklappt.';
	} catch (f) {
		neues_rezept.fehler = am_netz(f)
			? 'Keine Verbindung – später noch einmal versuchen.'
			: 'Das hat nicht geklappt.';
	} finally {
		neues_rezept.beschaeftigt = false;
		neues_rezept.holt = null;
	}
}
