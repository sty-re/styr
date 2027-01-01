/**
 * Live-Abgleich (2026-12-04) und Ereigniskanal für Integrationen.
 *
 * Trägt jemand zu Hause „Butter“ ein, während jemand anders im Laden steht,
 * soll die Zeile dort erscheinen, ohne dass man zieht. Dafür hält jede offene
 * Seite einen Ereigniskanal (Server-Sent Events, `routes/live/+server.ts`),
 * und `/api/v1/ereignisse` bedient über denselben Bus externe Clients wie
 * Home Assistant mit strukturierten Ereignissen.
 *
 * Alles im Speicher dieses einen Node-Prozesses. Styr läuft als ein
 * Container; beim Neustart reißen die Kanäle ab, Clients verbinden
 * sich selbst neu und laden einmal nach.
 */
import { liste_spiegeln } from './ha';

/**
 * Bereiche für einfache Änderungs-Signale:
 * `liste`, `vorrat`, `kochen` (Browser `/live` und `/api/v1/ereignisse`),
 * sowie `essensplan` und `rezepte` (für `/api/v1/ereignisse`).
 * Seit 2026-12-18 auch `waage`: ein neues Gewicht, Auftrag oder Angebot der
 * Küchenwaage (lib/server/waage.ts). Seit 2026-12-23 `aufnahme`: Beim
 * Aufnehmen ist etwas geschehen (lib/server/aufnahme.ts). Und `klopfen`: Eine
 * andere App möchte sich verbinden, oder nicht mehr (lib/server/klopfen.ts).
 */
export type Bereich = 'liste' | 'vorrat' | 'kochen' | 'essensplan' | 'rezepte' | 'waage' | 'aufnahme' | 'klopfen';

const BEREICHE = new Set<string>(['liste', 'vorrat', 'kochen', 'essensplan', 'rezepte', 'waage', 'aufnahme', 'klopfen']);

/** Strukturierte Ereignisse auf dem gemeinsamen Bus (für `/api/v1/ereignisse`). */
export type Ereignis =
	| { art: 'liste'; daten: Record<string, never> }
	| { art: 'vorrat'; daten: Record<string, never> }
	| { art: 'kochen'; daten: Record<string, never> }
	| { art: 'essensplan'; daten: Record<string, never> }
	| { art: 'rezepte'; daten: Record<string, never> }
	/** Nur für `/live` und die Waage selbst, nicht für `/api/v1/ereignisse`. */
	| { art: 'waage' | 'aufnahme' | 'klopfen'; daten: Record<string, never> }
	| {
			art: 'bestand_unter_minimum';
			daten: {
				lebensmittel_id: string;
				name: string;
				menge: number;
				mindestmenge: number;
				einheit: string;
			};
	  }
	| {
			art: 'kochtimer_abgelaufen';
			daten: {
				rezept_id: string;
				rezept_titel: string;
				timer_id: string;
				schritt: number | null;
				text: string | null;
			};
	  }
	| {
			art: 'station_scan';
			daten: {
				station: string | null;
				lebensmittel_id: string;
				name: string;
				aktion: 'einraeumen' | 'entnehmen';
				menge: number;
				einheit: string;
			};
	  };

/**
 * Wann sich ein Bereich zuletzt geändert hat, nach der Uhr des Servers. Wer sich
 * verbindet, sieht daran, ob seine Seite noch stimmt: Was geschah, während die
 * Leitung weg war oder die Seite noch lud, hat ihm niemand gemeldet. Seit einem
 * Neustart weiß Styr nichts von davor, dann gilt `seit` für alle.
 */
const geaendert = new Map<Bereich, number>();
const SEIT = Date.now();
export const staende = (): Record<string, number> => ({ seit: SEIT, ...Object.fromEntries(geaendert) });

type EreignisHoerer = (ereignis: Ereignis) => void;
type Hoerer = (bereich: Bereich) => void;

const hoerer = new Set<EreignisHoerer>();
const stroeme = new Map<() => void, string | undefined>();

/** Meldet einen Kanal für alle Ereignisse (inkl. Nutzlast) an. Gibt die Abmeldung zurück. */
export function zuhoeren_ereignisse(fn: EreignisHoerer): () => void {
	hoerer.add(fn);
	return () => hoerer.delete(fn);
}

/**
 * Registriert einen offenen SSE-Strom (`/live`, `/api/v1/ereignisse`), damit er
 * bei SIGTERM/SIGINT sofort geschlossen wird und der Server ohne 30-Sekunden-Pause beendet.
 */
export function strom_registrieren(schliessen: () => void, id?: string): () => void {
	stroeme.set(schliessen, id);
	return () => stroeme.delete(schliessen);
}

/**
 * Schließt alle offenen SSE-Ströme: beim Herunterfahren, und wenn ein Zugang
 * wegfällt (Schlüssel widerrufen, Person oder Waage entfernt). Alle verbinden sich in
 * Sekunden neu. Styr prüft die Berechtigung bei jeder Verbindung erneut.
 */
export function alle_stroeme_schliessen(): void {
	for (const schliessen of [...stroeme.keys()]) {
		try {
			schliessen();
		} catch {
			// schon zu
		}
	}
	stroeme.clear();
}

/** Meldet einen Kanal für einfache Bereichs-Signale an (`/live`). Gibt die Abmeldung zurück. */
export function zuhoeren(fn: Hoerer): () => void {
	const wickler: EreignisHoerer = (e) => {
		if (BEREICHE.has(e.art)) fn(e.art as Bereich);
	};
	return zuhoeren_ereignisse(wickler);
}

/** Wie viele Kanäle gerade lauschen (für die Metriken). */
export const zuhoerende = () => hoerer.size;

/** Schickt ein strukturiertes Ereignis an alle offenen Kanäle. */
export function ereignis_melden(ereignis: Ereignis): void {
	// Wer anklopft, steht in keiner Seite: Das erfährt sie eigens (routes/live/+server.ts).
	if (BEREICHE.has(ereignis.art) && ereignis.art !== 'klopfen') geaendert.set(ereignis.art as Bereich, Date.now());
	for (const fn of hoerer) {
		try {
			fn(ereignis);
		} catch {
			// Ein abgerissener Kanal darf die anderen nicht aufhalten.
		}
	}
}

export function melden(bereich: Bereich): void {
	ereignis_melden({ art: bereich, daten: {} });
}

/**
 * Nach jeder Änderung an `einkaufsposten` aufrufen: spiegelt nach Home
 * Assistant (falls eingeschaltet) und meldet es allen offenen Seiten.
 */
export function liste_geaendert(): void {
	liste_spiegeln();
	melden('liste');
}

/** Andere Haushaltsgeräte bleiben beim Ändern der Freigaben verbunden. */
export function schluessel_stroeme_schliessen(id: string) {
	for (const [schliessen, wer] of stroeme) if (wer === id) schliessen();
}
