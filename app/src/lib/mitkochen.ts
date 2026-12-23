/**
 * Mitkochen, Seite des Browsers (2026-12-14). Gegenstück zu
 * lib/server/kochen.ts; benutzt vom Kochmodus.
 *
 * Der Kochmodus handelt immer zuerst bei sich und schickt die Handlung
 * dann los: Ohne Netz kocht man allein weiter. Alles geht der Reihe nach
 * durch eine Kette. Ein Stand vom Server wird nur gezeigt, wenn dahinter
 * nichts Eigenes mehr wartet, sonst spränge die Seite kurz zurück.
 *
 * Nach einer Lücke: Hat inzwischen niemand sonst etwas geändert, gilt der
 * eigene Stand, sonst der gemeinsame.
 */
import { pfad } from './pfad';
import { neue_id } from './uuid';

export type KochTimer = {
	id: string;
	/** Id des Schritts, wie ihn `rezept_entfalten()` ausgibt. */
	schritt: string;
	sekunden: number;
	laeuft: boolean;
	rest_ms: number;
};
/** Wer einen Schritt übernommen hat, mit allem für die Plakette. */
export type Koch = { id: string; name: string; farbe: string; bildUrl: string | null };
/** `essen_ms`: so lange noch bis zum Essen, null ohne gewählte Zeit. Als Rest, weil die Uhren der Geräte verschieden gehen. */
type Gemeinsam = { seite: number; haken: string[]; timer: KochTimer[]; essen_ms: number | null };
/** `meine`: die Schritte, die ich übernommen habe (Schritt-Ids). Für andere spricht kein Gerät. `portionen` gilt, wenn das Kochen damit beginnt. */
export type Kochinhalt = Gemeinsam & { meine: string[]; portionen: number };
export type Kochstand = Gemeinsam & {
	sitzung: string;
	version: number;
	/** Für so viele wird gekocht. null: wie im Rezept. */
	portionen: number | null;
	geraete: number;
	uebernommen: Record<string, Koch[]>;
};
export type Handlung =
	| { art: 'seite'; seite: number }
	| { art: 'haken'; id: string; an: boolean }
	| { art: 'timer'; timer: KochTimer }
	| { art: 'timer_weg'; id: string }
	| { art: 'portionen'; portionen: number }
	| { art: 'essen'; essen_ms: number | null }
	| { art: 'nehmen'; schritt: string; an: boolean };

const NOCHMAL_MS = 4000;
const GEDULD_MS = 8000;

export function mitkochen(o: {
	rezeptId: string;
	/** Der eigene Stand, gelesen im Moment des Abschickens. */
	lesen: () => Kochinhalt;
	zeigen: (stand: Kochstand) => void;
	/** Jemand hat für alle beendet. */
	beendet: (name: string) => void;
	verbunden: (ja: boolean) => void;
	/** Die Küchenwaage hat ein neues Gewicht (lib/waage.svelte.ts). Auch beim Öffnen des Kanals. */
	waage?: () => void;
}) {
	const geraet = neue_id();
	const adresse = pfad(`/rezepte/${o.rezeptId}/kochen`);
	let sitzung: string | null = null;
	let version: number | null = null;
	/** Eigenes, das der Server noch nicht kennt. */
	let geaendert = false;
	let zu = false;
	let wartend = 0;
	let abgleich_wartet = false;
	let kette: Promise<void> = Promise.resolve();
	let nochmal: ReturnType<typeof setTimeout> | null = null;
	let quelle: EventSource | null = null;

	const senden = (inhalt: object, bleibt = false) =>
		fetch(adresse, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ geraet, sitzung, ...inhalt }),
			keepalive: bleibt,
			signal: AbortSignal.timeout(GEDULD_MS)
		});

	function einreihen(handlung: Handlung | null) {
		if (zu) return;
		if (!handlung) {
			if (abgleich_wartet) return;
			abgleich_wartet = true;
		}
		wartend++;
		kette = kette.then(async () => {
			if (!handlung) abgleich_wartet = false;
			try {
				if (zu) return;
				// Nach einer Lücke steckt die Handlung schon im eigenen Stand.
				const ganz = !handlung || !sitzung || geaendert;
				if (handlung && ganz) geaendert = true;
				const antwort = await senden(ganz ? { art: 'abgleichen', version, geaendert, ...o.lesen() } : handlung);
				if (!antwort.ok) throw new Error(String(antwort.status));
				const a = (await antwort.json()) as { stand: Kochstand | null; beendet?: string };
				if (zu) return;
				if (a.beendet !== undefined) {
					schluss();
					o.beendet(a.beendet);
					return;
				}
				if (!a.stand) {
					// Der Server kennt die Sitzung nicht mehr (Neustart).
					sitzung = null;
					version = null;
					geaendert = true;
					einreihen(null);
					return;
				}
				sitzung = a.stand.sitzung;
				version = a.stand.version;
				geaendert = false;
				o.verbunden(true);
				if (wartend === 1) o.zeigen(a.stand);
			} catch {
				if (zu) return;
				if (handlung) geaendert = true;
				o.verbunden(false);
				if (nochmal) clearTimeout(nochmal);
				nochmal = setTimeout(() => einreihen(null), NOCHMAL_MS);
			} finally {
				wartend--;
			}
		});
	}

	const oeffnen = () => {
		if (quelle || zu || typeof EventSource === 'undefined') return;
		quelle = new EventSource(pfad('/live'));
		// Auch beim ersten Mal: Was vor dem Kanal geschah, kam nicht an.
		quelle.addEventListener('open', () => {
			einreihen(null);
			o.waage?.();
		});
		quelle.addEventListener('kochen', () => einreihen(null));
		if (o.waage) quelle.addEventListener('waage', o.waage);
	};
	// iOS kappt den Kanal im Hintergrund ohnehin, wie in lib/live.ts.
	const sichtbarkeit = () => {
		if (document.visibilityState === 'hidden') {
			quelle?.close();
			quelle = null;
		} else {
			oeffnen();
			einreihen(null);
		}
	};
	const weg = (e: PageTransitionEvent) => {
		if (!e.persisted && sitzung) void senden({ art: 'gehen' }, true).catch(() => {});
	};

	function schluss() {
		zu = true;
		quelle?.close();
		quelle = null;
		if (nochmal) clearTimeout(nochmal);
		document.removeEventListener('visibilitychange', sichtbarkeit);
		window.removeEventListener('pagehide', weg);
	}

	document.addEventListener('visibilitychange', sichtbarkeit);
	window.addEventListener('pagehide', weg);
	einreihen(null);
	oeffnen();

	return {
		tun: (h: Handlung) => einreihen(h),
		/** Den Kochmodus verlassen; mit `alle` ist das Kochen für alle zu Ende. */
		verlassen(alle: boolean) {
			if (zu) return;
			schluss();
			// Erst, was noch unterwegs ist: Vielleicht entsteht die Sitzung gerade.
			void kette.then(() => (sitzung ? senden({ art: alle ? 'beenden' : 'gehen' }, true) : null)).then((a) => a?.text()).catch(() => {});
		}
	};
}
