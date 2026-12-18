import { ohne_nachschub } from './kategorien';

/**
 * Lagerorte. Bis 2026-12-18 fest hier, seither je Haushalt einstellbar
 * (Tabelle `lagerort`, lib/server/lagerorte.ts, Einstellungen ›
 * Lagerorte). Die Seiten bekommen die Liste vom Server und reichen sie
 * an die Funktionen hier weiter.
 *
 * Bewusst wenige und grobe Orte statt einer feinen Einteilung: Wer
 * beim Einräumen zwischen fünf ähnlichen Schränken wählen muss,
 * pflegt den Vorrat nach zwei Wochen nicht mehr.
 */
export type Ort = { schluessel: string; name: string; vorauswahl: boolean };

/** Fängt alles ohne Ort auf; lässt sich nicht entfernen und steht zuletzt. */
export const SONSTIGES = 'sonstiges';

/** Höchstens so viele Orte, „Sonstiges“ mitgezählt. */
export const ORTE_MAX = 12;

/** Was eine frische Installation bekommt (auch drizzle/0022_lagerorte.sql). */
export const ORTE_START: Ort[] = [
	{ schluessel: 'hwr', name: 'Vorratsraum', vorauswahl: false },
	{ schluessel: 'kueche', name: 'Küche', vorauswahl: true },
	{ schluessel: 'tiefkuehler', name: 'Tiefkühler', vorauswahl: false },
	{ schluessel: SONSTIGES, name: 'Sonstiges', vorauswahl: false }
];

/** Vorauswahl beim Eintragen: der Ort, an dem das meiste landet. */
export const ort_vorauswahl = (orte: readonly Ort[]) =>
	orte.find((o) => o.vorauswahl)?.schluessel ?? orte[0]?.schluessel ?? SONSTIGES;

/**
 * Welcher Ort zu einer Kategorie gehört, wo es eindeutig ist. Nur
 * Tiefkühlkost hat einen zwingenden Ort – Mehl kann in der Küche oder
 * im Vorratsraum stehen, Pommes nirgendwo sonst als in der Truhe. Gibt
 * es den Tiefkühler nicht (mehr), gilt die Vorauswahl.
 */
export const ort_raten = (orte: readonly Ort[], kategorie: string) =>
	kategorie === 'tiefkuehl' && orte.some((o) => o.schluessel === 'tiefkuehler') ? 'tiefkuehler' : ort_vorauswahl(orte);

export const ort_name = (orte: readonly Ort[], schluessel: string | null) =>
	orte.find((o) => o.schluessel === schluessel)?.name ?? orte.find((o) => o.schluessel === SONSTIGES)?.name ?? 'Sonstiges';

/**
 * Die Abschnitte im Vorrat: ein Ort je Abschnitt, dazu „Süßigkeiten“
 * (2026-12-13). Die liegen mal im Vorratsraum, mal in der Küche, gesucht
 * werden sie als Süßigkeiten. Ihr Ort steht dann an der Zeile.
 */
export const abschnitt_suess = { schluessel: 'suessigkeiten', name: 'Süßigkeiten' } as const;

export type Abschnitt = { schluessel: string; name: string };

/** Vor „Sonstiges“, denn das bleibt zuletzt. */
export const abschnitte_bilden = (orte: readonly Ort[]): Abschnitt[] => [
	...orte.filter((o) => o.schluessel !== SONSTIGES),
	abschnitt_suess,
	...orte.filter((o) => o.schluessel === SONSTIGES)
];

export const abschnitt_von = (ort: string | null, kategorie: string): string =>
	kategorie === abschnitt_suess.schluessel ? abschnitt_suess.schluessel : (ort ?? SONSTIGES);

export const abschnitt_name = (abschnitte: readonly Abschnitt[], schluessel: string) =>
	abschnitte.find((a) => a.schluessel === schluessel)?.name ?? 'Sonstiges';

export const abschnitt_rang = (abschnitte: readonly Abschnitt[], schluessel: string) => {
	const i = abschnitte.findIndex((a) => a.schluessel === schluessel);
	return i === -1 ? abschnitte.length : i;
};

/**
 * Der Zustand eines Vorrats. Trägt Farbe **und** Wort **und**
 * Balkenlänge – color.md > Inclusive color: "Avoid relying solely on
 * color to differentiate between objects, indicate interactivity, or
 * communicate essential information."
 */
export type Zustand = 'gut' | 'knapp' | 'leer' | 'unbekannt';

export function zustand_bestimmen(
	menge: number,
	mindestmenge: number | null
): { zustand: Zustand; anteil: number; wort: string } {
	if (menge <= 0) {
		return { zustand: 'leer', anteil: 0, wort: 'alle' };
	}
	if (mindestmenge === null || mindestmenge <= 0) {
		// Ohne Mindestmenge gibt es keinen Maßstab. Dann zeigt Styr die
		// Menge und keinen Balken, statt einen zu erfinden.
		return { zustand: 'unbekannt', anteil: 1, wort: '' };
	}
	// Doppelte Mindestmenge gilt als voll – darüber bleibt der Balken voll.
	const anteil = Math.min(1, menge / (mindestmenge * 2));
	if (menge < mindestmenge) {
		return { zustand: 'knapp', anteil, wort: 'geht zur Neige' };
	}
	return { zustand: 'gut', anteil, wort: '' };
}

/**
 * Was Aufmerksamkeit braucht: knapp, alle oder in zwei Tagen über. Eine
 * Sache zählt einmal, auch wenn beides zutrifft (styr-intern #19). Seit
 * 2026-12-13 an einer Stelle, damit „Braucht Nachschub“ im Vorrat, die
 * Zeile darüber, die Seitenleiste und Heute dieselbe Zahl zeigen.
 * Süßigkeiten zählen nie (`ohne_nachschub()`).
 */
export const braucht_nachschub = (zustand: Zustand, tage: number | null, kategorie: string) =>
	!ohne_nachschub(kategorie) &&
	(zustand === 'knapp' || zustand === 'leer' || (tage !== null && tage <= 2));

/* Der Wortlaut zur Haltbarkeit steht seit styr-intern #84 in lib/haltbarkeit.ts. */
