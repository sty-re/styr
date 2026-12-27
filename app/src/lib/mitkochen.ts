/**
 * Mitkochen, Seite des Browsers (2026-12-14). Gegenstück zu
 * lib/server/kochen.ts; benutzt vom Kochmodus.
 *
 * Der Kochmodus handelt immer zuerst bei sich und schickt die Handlung
 * dann los: Ohne Netz kocht man allein weiter. Was noch nicht ankam, steht
 * in einer Schlange und geht der Reihe nach hinaus, auch nach einer Lücke
 * jedes für sich (2026-12-27). Vorher schickte ein Gerät danach seinen
 * ganzen Stand, und hatte inzwischen jemand eine Zutat abgehakt, war der
 * Timer aus der Lücke weg. Ein Stand vom Server wird nur gezeigt, wenn
 * nichts Eigenes mehr wartet, sonst spränge die Seite kurz zurück.
 */
import { hoeren } from './live';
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
export type Kochinhalt = Gemeinsam & { schritt: string | null; meine: string[]; portionen: number };
export type Kochstand = Gemeinsam & {
	sitzung: string;
	version: number;
	/** Für so viele wird gekocht. null: wie im Rezept. */
	portionen: number | null;
	geraete: number;
	uebernommen: Record<string, Koch[]>;
	/** Der Schritt auf dieser Seite. null: die Zutaten, oder der Server weiß es nicht. */
	schritt: string | null;
	/** Fassung des Rezepts, nach der die Seiten zählen (`rezept_fassung()` in lib/server/kochen.ts). */
	fassung: string | null;
};
export type Handlung =
	| { art: 'seite'; seite: number; schritt: string | null }
	| { art: 'haken'; id: string; an: boolean }
	| { art: 'timer'; timer: KochTimer }
	| { art: 'timer_weg'; id: string }
	| { art: 'portionen'; portionen: number }
	| { art: 'essen'; essen_ms: number | null }
	| { art: 'nehmen'; schritt: string; an: boolean };

const NOCHMAL_MS = 4000;
const GEDULD_MS = 8000;
/** So lange nach dem „Fertig“ versucht Styr noch, es zu melden, solange die App offen ist. */
const ENDE_HOECHSTENS_MS = 30 * 60_000;
/** So oft sagt ein Gerät, dass es noch dabei ist (`SCHWEIGT_MS` in lib/server/kochen.ts). */
const LEBENSZEICHEN_MS = 60_000;

/** `gesehen`: die Version, die dabei auf dem Schirm stand, null, wenn noch keine. Danach entscheidet der Server beim Blättern. */
type Wartend = { h: Handlung; seit: number; gesehen: number | null };

/** Von dem, was wartet, zählt je Sache nur das Letzte. */
const sache = (h: Handlung) => (h.art === 'timer' || h.art === 'timer_weg' ? `timer ${h.art === 'timer' ? h.timer.id : h.id}` : h.art === 'haken' ? `haken ${h.id}` : h.art === 'nehmen' ? `nehmen ${h.schritt}` : h.art);

/** Zeiten gehen als Rest hinaus. Solange die Handlung wartete, lief die Uhr weiter. */
function jetzt_gesagt({ h, seit, gesehen }: Wartend): object {
	const um = Math.max(0, Date.now() - seit);
	if (h.art === 'timer' && h.timer.laeuft) return { ...h, timer: { ...h.timer, rest_ms: Math.max(0, h.timer.rest_ms - um) } };
	if (h.art === 'essen' && h.essen_ms !== null) return { ...h, essen_ms: h.essen_ms - um };
	return h.art === 'seite' ? { ...h, gesehen } : h;
}

/** Ein „Fertig“, das noch nicht angekommen ist, je Rezept. Fängt hier jemand wieder an zu kochen, soll es das nicht gleich beenden. */
const enden = new Map<string, () => void>();

export function mitkochen(o: {
	rezeptId: string;
	/** Die Sitzung, die sich dieser Tab gemerkt hat. */
	sitzung?: string | null;
	/** Der eigene Stand, gelesen im Moment des Abschickens. */
	lesen: () => Kochinhalt;
	zeigen: (stand: Kochstand) => void;
	/** Jemand hat für alle beendet. */
	beendet: (name: string) => void;
	/** Das gemerkte Kochen ging zu Ende, während hier niemand zusah: von vorn. */
	vorbei: () => void;
	verbunden: (ja: boolean) => void;
	/** Die Küchenwaage hat ein neues Gewicht (lib/waage.svelte.ts). Auch, sobald die Leitung steht. */
	waage?: () => void;
}) {
	enden.get(o.rezeptId)?.();
	enden.delete(o.rezeptId);
	const geraet = neue_id();
	const adresse = pfad(`/rezepte/${o.rezeptId}/kochen`);
	let sitzung = o.sitzung ?? null;
	/** null: Noch steht kein gemeinsamer Stand auf dem Schirm. */
	let version: number | null = null;
	let zu = false;
	/** Nachsehen, was die anderen tun, und sagen, dass man da ist. */
	let abgleich = false;
	const schlange: Wartend[] = [];
	let lauf: Promise<void> | null = null;
	let nochmal: ReturnType<typeof setTimeout> | undefined;

	const senden = (inhalt: object, bleibt = false) =>
		fetch(adresse, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ geraet, sitzung, ...inhalt }),
			keepalive: bleibt,
			signal: AbortSignal.timeout(GEDULD_MS)
		});
	const streichen = (w: Wartend) => void (schlange.includes(w) && schlange.splice(schlange.indexOf(w), 1));

	/** Schickt das Nächste. `false`: Es ging nicht, oder es ist zu Ende. */
	async function naechstes(): Promise<boolean> {
		// Bevor der Server die Sitzung kennt, weiß keine Handlung, wozu sie gehört.
		const w = version === null ? undefined : schlange[0];
		if (!w) abgleich = false;
		let a: { stand: Kochstand | null; beendet?: string };
		try {
			const antwort = await senden(w ? jetzt_gesagt(w) : { art: 'abgleichen', version, ...o.lesen() });
			if (w && antwort.status === 400) {
				// Das nimmt er nie. Es soll nicht alles Weitere aufhalten.
				streichen(w);
				return true;
			}
			if (!antwort.ok) throw new Error(String(antwort.status));
			a = await antwort.json();
			if (!w && !a.stand && a.beendet === undefined) throw new Error('kein Stand');
		} catch {
			if (zu) return false;
			if (!w) abgleich = true;
			o.verbunden(false);
			clearTimeout(nochmal);
			nochmal = setTimeout(los, NOCHMAL_MS);
			return false;
		}
		if (w) streichen(w);
		if (a.beendet !== undefined) {
			if (zu) return false;
			if (version === null) {
				sitzung = null;
				abgleich = true;
				o.vorbei();
				return true;
			}
			schluss();
			o.beendet(a.beendet);
			return false;
		}
		if (!a.stand) {
			// Der Server kennt die Sitzung nicht mehr. Dann legt dieses Gerät sie mit seinem Stand wieder an.
			sitzung = version = null;
			abgleich = true;
			for (const x of schlange) x.gesehen = null;
			return true;
		}
		sitzung = a.stand.sitzung;
		version = a.stand.version;
		if (zu) return false;
		o.verbunden(true);
		if (schlange.length === 0 && !abgleich) o.zeigen(a.stand);
		return true;
	}

	function los() {
		if (zu || lauf) return;
		lauf = (async () => {
			try {
				while (!zu && (abgleich || schlange.length > 0) && (await naechstes()));
			} finally {
				lauf = null;
			}
		})();
	}
	const nachsehen = () => {
		abgleich = true;
		los();
	};

	const auflegen = hoeren({
		// Ändert jemand das Rezept, steht im nächsten Stand eine neue Fassung.
		bereiche: { kochen: nachsehen, rezepte: nachsehen, waage: () => o.waage?.() },
		// Auch beim ersten Mal: Was geschah, bevor die Leitung stand, kam nicht an.
		verbunden: () => {
			nachsehen();
			o.waage?.();
		}
	});
	const sichtbarkeit = () => {
		if (document.visibilityState === 'visible') nachsehen();
	};
	const lebenszeichen = setInterval(sichtbarkeit, LEBENSZEICHEN_MS);
	const weg = (e: PageTransitionEvent) => {
		if (!e.persisted && sitzung) void senden({ art: 'gehen' }, true).catch(() => {});
	};

	function schluss() {
		zu = true;
		auflegen();
		clearTimeout(nochmal);
		clearInterval(lebenszeichen);
		document.removeEventListener('visibilitychange', sichtbarkeit);
		window.removeEventListener('pagehide', weg);
	}

	document.addEventListener('visibilitychange', sichtbarkeit);
	window.addEventListener('pagehide', weg);
	nachsehen();

	return {
		tun(h: Handlung) {
			if (zu) return;
			// Das Vorderste ist vielleicht schon unterwegs, das kommt an.
			const alt = schlange.findIndex((w, i) => (i > 0 || !lauf) && sache(w.h) === sache(h));
			if (alt >= 0) schlange.splice(alt, 1);
			schlange.push({ h, seit: Date.now(), gesehen: version });
			los();
		},
		/** Den Kochmodus verlassen; mit `alle` ist das Kochen für alle zu Ende. */
		verlassen(alle: boolean) {
			if (zu) return;
			// Gleich lesen: Danach gibt es den Kochmodus vielleicht nicht mehr.
			const ende = alle ? { art: 'beenden', portionen: o.lesen().portionen } : { art: 'gehen' };
			schluss();
			const angekommen = async (was: object) => {
				const a = await senden(was, true);
				// Mit 400 nimmt er es nie, und ein gelöschtes Rezept kocht niemand mehr zu Ende.
				if (!a.ok && a.status !== 400 && !(a.status === 404 && a.headers.has('x-styr'))) throw new Error(String(a.status));
				await a.text();
			};
			const seit = Date.now();
			let halt = false;
			if (alle) enden.set(o.rezeptId, () => (halt = true));
			const melden = async (): Promise<void> => {
				try {
					// Erst, was noch unterwegs ist: Vielleicht entsteht die Sitzung gerade. Und ein eben gestellter Timer soll noch ankommen.
					await lauf;
					if (!sitzung && !alle) return;
					while (sitzung && schlange.length > 0) {
						await angekommen(jetzt_gesagt(schlange[0]));
						schlange.shift();
					}
					if (!halt) await angekommen({ ...ende, seit_ms: Math.max(0, Date.now() - seit) });
				} catch {
					// „Fertig“ für alle geht nicht verloren: Sonst kocht unter Heute noch jemand, und nach dem Verbrauch fragt niemand. Wer nur geht, fehlt dem Server von selbst.
					if (alle && !halt && Date.now() - seit < ENDE_HOECHSTENS_MS) setTimeout(() => void melden(), NOCHMAL_MS);
				}
			};
			void melden();
		}
	};
}
