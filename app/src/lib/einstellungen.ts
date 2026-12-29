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
import { page } from '$app/state';
import type { SubmitFunction } from '$app/forms';
import { am_netz, ohne_zuruecksprung, befristen, gescheitert, neu_laden, status_von, uebernehmen, unten_zeigen } from '#lib/netz';

/** Was die Verweiszeilen als Wert zeigen (einstellungen/+page.server.ts). */
export type EinstellungenDaten = {
	/** Sind Mitteilungen auf dem Server eingerichtet (VAPID-Schlüssel), und gehen sie hier? */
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
	/** Gibt es eine Sitzung zu beenden? In der Seitenleiste von Home Assistant meist nicht. */
	abmelden: boolean;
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
		typeof x.verbindungen === 'string' &&
		typeof x.abmelden === 'boolean'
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
 * `zurueck` läuft, wenn nichts gespeichert wurde (2026-12-06, Issue
 * styr-intern #37): Ein Schalter, den man umgelegt hat, springt dann zurück, statt
 * „an“ zu zeigen, was „aus“ geblieben ist. `unten`: Dort ist kein Platz für
 * einen Satz, also steht er unten.
 */
export function einstellungs_aktion(was?: string, zurueck?: () => void, unten = false): SubmitFunction {
	const rahmen = rahmen_holen();
	return (hinaus) => {
		// Manches fragt dabei eine andere App, die ihre eigene Frist hat.
		befristen(hinaus, 40_000);
		const von = new URL(location.href);
		return async (roh) => {
			const eingang = ohne_zuruecksprung(roh, von);
			const { result } = eingang;
			if (result.type === 'error' || result.type === 'failure') zurueck?.();
			if (unten && (gescheitert(result, was) || unten_zeigen(result))) return;
			// Unter der falschen Adresse nimmt der Server gar nichts an. Das sagt er für jede Seite gleich, und nicht jede hat dafür einen Platz.
			if (result.type === 'failure' && result.status === 403 && unten_zeigen(result)) return;
			// Im Blatt steht ein Fehler des Servers im Blatt, nicht unten.
			if ((!rahmen || (result.type === 'error' && (am_netz(result.error) || status_von(result) === 401))) && gescheitert(result, was)) return;
			if (!rahmen) {
				await uebernehmen(eingang);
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
	};
}

/** Daten neu laden: im Blatt über den Rahmen, als Seite alles. */
export function neu_laden_holen(): () => Promise<void> {
	const rahmen = rahmen_holen();
	return rahmen ? () => rahmen.neu_laden() : async () => void (await neu_laden());
}

/** Wie viele Verlaufsschritte das Blatt mit seinen Untermenüs belegt. */
export const blatt_tiefe = () => page.state.einstellungen_tiefe ?? (page.state.einstellungen ? 1 : 0);

/** Das ganze Blatt schließen, auch aus einem Untermenü heraus. */
export function blatt_schliessen() {
	const n = blatt_tiefe();
	if (n > 0) history.go(-n);
}
