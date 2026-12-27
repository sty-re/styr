/**
 * Mitkochen (2026-12-14): der gemeinsame Stand des Kochmodus.
 *
 * Wer „Kochen“ antippt, legt je Rezept **eine** Sitzung an; jedes weitere
 * Gerät mit demselben Rezept steigt in sie ein. Gemeinsam sind die Seite,
 * die abgehakten Zutaten und die Timer. Nach jeder Änderung meldet der
 * Live-Kanal `kochen`, die Geräte holen sich den Stand dann ab (wie überall
 * nur das Signal, nie der Inhalt, lib/server/live.ts).
 *
 * Geführt wird sie im Speicher des einen Prozesses. Seit 2026-12-27 steht
 * eine Kopie in `kochsitzung`, gebündelt geschrieben und nur beim Start
 * gelesen: Ein Timer soll auch klingeln, wenn Styr neu startet, während alle
 * Handys gesperrt daneben liegen. Kennt der Server eine Sitzung nicht mehr,
 * legt das erste Gerät, das sich meldet, sie mit seinem eigenen Stand an.
 *
 * Änderungen kommen als einzelne Handlung („Seite 4“, „Timer an“), nicht
 * als ganzer Stand: Blättert einer, während der andere einen Timer
 * startet, gilt beides. Auch nach einer Lücke im Netz kommen sie einzeln
 * nach. Nur beim Blättern gilt, wer hinsah: Hat inzwischen jemand anderes
 * geblättert, wirft ein Tipp auf die Seite von vorhin niemanden zurück
 * (`gesehen`). Geräte mit einer älteren Seite schicken nach einer Lücke noch
 * den ganzen Stand, er gilt nur, wenn sich sonst nichts geändert hat.
 *
 * Seiten zählen nach dem Rezept, wie es jetzt ist (`Ordnung`). Ändert es
 * jemand währenddessen, bleiben alle bei ihrem Schritt, und an `fassung`
 * sehen die Geräte, dass sie es neu laden müssen.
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
 *
 * Seit 2026-12-27 gibt jedes Gerät alle 60 s ein Lebenszeichen. Wer drei
 * Minuten schweigt, zählt nicht mehr mit: Beendet das iPhone die App, sagt
 * niemand Bescheid, und „auf 2 Geräten“ stünde noch zwei Stunden da.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from './db';
import { benutzer, kochsitzung, rezept } from './db/schema';
import { seitenversatz } from '#lib/kochseiten';
import type { Koch, Kochstand, KochTimer } from '#lib/mitkochen';
import { ist_uuid } from '#lib/uuid';
import { rezept_entfalten } from './rezept_entfalten';
import { ereignis_melden, melden } from './live';
import { an_benutzer } from './push';
import { fuers_log } from './log';

/** `gemeldet`: Er klingelt nicht noch einmal. `klingelt`: Die Mitteilung ist noch nicht bei allen. */
type Timer = { id: string; schritt: string; sekunden: number; ende: number | null; rest_ms: number; gemeldet: boolean; klingelt?: boolean };
/** Wonach die Seiten zählen: welche Fassung des Rezepts, und welche Schritte sie hat. */
export type Ordnung = { fassung: string; versatz: number; schritte: string[] };
type Sitzung = {
	id: string;
	rezeptId: string;
	version: number;
	/** Für so viele wird gekocht. null: wie im Rezept. */
	portionen: number | null;
	/** Wann gegessen wird. null: niemand hat eine Zeit gewählt. */
	essen: number | null;
	seite: number;
	/** Der Schritt auf dieser Seite. null: die Zutaten, oder unbekannt. */
	schritt: string | null;
	/** Bei welcher `version` zuletzt jemand geblättert hat, und welches Gerät. */
	geblaettert: number;
	blaetterer: string | null;
	ordnung: Ordnung | null;
	haken: string[];
	timer: Timer[];
	/** Auch die, die gerade schweigen (`aktive()`). */
	geraete: Map<string, { name: string; zuletzt: number; /** Wann es zuletzt selbst etwas getan hat, statt sich nur zu melden. */ gehandelt?: number }>;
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
/** Wer so lange schweigt, zählt nicht mehr mit. Ein Gerät meldet sich alle 60 s (lib/mitkochen.ts). */
const SCHWEIGT_MS = 3 * MINUTE;
/** So lang darf ein Timer sein: so lang wie ein Schritt im Rezept. */
export const TIMER_HOECHSTENS_S = 30 * 86_400;

const sitzungen = new Map<string, Sitzung>();
/** Beendete Sitzungen: Wer gerade kein Netz hatte, erfährt es beim Zurückkommen. */
const beendete = new Map<string, { name: string; wann: number }>();

const aktive = (s: Sitzung, jetzt: number) => [...s.geraete.values()].filter((g) => jetzt - g.zuletzt < SCHWEIGT_MS);
const laeuft = (t: Timer, jetzt: number) => t.ende !== null && t.ende > jetzt;

function aufraeumen(jetzt: number) {
	for (const [id, s] of sitzungen) {
		const bis = Math.max(s.zuletzt, ...s.timer.map((t) => t.ende ?? 0));
		if (jetzt > bis + (s.geraete.size > 0 || s.waage ? FRIST : FRIST_LEER)) {
			sitzungen.delete(id);
			merken(id);
		}
	}
	for (const [id, b] of beendete) if (jetzt > b.wann + BEENDET_MERKEN) beendete.delete(id);
}

const nach_aussen = (s: Sitzung, jetzt: number): Kochstand => ({
	sitzung: s.id,
	version: s.version,
	portionen: s.portionen,
	essen_ms: s.essen === null ? null : s.essen - jetzt,
	seite: s.seite,
	schritt: s.schritt,
	fassung: s.ordnung?.fassung ?? null,
	haken: [...s.haken],
	timer: s.timer.map(({ ende, rest_ms, gemeldet: _, klingelt: __, ...t }) => ({
		...t,
		laeuft: ende !== null,
		rest_ms: ende !== null ? Math.max(0, ende - jetzt) : rest_ms
	})),
	geraete: aktive(s, jetzt).length,
	uebernommen: Object.fromEntries(s.uebernommen)
});

const neue_sitzung = (rezeptId: string, jetzt: number): Sitzung => ({
	id: crypto.randomUUID(),
	rezeptId,
	version: 1,
	portionen: null,
	essen: null,
	seite: 0,
	schritt: null,
	geblaettert: 0,
	blaetterer: null,
	ordnung: null,
	haken: [],
	timer: [],
	geraete: new Map(),
	leute: new Set(),
	uebernommen: new Map(),
	zuletzt: jetzt,
	geaendert: jetzt,
	waage: false
});

/** Nach jeder Änderung: für die anderen Geräte und für den nächsten Start. */
function geaendert_melden(rezeptId: string) {
	merken(rezeptId);
	melden('kochen');
}

/* --- Seiten --------------------------------------------------------- */
/**
 * Woran man sieht, dass sich ein Rezept geändert hat, samt allem, was darin
 * steckt: Mit einer anderen Béchamel ist auch die Lasagne eine andere.
 */
export async function rezept_fassung(rezeptId: string): Promise<string> {
	const [r] = await db
		.select({
			fassung: sql<string | null>`(
				with recursive darin(id) as (
					select ${rezeptId}::uuid
					union
					select s.unterrezept_id from rezept_schritt s join darin d on s.rezept_id = d.id where s.unterrezept_id is not null
				)
				select md5(string_agg(x.id::text || ':' || x.version, ',' order by x.id)) from darin join rezept x on x.id = darin.id
			)`
		})
		.from(rezept)
		.where(eq(rezept.id, rezeptId));
	return r?.fassung ?? '';
}

/** Für `nachricht()`. Das ganze Rezept wird nur gelesen, wenn es neu oder geändert ist. */
export async function ordnung_lesen(rezeptId: string): Promise<Ordnung | null> {
	// Erst die Fassung: Ändert es jemand dazwischen, fällt das beim nächsten Mal auf.
	const fassung = await rezept_fassung(rezeptId);
	const bekannt = sitzungen.get(rezeptId)?.ordnung;
	if (bekannt?.fassung === fassung) return bekannt;
	const r = await rezept_entfalten(rezeptId);
	return r && { fassung, versatz: seitenversatz(r), schritte: r.schritte.map((s) => s.id) };
}

/** Der Schritt zählt mehr als die Nummer: Wer sie nennt, hat vielleicht noch das Rezept von vorhin vor sich. */
function seite_stellen(s: Sitzung, seite: number, schritt: string | null) {
	const o = s.ordnung;
	const i = o && schritt ? o.schritte.indexOf(schritt) : -1;
	s.seite = !o ? seite : i >= 0 ? o.versatz + i : Math.min(seite, o.versatz + Math.max(o.schritte.length, 1) - 1);
	s.schritt = o ? (o.schritte[s.seite - o.versatz] ?? null) : schritt;
}

/** Ist das Rezept inzwischen ein anderes, bleiben alle bei ihrem Schritt, auch wenn er jetzt woanders steht. */
function ordnen(s: Sitzung, o: Ordnung) {
	if (s.ordnung?.fassung === o.fassung) return;
	const war = { ordnung: s.ordnung, seite: s.seite };
	s.ordnung = o;
	seite_stellen(s, s.seite, s.schritt);
	if (!war.ordnung && war.seite === s.seite) return;
	s.version++;
	geaendert_melden(s.rezeptId);
}

/**
 * Galt der Tipp einer Seite, von der inzwischen jemand anderes weitergeblättert
 * hat? `gesehen` ist die Version, die das Gerät da vor sich hatte, null, wenn
 * noch keine. Ältere Seiten nennen keine, dann gilt der Tipp.
 */
const ueberholt = (s: Sitzung, n: Record<string, unknown>) =>
	n.gesehen !== undefined && s.blaetterer !== n.geraet && s.geblaettert > (typeof n.gesehen === 'number' ? n.gesehen : -1);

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
	if (!ganz(t.sekunden, TIMER_HOECHSTENS_S) || t.sekunden === 0) return null;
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
 * Nimmt der Push-Dienst nichts an, oder ist die Datenbank gerade weg: nach
 * dieser Zeit noch einmal. Nach gut sieben Minuten steht ohnehin jemand am
 * Ofen. Millisekunden, kürzer nur in den Tests.
 */
export const NOCHMAL = { melden: [3000, 10_000, 30_000, 60_000, 120_000, 240_000] };

/** `wem`: wen die Mitteilung noch nicht erreicht hat, null, solange das niemand nachgesehen hat. */
type Klingeln = { s: Sitzung; t: Timer; wem: string[] | null; versuch: number; ereignis: boolean };

/**
 * Meldet alle Timer, die seit dem letzten Blick abgelaufen sind. Der
 * Vermerk steht vor dem Versand, damit keiner zweimal klingelt. In der
 * Datenbank steht er erst danach: Startet Styr mittendrin neu, klingelt er
 * eher noch einmal als gar nicht.
 */
export async function timer_melden(jetzt = Date.now(), senden: typeof an_benutzer = an_benutzer): Promise<void> {
	const faellig: Klingeln[] = [];
	for (const s of sitzungen.values())
		for (const t of s.timer)
			if (!t.gemeldet && t.ende !== null && t.ende <= jetzt) {
				t.gemeldet = t.klingelt = true;
				faellig.push({ s, t, wem: null, versuch: 0, ereignis: false });
			}
	// Alle zugleich, und jeder für sich: Scheitert einer, klingeln die anderen trotzdem.
	await Promise.all(faellig.map((k) => klingeln(k, senden)));
}

async function klingeln(k: Klingeln, senden: typeof an_benutzer): Promise<void> {
	try {
		await einen_melden(k, senden);
	} catch (e) {
		console.error('[kochen]', fuers_log(e));
	}
	const warten = k.wem?.length === 0 ? undefined : NOCHMAL.melden[k.versuch++];
	if (warten !== undefined) {
		const uhr = setTimeout(() => {
			// Tippt ihn jemand weg oder stellt ihn neu, braucht es die alte Mitteilung nicht mehr, auch wenn er schon wieder um ist.
			const noch = sitzungen.get(k.s.rezeptId)?.timer.find((t) => t.id === k.t.id);
			if (noch?.gemeldet && noch.ende !== null && Math.abs(noch.ende - k.t.ende!) < 2 * NACHLAUF_MS) void klingeln(k, senden);
		}, warten);
		uhr.unref?.();
		return;
	}
	k.t.klingelt = false;
	merken(k.s.rezeptId);
}

async function einen_melden(k: Klingeln, senden: typeof an_benutzer): Promise<void> {
	const { s, t } = k;
	// Gibt es das Rezept nicht mehr, ist die Zeit trotzdem um.
	const r = await rezept_entfalten(s.rezeptId, s.portionen);
	const i = r?.schritte.findIndex((x) => x.id === t.schritt) ?? -1;
	const text = r?.schritte[i]?.text ?? null;
	if (!k.ereignis) {
		k.ereignis = true;
		ereignis_melden({
			art: 'kochtimer_abgelaufen',
			daten: {
				rezept_id: s.rezeptId,
				rezept_titel: r?.titel ?? '',
				timer_id: t.id,
				schritt: i >= 0 ? i + 1 : null,
				text
			}
		});
	}
	k.wem ??=
		s.leute.size === 0
			? []
			: (
					await db
						.select({ id: benutzer.id })
						.from(benutzer)
						.where(and(eq(benutzer.meldenTimer, true), inArray(benutzer.id, [...s.leute])))
				).map((b) => b.id);
	if (k.wem.length === 0) return;
	const mitteilung = {
		titel: r ? `Zeit ist um: ${r.titel}` : 'Zeit ist um',
		text: text === null ? undefined : `Schritt ${i + 1}: ${text}`,
		pfad: r ? `/rezepte/${s.rezeptId}?kochen=1` : '/heute',
		marke: `styr-timer-${s.rezeptId}-${t.id}`
	};
	// Null Geräte haben sie angenommen, obwohl es welche gibt: Diese Person ist noch nicht erreicht. `null` heißt, sie hat keins.
	const n = await Promise.all(k.wem.map((id) => senden(id, mitteilung, { eilig: true }).catch((e) => (console.error('[kochen]', fuers_log(e)), 0))));
	k.wem = k.wem.filter((_, j) => n[j] === 0);
	console.log(`[kochen] Timer um, Mitteilung an ${n.reduce<number>((a, b) => a + (b ?? 0), 0)} Gerät(e)${k.wem.length > 0 ? `, ${k.wem.length} nicht erreicht` : ''}.`);
}

/** Länger wartet `setTimeout` nicht, es feuerte sofort. Ist dann nichts um, stellt er sich neu. */
const WECKER_HOECHSTENS_MS = 2 ** 31 - 1;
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
		Math.min(Math.max(0, Math.min(...enden) - jetzt) + 50, WECKER_HOECHSTENS_MS)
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
	jetzt = Date.now(),
	/** Aus `ordnung_lesen()`. Ohne gilt die Seitenzahl, wie sie kommt. */
	ordnung: Ordnung | null = null
): Antwort | null {
	const antwort = verarbeiten(rezeptId, wer, n, jetzt, ordnung);
	wecker_stellen(jetzt);
	return antwort;
}

/**
 * Das Kochen ist für alle zu Ende. Der Ofen weiß davon nichts: Laufende Timer
 * bleiben, mit allen, die mitgekocht haben, in einer neuen Sitzung, die
 * wieder vorn beginnt.
 */
function beenden(s: Sitzung, name: string, jetzt: number) {
	beendete.set(s.id, { name, wann: jetzt });
	const timer = s.timer.filter((t) => laeuft(t, jetzt));
	if (timer.length === 0) sitzungen.delete(s.rezeptId);
	else sitzungen.set(s.rezeptId, { ...neue_sitzung(s.rezeptId, jetzt), portionen: s.portionen, ordnung: s.ordnung, timer, leute: s.leute });
	geaendert_melden(s.rezeptId);
}

/** So lange darf ein „Fertig“ unterwegs sein, ohne dass es als nachgeholt gilt. Kürzer, als der Browser bis zum zweiten Versuch wartet (`NOCHMAL_MS` in lib/mitkochen.ts). */
const GLEICH_MS = 3000;
/** Kam das „Fertig“ erst nach einer Netzlücke an, und jemand anderes hat seitdem weitergekocht? Dann gilt es nur für das Gerät, das es schickt. */
function andere_kochen_weiter(s: Sitzung, n: Record<string, unknown>, jetzt: number): boolean {
	const alt = typeof n.seit_ms === 'number' ? n.seit_ms : 0;
	return alt > GLEICH_MS && [...s.geraete].some(([id, g]) => id !== n.geraet && (g.gehandelt ?? 0) > jetzt - alt);
}

function verarbeiten(rezeptId: string, wer: Koch, n: Record<string, unknown>, jetzt: number, ordnung: Ordnung | null): Antwort | null {
	if (!kurz(n.geraet)) return null;
	const geraet = n.geraet;
	const name = wer.name;
	aufraeumen(jetzt);

	const beendet = kurz(n.sitzung) ? beendete.get(n.sitzung) : undefined;
	if (beendet) return { stand: null, beendet: beendet.name };

	/** Dieses Gerät ist da. Sagt, ob die anderen es noch nicht wussten. */
	const dabei = (x: Sitzung) => {
		const schwieg = jetzt - (x.geraete.get(geraet)?.zuletzt ?? -Infinity) >= SCHWEIGT_MS;
		x.geraete.set(geraet, { ...x.geraete.get(geraet), name, zuletzt: jetzt });
		x.leute.add(wer.id);
		return schwieg;
	};

	let s = sitzungen.get(rezeptId);
	if (s && ordnung) ordnen(s, ordnung);

	if (n.art === 'abgleichen') {
		const eigener = (x: Sitzung) => {
			x.haken = haken_lesen(n.haken);
			x.timer = timerliste(n.timer, jetzt, x.timer);
			x.essen = essen_lesen(n.essen_ms, jetzt);
			seite_stellen(x, seite_lesen(n.seite) ?? 0, schritt_lesen(n.schritt));
			x.geblaettert = x.version;
			x.blaetterer = geraet;
		};
		const eigene_schritte = (x: Sitzung) => {
			for (const schritt of [...x.uebernommen.keys()]) nehmen(x, schritt, wer, false);
			for (const m of Array.isArray(n.meine) ? n.meine.slice(0, 200) : []) {
				const schritt = schritt_lesen(m);
				if (schritt) nehmen(x, schritt, wer, true);
			}
		};
		let neu = false;
		if (!s) {
			s = { ...neue_sitzung(rezeptId, jetzt), portionen: portionen_lesen(n.portionen), ordnung };
			eigener(s);
			eigene_schritte(s);
			sitzungen.set(rezeptId, s);
			neu = true;
		} else if (n.geaendert === true && n.sitzung === s.id && n.version === s.version) {
			s.version++;
			eigener(s);
			eigene_schritte(s);
			s.geaendert = jetzt;
			neu = true;
		}
		if (dabei(s)) neu = true;
		s.zuletzt = jetzt;
		if (neu) geaendert_melden(rezeptId);
		return { stand: nach_aussen(s, jetzt) };
	}

	if (!s || s.id !== n.sitzung) return { stand: null };

	if (n.art === 'gehen' || (n.art === 'beenden' && andere_kochen_weiter(s, n, jetzt))) {
		if (!s.geraete.delete(geraet)) return { stand: null };
		// Läuft noch ein Timer, bleibt die Kachel unter Heute stehen. Und liegt noch ein Handy gesperrt daneben, kocht dort jemand weiter.
		if (s.geraete.size === 0 && !s.waage && !s.timer.some((t) => laeuft(t, jetzt))) sitzungen.delete(rezeptId);
		geaendert_melden(rezeptId);
		return { stand: null };
	}
	if (n.art === 'beenden') {
		beenden(s, name, jetzt);
		return { stand: null };
	}

	if (n.art === 'seite') {
		const seite = seite_lesen(n.seite);
		if (seite === null) return null;
		if (ueberholt(s, n)) {
			if (dabei(s)) geaendert_melden(rezeptId);
			s.zuletzt = jetzt;
			return { stand: nach_aussen(s, jetzt) };
		}
		seite_stellen(s, seite, schritt_lesen(n.schritt));
		s.geblaettert = s.version + 1;
		s.blaetterer = geraet;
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

	dabei(s);
	s.geraete.get(geraet)!.gehandelt = jetzt;
	s.version++;
	s.zuletzt = jetzt;
	s.geaendert = jetzt;
	geaendert_melden(rezeptId);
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
		seite_stellen(s, seite, null);
		s.geblaettert = s.version + 1;
		s.blaetterer = null;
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
	geaendert_melden(rezeptId);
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
		s = { ...neue_sitzung(rezeptId, jetzt), portionen, geblaettert: 1 };
		sitzungen.set(rezeptId, s);
	}
	s.waage = true;
	s.zuletzt = jetzt;
	s.geaendert = jetzt;
	geaendert_melden(rezeptId);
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
	beenden(s, name, jetzt);
	wecker_stellen(jetzt);
	return true;
}

/** Die laufende Sitzung eines Rezepts, oder null. */
export function laufende_sitzung(rezeptId: string, jetzt = Date.now()): Kochstand | null {
	aufraeumen(jetzt);
	const s = sitzungen.get(rezeptId);
	return s ? nach_aussen(s, jetzt) : null;
}

/** Die zuletzt geänderte Sitzung, für die Waage. null, wenn niemand kocht: Läuft nach „Fertig“ nur noch die Uhr, zählt das nicht, sonst stünde das Rezept gleich wieder da. */
export function neueste_sitzung(jetzt = Date.now()): { rezeptId: string; stand: Kochstand } | null {
	aufraeumen(jetzt);
	let neueste: Sitzung | null = null;
	for (const s of sitzungen.values()) if ((s.geraete.size > 0 || s.waage) && (!neueste || s.geaendert > neueste.geaendert)) neueste = s;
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
			// Ist niemand mehr dabei, zählt der Schritt, dessen Uhr noch läuft.
			const [uhr] = s.geraete.size > 0 ? [] : s.timer.filter((t) => t.ende !== null).sort((a, b) => a.ende! - b.ende!);
			const nr = uhr ? h.findIndex((x) => x.id === uhr.schritt) : s.seite - seitenversatz(r);
			// Liegen alle Handys gesperrt daneben, kochen die Leute trotzdem noch.
			const da = aktive(s, jetzt);
			return {
				rezeptId: s.rezeptId,
				titel: r.titel,
				namen: [...new Set((da.length > 0 ? da : [...s.geraete.values()]).map((g) => g.name))],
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

/* --- Über einen Neustart hinweg ------------------------------------- */
/** Mehrere Handlungen kurz hintereinander sind ein Schreiben. */
const BUENDELN_MS = 300;
const NOCHMAL_SCHREIBEN_MS = 10_000;
/** So lange nach seinem Ende meldet sich ein Timer noch, der während eines Neustarts ablief. */
const NACHMELDEN_MS = 10 * MINUTE;

const zu_schreiben = new Set<string>();
let schreibuhr: ReturnType<typeof setTimeout> | undefined;
let schreibt: Promise<void> = Promise.resolve();

function merken(rezeptId: string, in_ms = BUENDELN_MS) {
	zu_schreiben.add(rezeptId);
	if (schreibuhr) return;
	schreibuhr = setTimeout(() => void kochen_sichern(), in_ms);
	schreibuhr.unref?.();
}

/** Schreibt, was sich geändert hat, beim Herunterfahren gleich. Wirft nie: Gekocht wird auch ohne Datenbank weiter. */
export function kochen_sichern(): Promise<void> {
	clearTimeout(schreibuhr);
	schreibuhr = undefined;
	schreibt = schreibt.then(async () => {
		const ids = [...zu_schreiben];
		zu_schreiben.clear();
		if (ids.length === 0) return;
		try {
			const weg = ids.filter((id) => !sitzungen.has(id));
			if (weg.length > 0) await db.delete(kochsitzung).where(inArray(kochsitzung.rezeptId, weg));
			// Inzwischen gelöschte Rezepte haben keine Zeile mehr, an der die Sitzung hängen könnte.
			const da = await db.select({ id: rezept.id }).from(rezept).where(inArray(rezept.id, ids));
			for (const { id } of da) {
				const s = sitzungen.get(id);
				if (!s) continue;
				const zeile = {
					stand: {
						...s,
						ordnung: null,
						// Noch nicht bei allen angekommen? Dann klingelt er nach einem Neustart noch einmal.
						timer: s.timer.map(({ klingelt, ...t }) => ({ ...t, gemeldet: t.gemeldet && !klingelt })),
						geraete: [...s.geraete],
						leute: [...s.leute],
						uebernommen: [...s.uebernommen]
					},
					geaendertAm: new Date()
				};
				await db.insert(kochsitzung).values({ rezeptId: id, ...zeile }).onConflictDoUpdate({ target: kochsitzung.rezeptId, set: zeile });
			}
		} catch (e) {
			console.error('[kochen] Sichern ging nicht:', fuers_log(e));
			for (const id of ids) merken(id, NOCHMAL_SCHREIBEN_MS);
		}
	});
	return schreibt;
}

/** Eine gespeicherte Sitzung, auch von einer anderen Fassung von Styr. null: unbrauchbar. */
function sitzung_lesen(rezeptId: string, roh: unknown, jetzt: number): Sitzung | null {
	const x = roh as Partial<Record<keyof Sitzung, unknown>> | null;
	if (!x || typeof x !== 'object' || !kurz(x.id)) return null;
	const zahl = (w: unknown, sonst: number) => (typeof w === 'number' && Number.isFinite(w) ? w : sonst);
	const liste = (w: unknown): any[] => (Array.isArray(w) ? w.filter((y) => y !== null && y !== undefined) : []);
	const version = zahl(x.version, 1);
	const zuletzt = zahl(x.zuletzt, 0);
	return {
		...neue_sitzung(rezeptId, zuletzt),
		id: x.id,
		version,
		portionen: portionen_lesen(x.portionen),
		essen: typeof x.essen === 'number' ? x.essen : null,
		seite: seite_lesen(x.seite) ?? 0,
		schritt: schritt_lesen(x.schritt),
		geblaettert: zahl(x.geblaettert, version),
		blaetterer: kurz(x.blaetterer) ? x.blaetterer : null,
		haken: haken_lesen(x.haken),
		timer: liste(x.timer).flatMap((t): Timer[] => {
			if (!kurz(t.id) || !schritt_lesen(t.schritt) || !ganz(t.sekunden, TIMER_HOECHSTENS_S)) return [];
			const ende = typeof t.ende === 'number' ? t.ende : null;
			// Lief er ab, als Styr gerade weg war, klingelt er noch. Nach einer Weile weiß es ohnehin jeder.
			return [{ id: t.id, schritt: t.schritt, sekunden: t.sekunden, ende, rest_ms: zahl(t.rest_ms, 0), gemeldet: t.gemeldet === true || (ende !== null && ende < jetzt - NACHMELDEN_MS) }];
		}),
		geraete: new Map(liste(x.geraete).filter((g) => kurz(g[0]) && kurz(g[1]?.name)).map((g) => [g[0], { name: g[1].name, zuletzt: zahl(g[1].zuletzt, 0) }])),
		leute: new Set(liste(x.leute).filter(kurz)),
		uebernommen: new Map(liste(x.uebernommen).filter((u) => schritt_lesen(u[0]) && Array.isArray(u[1]))),
		geaendert: zahl(x.geaendert, zuletzt),
		waage: x.waage === true
	};
}

/** Beim Start, bevor jemand anfragt. Wirft nie: Ohne Kochstand geht Styr trotzdem an. */
export async function kochen_laden(jetzt = Date.now()): Promise<void> {
	try {
		for (const z of await db.select().from(kochsitzung)) {
			const s = sitzung_lesen(z.rezeptId, z.stand, jetzt);
			if (s) sitzungen.set(z.rezeptId, s);
			else merken(z.rezeptId);
		}
		aufraeumen(jetzt);
		wecker_stellen(jetzt);
	} catch (e) {
		console.error('[kochen] Laden ging nicht:', fuers_log(e));
	}
}

/** Stoppt den laufenden Kochtimer-Wecker beim Herunterfahren. */
export function kochen_stoppen() {
	clearTimeout(wecker);
	wecker = undefined;
}

/** Nur für die Tests. */
export function alles_vergessen() {
	kochen_stoppen();
	clearTimeout(schreibuhr);
	schreibuhr = undefined;
	zu_schreiben.clear();
	sitzungen.clear();
	beendete.clear();
}
