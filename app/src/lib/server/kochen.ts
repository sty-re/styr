/**
 * Mitkochen (2026-12-14): der gemeinsame Stand des Kochmodus.
 *
 * Wer „Kochen“ antippt, legt je Rezept **eine** Sitzung an; jedes weitere
 * Gerät mit demselben Rezept steigt in sie ein. Gemeinsam sind die Seite,
 * die abgehakten Zutaten und die Timer. Nach jeder Änderung meldet der
 * Live-Kanal `kochen`, die Geräte holen sich den Stand dann ab (wie überall
 * nur das Signal, nie der Inhalt, lib/server/live.ts).
 *
 * Im Speicher des einen Prozesses, nicht in der Datenbank: Ein Kochstand
 * ist nach dem Essen wertlos. Bei einem Neustart legt das erste Gerät, das
 * sich meldet, die Sitzung mit seinem eigenen Stand wieder an.
 *
 * Änderungen kommen als einzelne Handlung („Seite 4“, „Timer an“), nicht
 * als ganzer Stand: Blättert einer, während der andere einen Timer
 * startet, gilt beides. Den ganzen Stand schickt ein Gerät nur nach einer
 * Lücke im Netz, und er gilt nur, wenn inzwischen niemand sonst etwas
 * geändert hat (`version`).
 *
 * Zeiten gehen als Rest über die Leitung, nie als Uhrzeit: So dürfen die
 * Uhren der Geräte verschieden gehen.
 *
 * Seit Teil 2 trägt die Sitzung auch, wer welchen Schritt übernimmt. Wer
 * das ist, sagt die Anmeldung, nie das Gerät. Seit 2026-12-23 trägt sie
 * auch die Portionen: Alle Geräte und die Waage zeigen dieselben Mengen.
 * Ebenso die Essenszeit, nach der die Telefone zeigen, was wann kommt.
 * Timer und Übernommenes hängen an der Id des Schritts, wie ihn
 * `rezept_entfalten()` ausgibt.
 *
 * Ist ein Timer um, geht eine Mitteilung an alle, die mitkochen und das
 * eingeschaltet haben: Ein gesperrtes iPhone hält die Seite an und
 * klingelt nicht selbst.
 *
 * Seit 2026-12-18 blättert und hakt auch die Küchenwaage
 * (`geraet_handlung()`, lib/server/waage.ts). Sie ist kein Gerät im
 * Sinne von `geraete` („auf 2 Geräten“) und keine Person in `leute`:
 * Mitteilungen und „wer macht das“ hängen weiter nur an Menschen.
 *
 * Seit dem Modus „Entdecken“ (2026-12-18) beginnt die Waage auch eine
 * Sitzung (`geraet_beginnen()`), ebenfalls ohne Person. Eine solche
 * Sitzung gilt, als stünde ein Gerät dabei: Sie bleibt `FRIST` lang nach
 * der letzten Handlung, nicht nur `FRIST_LEER`, und „gehen“ des letzten
 * Telefons beendet sie nicht. Sonst verschwände sie mitten in einem
 * langen Schritt, den nur die Waage zeigt. Beenden kann die Waage sie
 * selbst (`geraet_beenden()`), wie „Beenden“ am Telefon.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { db } from './db';
import { benutzer } from './db/schema';
import { seitenversatz } from '#lib/kochseiten';
import type { Koch, Kochstand, KochTimer } from '#lib/mitkochen';
import { ist_uuid } from '#lib/uuid';
import { rezept_entfalten } from './rezept_entfalten';
import { ereignis_melden, melden } from './live';
import { an_benutzer } from './push';
import { fuers_log } from './log';

type Timer = { id: string; schritt: string; sekunden: number; ende: number | null; rest_ms: number; gemeldet: boolean };
type Sitzung = {
	id: string;
	rezeptId: string;
	version: number;
	/** Für so viele wird gekocht. null: wie im Rezept. */
	portionen: number | null;
	/** Wann gegessen wird. null: niemand hat eine Zeit gewählt. */
	essen: number | null;
	seite: number;
	haken: string[];
	timer: Timer[];
	geraete: Map<string, string>;
	/** Alle, die dabei waren (Benutzer-IDs), auch wenn ihr Gerät inzwischen weg ist. */
	leute: Set<string>;
	/** Schritt-Id → wer es macht. */
	uebernommen: Map<string, Koch[]>;
	/** Letztes Lebenszeichen irgendeines Geräts. */
	zuletzt: number;
	/** Letzte Änderung am Stand: Die Waage zeigt die zuletzt geänderte Sitzung. */
	geaendert: number;
	/** An der Waage begonnen oder fortgesetzt: zählt wie ein Gerät, das dabeisteht. */
	waage: boolean;
};
export type Antwort = { stand: Kochstand | null; beendet?: string };

const MINUTE = 60_000;
/** So lange bleibt eine Sitzung ohne Lebenszeichen und ohne laufenden Timer. */
const FRIST = 120 * MINUTE;
/** Sind alle gegangen und der Timer ist um: noch kurz „Zeit ist um“ zeigen. */
const FRIST_LEER = 15 * MINUTE;
const BEENDET_MERKEN = 12 * 60 * MINUTE;

const sitzungen = new Map<string, Sitzung>();
/** Beendete Sitzungen: Wer gerade kein Netz hatte, erfährt es beim Zurückkommen. */
const beendete = new Map<string, { name: string; wann: number }>();

function aufraeumen(jetzt: number) {
	for (const [id, s] of sitzungen) {
		const bis = Math.max(s.zuletzt, ...s.timer.map((t) => t.ende ?? 0));
		if (jetzt > bis + (s.geraete.size > 0 || s.waage ? FRIST : FRIST_LEER)) sitzungen.delete(id);
	}
	for (const [id, b] of beendete) if (jetzt > b.wann + BEENDET_MERKEN) beendete.delete(id);
}

const nach_aussen = (s: Sitzung, jetzt: number): Kochstand => ({
	sitzung: s.id,
	version: s.version,
	portionen: s.portionen,
	essen_ms: s.essen === null ? null : s.essen - jetzt,
	seite: s.seite,
	haken: [...s.haken],
	timer: s.timer.map(({ ende, rest_ms, gemeldet: _, ...t }) => ({
		...t,
		laeuft: ende !== null,
		rest_ms: ende !== null ? Math.max(0, ende - jetzt) : rest_ms
	})),
	geraete: s.geraete.size,
	uebernommen: Object.fromEntries(s.uebernommen)
});

/* --- Was von außen kommt ------------------------------------------- */
const ganz = (x: unknown, hoechstens: number): x is number =>
	typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= hoechstens;
const kurz = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64;

/** Auch „5,84“: Nach einer Zutat gerechnet geht es selten auf. */
export const portionen_lesen = (x: unknown): number | null =>
	typeof x === 'number' && Number.isFinite(x) && x >= 0.1 && x <= 99 ? Math.round(x * 1000) / 1000 : null;
const TAG_MS = 86_400_000;
/** Wie lange noch bis zum Essen. Auch schon vorbei darf es sein. */
const essen_lesen = (x: unknown, jetzt: number) => (typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= TAG_MS ? jetzt + x : null);
const seite_lesen = (x: unknown) => (ganz(x, 999) ? x : null);
const haken_lesen = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter(kurz))].slice(0, 200) : []);
/** So nah am Ende gilt ein gemeldeter Timer noch als derselbe: Die Uhr eines Geräts hängt etwas nach. */
const NACHLAUF_MS = 5000;
function timer_lesen(x: unknown, jetzt: number, bisher: Timer[] = []): Timer | null {
	const t = x as KochTimer | null;
	if (!t || !kurz(t.id) || !schritt_lesen(t.schritt)) return null;
	if (!ganz(t.sekunden, 7 * 86_400) || t.sekunden === 0) return null;
	if (typeof t.rest_ms !== 'number' || !Number.isFinite(t.rest_ms)) return null;
	const rest_ms = Math.min(Math.max(0, t.rest_ms), t.sekunden * 1000);
	return {
		id: t.id,
		schritt: t.schritt,
		sekunden: t.sekunden,
		ende: t.laeuft === true ? jetzt + rest_ms : null,
		rest_ms,
		// Schon um, wenn er hier ankommt: Das Gerät hat es selbst gezeigt.
		gemeldet: rest_ms === 0 || (rest_ms < NACHLAUF_MS && bisher.some((b) => b.id === t.id && b.gemeldet))
	};
}
const timerliste = (x: unknown, jetzt: number, bisher: Timer[] = []) =>
	(Array.isArray(x) ? x : [])
		.slice(0, 50)
		.map((t) => timer_lesen(t, jetzt, bisher))
		.filter((t) => t !== null);

const schritt_lesen = (x: unknown) => (typeof x === 'string' && ist_uuid(x) ? x : null);
function nehmen(s: Sitzung, schritt: string, wer: Koch, an: boolean) {
	const ohne = (s.uebernommen.get(schritt) ?? []).filter((k) => k.id !== wer.id);
	const neu = an ? [...ohne, wer] : ohne;
	if (neu.length > 0) s.uebernommen.set(schritt, neu);
	else s.uebernommen.delete(schritt);
}

/* --- Mitteilung, wenn ein Timer um ist ------------------------------ */
/**
 * Meldet alle Timer, die seit dem letzten Blick abgelaufen sind. Der
 * Vermerk steht vor dem Versand, damit keiner zweimal klingelt.
 */
export async function timer_melden(jetzt = Date.now(), senden: typeof an_benutzer = an_benutzer): Promise<void> {
	const faellig: { s: Sitzung; t: Timer }[] = [];
	for (const s of sitzungen.values())
		for (const t of s.timer)
			if (!t.gemeldet && t.ende !== null && t.ende <= jetzt) {
				t.gemeldet = true;
				faellig.push({ s, t });
			}
	for (const { s, t } of faellig) {
		const r = await rezept_entfalten(s.rezeptId, s.portionen);
		if (!r) continue;
		const i = r.schritte.findIndex((x) => x.id === t.schritt);
		ereignis_melden({
			art: 'kochtimer_abgelaufen',
			daten: {
				rezept_id: s.rezeptId,
				rezept_titel: r.titel,
				timer_id: t.id,
				schritt: i >= 0 ? i + 1 : null,
				text: i >= 0 ? r.schritte[i].text : null
			}
		});
		if (s.leute.size === 0) continue;
		const wer = await db
			.select({ id: benutzer.id })
			.from(benutzer)
			.where(and(eq(benutzer.meldenTimer, true), inArray(benutzer.id, [...s.leute])));
		if (wer.length === 0) continue;
		const mitteilung = {
			titel: `Zeit ist um: ${r.titel}`,
			text: i >= 0 ? `Schritt ${i + 1}: ${r.schritte[i].text}` : undefined,
			pfad: `/rezepte/${s.rezeptId}?kochen=1`,
			marke: `styr-timer-${s.rezeptId}-${t.id}`
		};
		const n = await Promise.all(wer.map((w) => senden(w.id, mitteilung, { eilig: true })));
		console.log(`[kochen] Timer um, Mitteilung an ${n.reduce((a, b) => a + b, 0)} Gerät(e).`);
	}
}

let wecker: ReturnType<typeof setTimeout> | undefined;
/** Stellt den einen Wecker auf den nächsten Timer, nach jeder Änderung neu. */
function wecker_stellen(jetzt: number) {
	clearTimeout(wecker);
	const enden = [...sitzungen.values()].flatMap((s) =>
		s.timer.filter((t) => !t.gemeldet && t.ende !== null).map((t) => t.ende!)
	);
	if (enden.length === 0) return;
	wecker = setTimeout(
		() => {
			void timer_melden().catch((e) => console.error('[kochen]', fuers_log(e)));
			wecker_stellen(Date.now());
		},
		Math.max(0, Math.min(...enden) - jetzt) + 50
	);
	wecker.unref?.();
}

/**
 * Eine Nachricht eines Geräts. `null` heißt: unverständlich (400).
 * `stand: null` heißt: Diese Sitzung gibt es nicht (mehr); das Gerät
 * gleicht dann mit seinem eigenen Stand ab.
 */
export function nachricht(
	rezeptId: string,
	wer: Koch,
	n: Record<string, unknown>,
	jetzt = Date.now()
): Antwort | null {
	const antwort = verarbeiten(rezeptId, wer, n, jetzt);
	wecker_stellen(jetzt);
	return antwort;
}

function verarbeiten(rezeptId: string, wer: Koch, n: Record<string, unknown>, jetzt: number): Antwort | null {
	if (!kurz(n.geraet)) return null;
	const name = wer.name;
	aufraeumen(jetzt);

	const beendet = kurz(n.sitzung) ? beendete.get(n.sitzung) : undefined;
	if (beendet) return { stand: null, beendet: beendet.name };

	let s = sitzungen.get(rezeptId);

	if (n.art === 'abgleichen') {
		const eigener = () => ({
			seite: seite_lesen(n.seite) ?? 0,
			haken: haken_lesen(n.haken),
			timer: timerliste(n.timer, jetzt, s?.timer),
			essen: essen_lesen(n.essen_ms, jetzt)
		});
		const eigene_schritte = (x: Sitzung) => {
			for (const schritt of [...x.uebernommen.keys()]) nehmen(x, schritt, wer, false);
			for (const m of Array.isArray(n.meine) ? n.meine.slice(0, 200) : []) {
				const schritt = schritt_lesen(m);
				if (schritt) nehmen(x, schritt, wer, true);
			}
		};
		let neu = false;
		if (!s) {
			s = { id: crypto.randomUUID(), rezeptId, version: 1, portionen: portionen_lesen(n.portionen), ...eigener(), geraete: new Map(), leute: new Set(), uebernommen: new Map(), zuletzt: jetzt, geaendert: jetzt, waage: false };
			eigene_schritte(s);
			sitzungen.set(rezeptId, s);
			neu = true;
		} else if (n.geaendert === true && n.sitzung === s.id && n.version === s.version) {
			Object.assign(s, eigener());
			eigene_schritte(s);
			s.version++;
			s.geaendert = jetzt;
			neu = true;
		}
		if (!s.geraete.has(n.geraet)) neu = true;
		s.geraete.set(n.geraet, name);
		s.leute.add(wer.id);
		s.zuletzt = jetzt;
		if (neu) melden('kochen');
		return { stand: nach_aussen(s, jetzt) };
	}

	if (!s || s.id !== n.sitzung) return { stand: null };

	if (n.art === 'gehen') {
		if (!s.geraete.delete(n.geraet)) return { stand: null };
		// Läuft noch ein Timer, bleibt die Kachel unter Heute stehen.
		if (s.geraete.size === 0 && !s.waage && !s.timer.some((t) => t.ende !== null && t.ende > jetzt)) sitzungen.delete(rezeptId);
		melden('kochen');
		return { stand: null };
	}
	if (n.art === 'beenden') {
		beendete.set(s.id, { name, wann: jetzt });
		sitzungen.delete(rezeptId);
		melden('kochen');
		return { stand: null };
	}

	if (n.art === 'seite') {
		const seite = seite_lesen(n.seite);
		if (seite === null) return null;
		s.seite = seite;
	} else if (n.art === 'haken') {
		if (!kurz(n.id)) return null;
		const ohne = s.haken.filter((h) => h !== n.id);
		s.haken = n.an === true ? haken_lesen([...ohne, n.id]) : ohne;
	} else if (n.art === 'timer') {
		const t = timer_lesen(n.timer, jetzt, s.timer);
		if (!t) return null;
		s.timer = [...s.timer.filter((x) => x.id !== t.id), t].slice(-50);
	} else if (n.art === 'timer_weg') {
		if (!kurz(n.id)) return null;
		s.timer = s.timer.filter((t) => t.id !== n.id);
	} else if (n.art === 'portionen') {
		const portionen = portionen_lesen(n.portionen);
		if (portionen === null) return null;
		s.portionen = portionen;
	} else if (n.art === 'essen') {
		s.essen = essen_lesen(n.essen_ms, jetzt);
	} else if (n.art === 'nehmen') {
		const schritt = schritt_lesen(n.schritt);
		if (!schritt || (n.an === true && !s.uebernommen.has(schritt) && s.uebernommen.size >= 500)) return null;
		nehmen(s, schritt, wer, n.an === true);
	} else return null;

	s.geraete.set(n.geraet, name);
	s.leute.add(wer.id);
	s.version++;
	s.zuletzt = jetzt;
	s.geaendert = jetzt;
	melden('kochen');
	return { stand: nach_aussen(s, jetzt) };
}

export type GeraetHandlung = { art: 'seite'; seite: number } | { art: 'haken'; id: string; an: boolean };

/**
 * Eine Handlung eines Geräts ohne Person (die Waage): blättern oder eine
 * Zutat abhaken, in genau dieser Sitzung. Gibt den Stand danach zurück,
 * oder null, wenn es die Sitzung nicht (mehr) gibt oder die Handlung
 * unverständlich ist. Ändert sie nichts, bleibt auch die Version.
 */
export function geraet_handlung(
	rezeptId: string,
	sitzungId: string,
	h: GeraetHandlung,
	jetzt = Date.now()
): Kochstand | null {
	aufraeumen(jetzt);
	const s = sitzungen.get(rezeptId);
	if (!s || s.id !== sitzungId) return null;
	if (h.art === 'seite') {
		const seite = seite_lesen(h.seite);
		if (seite === null) return null;
		if (seite === s.seite) return nach_aussen(s, jetzt);
		s.seite = seite;
	} else {
		if (!kurz(h.id)) return null;
		const ohne = s.haken.filter((x) => x !== h.id);
		const neu = h.an ? haken_lesen([...ohne, h.id]) : ohne;
		if (neu.length === s.haken.length && neu.every((x) => s.haken.includes(x))) return nach_aussen(s, jetzt);
		s.haken = neu;
	}
	s.version++;
	s.zuletzt = jetzt;
	s.geaendert = jetzt;
	melden('kochen');
	return nach_aussen(s, jetzt);
}

/**
 * Kochen an der Waage beginnen, wie „Kochen“ im Kochmodus: eine neue
 * Sitzung auf der ersten Seite, ohne Haken und Timer. Läuft schon eine
 * für dieses Rezept, wird sie fortgesetzt, mit ihrem Stand. In beiden
 * Fällen ist sie danach die zuletzt geänderte, die die Waage zeigt.
 * Ob es das Rezept gibt, prüft der Aufrufer. `portionen` gilt nur für
 * eine neue Sitzung.
 */
export function geraet_beginnen(rezeptId: string, portionen: number | null = null, jetzt = Date.now()): Kochstand {
	aufraeumen(jetzt);
	let s = sitzungen.get(rezeptId);
	if (!s) {
		s = { id: crypto.randomUUID(), rezeptId, version: 1, portionen, essen: null, seite: 0, haken: [], timer: [], geraete: new Map(), leute: new Set(), uebernommen: new Map(), zuletzt: jetzt, geaendert: jetzt, waage: true };
		sitzungen.set(rezeptId, s);
	}
	s.waage = true;
	s.zuletzt = jetzt;
	s.geaendert = jetzt;
	melden('kochen');
	return nach_aussen(s, jetzt);
}

/**
 * Die Sitzung dieses Rezepts für alle beenden, von einem Gerät ohne
 * Person (der Waage). Wie `beenden` am Telefon: Offene Kochmodi erfahren
 * beim nächsten Abgleich, dass `name` beendet hat. Gemerkt, dass gekocht
 * wurde, wird nicht; das tut nur die Seite des Telefons. Gibt false
 * zurück, wenn für das Rezept keine Sitzung läuft.
 */
export function geraet_beenden(rezeptId: string, name: string, jetzt = Date.now()): boolean {
	aufraeumen(jetzt);
	const s = sitzungen.get(rezeptId);
	if (!s) return false;
	beendete.set(s.id, { name, wann: jetzt });
	sitzungen.delete(rezeptId);
	melden('kochen');
	wecker_stellen(jetzt);
	return true;
}

/** Die laufende Sitzung eines Rezepts, oder null. */
export function laufende_sitzung(rezeptId: string, jetzt = Date.now()): Kochstand | null {
	aufraeumen(jetzt);
	const s = sitzungen.get(rezeptId);
	return s ? nach_aussen(s, jetzt) : null;
}

/** Die zuletzt geänderte Sitzung, für die Waage. null, wenn niemand kocht. */
export function neueste_sitzung(jetzt = Date.now()): { rezeptId: string; stand: Kochstand } | null {
	aufraeumen(jetzt);
	let neueste: Sitzung | null = null;
	for (const s of sitzungen.values()) if (!neueste || s.geaendert > neueste.geaendert) neueste = s;
	return neueste ? { rezeptId: neueste.rezeptId, stand: nach_aussen(neueste, jetzt) } : null;
}

/** Was gerade gekocht wird, für die Kacheln unter Heute. */
export async function wird_gekocht(jetzt = Date.now()) {
	aufraeumen(jetzt);
	const kacheln = await Promise.all(
		[...sitzungen.values()].map(async (s) => {
			const r = await rezept_entfalten(s.rezeptId, s.portionen);
			// Inzwischen gelöscht: Dann gibt es auch nichts mitzukochen.
			if (!r) return null;
			const h = r.schritte;
			const nr = s.seite - seitenversatz(r);
			return {
				rezeptId: s.rezeptId,
				titel: r.titel,
				namen: [...new Set(s.geraete.values())],
				schritt: h.length > 0 && nr >= 0 ? Math.min(nr, h.length - 1) + 1 : 0,
				schritte: h.length,
				text: h.length > 0 && nr >= 0 ? h[Math.min(nr, h.length - 1)].text : null,
				timer: nach_aussen(s, jetzt)
					.timer.filter((t) => t.laeuft)
					.map((t) => ({ id: t.id, rest_ms: t.rest_ms }))
					.sort((a, b) => a.rest_ms - b.rest_ms)
			};
		})
	);
	return kacheln.filter((k) => k !== null);
}

/** Stoppt den laufenden Kochtimer-Wecker beim Herunterfahren. */
export function kochen_stoppen() {
	clearTimeout(wecker);
	wecker = undefined;
}

/** Nur für die Tests. */
export function alles_vergessen() {
	kochen_stoppen();
	sitzungen.clear();
	beendete.clear();
}
