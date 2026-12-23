/**
 * Die Einstellungen als Blatt vom Avatar aus (2026-12-04).
 *
 * Das Blatt ist „flaches Routing“ von SvelteKit: `pushState` legt einen
 * Eintrag im Verlauf an, ohne die Seite zu wechseln. Dadurch schließt die
 * Zurück-Geste das Blatt bzw. führt aus einem Untermenü eine Ebene
 * zurück. Die Adressen /einstellungen/… bleiben als eigene Seiten
 * bestehen (Lesezeichen, ohne JavaScript, aus einer Mitteilung).
 */

import { getContext } from 'svelte';
import { invalidateAll } from '$app/navigation';
import { page } from '$app/state';
import type { SubmitFunction } from '$app/forms';
import { am_netz, keine_verbindung } from '#lib/netz';

/** Was die Verweiszeilen als Wert zeigen (einstellungen/+page.server.ts). */
export type EinstellungenDaten = {
	/** Sind Mitteilungen auf dem Server eingerichtet (VAPID-Schlüssel)? */
	push: boolean;
	mitteilungen: string;
	abo: boolean;
	schluessel: number;
	/** Gekoppelte Scanstationen; `null`, wenn sie ausgeschaltet sind (STATIONEN). */
	stationen: number | null;
	/** Angelegte Küchenwaagen. */
	waagen: number | null;
	/** Wie viele Lagerorte es gibt, „Sonstiges“ mitgezählt. */
	lagerorte: number;
	personen: number;
	/** Verbundene Apps, z. B. „Pleje“; leer = keine. */
	verbindungen: string;
	/** Wie die Person sich anmeldet: „Passwort“ oder der Name des OIDC-Anbieters. */
	anmeldung: string | null;
};

export function ist_einstellungen_daten(d: unknown): d is EinstellungenDaten {
	const x = d as Partial<EinstellungenDaten> | null;
	return (
		!!x &&
		typeof x.push === 'boolean' &&
		typeof x.mitteilungen === 'string' &&
		typeof x.abo === 'boolean' &&
		typeof x.schluessel === 'number' &&
		(typeof x.stationen === 'number' || x.stationen === null) &&
		(typeof x.waagen === 'number' || x.waagen === null) &&
		typeof x.lagerorte === 'number' &&
		typeof x.personen === 'number' &&
		typeof x.verbindungen === 'string'
	);
}

/* ------------------------------------------------------------------ *
 * Untermenüs im Blatt (2026-12-04, zweiter Schritt)
 *
 * Mitteilungen, Kalender-Abo und Kurzbefehle gehen im Blatt auf, statt
 * auf eine eigene Seite zu wechseln – sonst ließe sich das Blatt dort
 * nicht mehr hochschieben. Ihr Inhalt steht je in `Inhalt.svelte` neben
 * der `+page.svelte` und wird von beiden benutzt: als Seite und im Blatt.
 *
 * Im Blatt gibt es keine eigene Route, also auch kein `form` und kein
 * Neuladen der Seitendaten von SvelteKit. Das übernimmt der Rahmen, den
 * das Blatt als Kontext bereitstellt.
 * ------------------------------------------------------------------ */


export const RAHMEN = Symbol('einstellungen-rahmen');

export type Rahmen = {
	/** Antwort der letzten Formular-Aktion im Blatt (statt `form`). */
	form: Record<string, unknown> | null;
	/** Seitendaten des offenen Untermenüs frisch holen. */
	neu_laden: () => Promise<void>;
	/** Ein Untermenü im Blatt öffnen. */
	oeffnen: (pfad: string) => void;
};

export const UNTERMENUES: Record<string, string> = {
	'/einstellungen/mitteilungen': 'Mitteilungen',
	'/einstellungen/kalender': 'Kalender-Abo',
	'/einstellungen/kurzbefehle': 'Kurzbefehle',
	'/einstellungen/verbindungen': 'Verbindungen',
	'/einstellungen/lagerorte': 'Lagerorte',
	'/einstellungen/stationen': 'Scanstationen',
	'/einstellungen/waagen': 'Waagen',
	'/einstellungen/personen': 'Personen',
	'/einstellungen/profil': 'Profil'
};

/** Im Blatt? Bei der Initialisierung einer Komponente aufrufen. */
export const rahmen_holen = () => getContext<Rahmen | undefined>(RAHMEN);

/**
 * Für `use:enhance` in den Untermenüs. Als Seite wie gewohnt (`update`),
 * im Blatt: Antwort in den Rahmen, Daten frisch holen, nicht wegnavigieren.
 * Ohne Netz der Hinweis statt einer Fehlerseite (wie `netz_sicher`).
 *
 * `gescheitert` läuft, wenn nichts gespeichert wurde (2026-12-06, Issue
 * styr-intern #37): Ein Schalter, den man umgelegt hat, springt dann zurück, statt
 * „an“ zu zeigen, was „aus“ geblieben ist.
 */
export function einstellungs_aktion(was?: string, gescheitert?: () => void): SubmitFunction {
	const rahmen = rahmen_holen();
	return () =>
		async ({ result, update }) => {
			if (result.type === 'error' || result.type === 'failure') gescheitert?.();
			if (result.type === 'error' && am_netz(result.error)) {
				keine_verbindung(was);
				return;
			}
			if (!rahmen) {
				await update();
				return;
			}
			if (result.type === 'redirect') {
				location.assign(result.location);
				return;
			}
			rahmen.form =
				result.type === 'error'
					? { fehler: 'Das hat nicht geklappt. Bitte noch einmal.' }
					: ((result.data as Record<string, unknown> | undefined) ?? null);
			await rahmen.neu_laden();
		};
}

/** Daten neu laden: im Blatt über den Rahmen, als Seite alles. */
export function neu_laden_holen(): () => Promise<void> {
	const rahmen = rahmen_holen();
	return rahmen ? () => rahmen.neu_laden() : () => invalidateAll();
}

/** Wie viele Verlaufsschritte das Blatt mit seinen Untermenüs belegt. */
export const blatt_tiefe = () => page.state.einstellungen_tiefe ?? (page.state.einstellungen ? 1 : 0);

/** Das ganze Blatt schließen, auch aus einem Untermenü heraus. */
export function blatt_schliessen() {
	const n = blatt_tiefe();
	if (n > 0) history.go(-n);
}
