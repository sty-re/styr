/**
 * Beim Kochen aufnehmen (2026-12-23): Jemand kocht nach Gefühl, und am
 * Ende steht ein Rezept da. Hier steht, was eine Handlung am
 * Rezeptdokument und an der laufenden Aufnahme ändert, ohne Datenbank und
 * ohne Uhr. Der Server (lib/server/aufnahme.ts) und das Telefon
 * (lib/aufnahme.svelte.ts) wenden dieselbe Funktion an: So zeigt das
 * Telefon ohne Netz schon, was der Server später daraus macht.
 *
 * - Was vor dem Verb gewogen wird, sammelt sich in einem Schritt, der noch
 *   nicht läuft. Das Verb gibt ihm den Satz und startet die Uhr.
 * - Zutaten während eines Schritts gehören zu ihm. Läuft er allein
 *   (köcheln), beginnt mit der nächsten Zutat oder dem nächsten Verb ein
 *   Schritt daneben, außer jemand sagt „dazu“.
 * - Solange niemand den Satz geändert hat, wächst er mit den Zutaten mit,
 *   wie im Editor (`verb_des_satzes()`).
 * - Neue Einträge bekommen ihre Id aus der Id der Handlung, auf dem
 *   Telefon also dieselbe wie auf dem Server.
 * - Beim Nachkochen steht das Rezept schon da: Gewogenes und gestoppte
 *   Zeiten stehen nur in `gemessen` und `dauer_gemessen_s`, die Werte des
 *   Rezepts bleiben. Eine Zeit, die jemand einträgt, geht der Uhr vor.
 * - Was erst nach dem Beenden ankommt, weil ein Gerät kein Netz hatte,
 *   gehört trotzdem dazu.
 */
import { falten, name_aufraeumen } from './eingabe';
import { geaendertes_bestaetigen } from './fraglich';
import { gleiche_einheit, menge_zeigen } from './menge';
import { menge_glaetten, OHNE_ZEIT_S, zeit_glaetten } from './glaetten';
import {
	alle_zutaten,
	HOECHSTENS,
	neuer_schritt,
	neue_zutat,
	vorgaenger,
	type Rezeptdokument,
	type Rezeptschritt,
	type Zutatzeile
} from './rezept_dokument';
import { angaben_aus_text, dauer_text, schritt_details } from './schritt_details';
import { schritt_entfernen } from './rezept_bearbeiten';
import { ablauf_ableiten, eigenes_verb, kurz_text, kurz_verb, satz_bauen, verb_des_satzes, verb_finden, type Verb } from './verben';

export type Art = 'neu' | 'nachkochen';
export type Lauf = { schritt: string; beginn: number };
export type Aufnahmelage = {
	art: Art;
	phase: 'laeuft' | 'durchsehen';
	/** Woran gerade gearbeitet wird. `beginn` null: hat schon Zutaten, aber noch kein Verb. */
	jetzt: { schritt: string; beginn: number | null } | null;
	/** Was allein weiterläuft. */
	nebenbei: Lauf[];
	/** Die zuletzt eingetragene Zutat. */
	zuletzt: string | null;
	/** Mit jeder gewogenen Zutat hat die Waage um `g` neu auf null zu gehen, Rückgängig nimmt es mit negativem `g` zurück. */
	tara: { nr: number; g: number };
	/** Nachkochen: Id in der Aufnahme → Id im Rezept. */
	herkunft: Record<string, string>;
	/** Nachkochen: Schritte, deren Zeit jemand eingetragen hat. Dort zählt die Uhr nicht. */
	von_hand?: string[];
	/** Begonnen in einem Entwurf, in dem schon etwas stand. Der gehört nicht der Aufnahme. */
	aus_entwurf?: boolean;
	/** Nummer der Null → die Zutat, in die das Gewicht dazu ging. */
	gewogen?: Record<string, string>;
	/** Zutat und Schritt eines Gewichts, das schon eingetragen war → wo es wirklich steht (`doppeltes_gewicht()`). `g`: das Gewicht. */
	statt?: Record<string, { id: string; g?: number }>;
};
export type Aufnahme = { dokument: Rezeptdokument; lage: Aufnahmelage };

/** Wohin eine Zutat kommt. Ohne beides: in den Schritt, an dem gearbeitet wird. */
type Wohin = { schritt?: string; dazu?: boolean };
export type Handlung =
	/** `tara_nr`: die Nummer aus dem Stand, auf den sich das Gewicht bezieht. Passt sie nicht mehr, hat es schon jemand eingetragen. */
	| ({ art: 'wiegen'; g: number; name?: string; tara_nr?: number } & Wohin)
	| ({ art: 'zutat_dazu'; name?: string; menge?: number | null; einheit?: string | null } & Wohin)
	| { art: 'benennen' | 'umbenennen'; zutat: string; name: string }
	| { art: 'menge_aendern'; zutat: string; menge: number | null; einheit: string | null }
	| { art: 'zutat_weg'; zutat: string }
	/** Mit `schritt`: das Verb dieses Schritts ist ein anderes, die Uhr läuft weiter. */
	/** `zu`: der Schritt, der auf diesem Gerät auf sein Verb wartete. */
	| { art: 'verb'; verb: string; schritt?: string; zu?: string }
	/**
	 * Gesagt statt angetippt: ein Satz oder ein Verb, mit den Zutaten und der
	 * Zeit, die darin vorkamen. Beginnt einen Schritt wie `verb`, auch mit
	 * `zu`. Mit `schritt` ist es der neue Satz dieses Schritts, der bis dahin
	 * `alt` hieß. Steht dort inzwischen etwas Eigenes, wird es ein neuer
	 * Schritt (`beschreibbar()`).
	 */
	| { art: 'satz'; text: string; schritt?: string; zu?: string; alt?: string; zutaten?: { name: string; menge: number | null; einheit: string | null }[]; sekunden?: number }
	| { art: 'text'; schritt: string; text: string }
	/** Mehrere Sätze auf einmal, nach „Sätze glätten“. Wer inzwischen einen anderen schrieb, behält ihn. */
	| { art: 'saetze'; saetze: { schritt: string; alt: string; neu: string }[] }
	| { art: 'zeit'; schritt: string; sekunden: number | null }
	/** Einen Schritt beginnen, der schon dasteht (Nachkochen). */
	| { art: 'schritt_beginnen'; schritt: string }
	| { art: 'schritt_fertig'; schritt?: string }
	| { art: 'schritt_weg'; schritt: string }
	| { art: 'foto'; bild: string | null; schritt?: string }
	| { art: 'beenden' }
	/** Durchsehen: eine Zeile oder alle, geglättet oder wie gemessen. */
	| { art: 'runden'; runden: boolean; eintrag?: string };
export type Handlungsart = Handlung['art'];

export const SCHON_EINGETRAGEN = 'Das ist schon eingetragen.';
/** Ein Satz für den Menschen: Das geht gerade nicht (mehr). */
export class AufnahmeFehler extends Error {}
const geht_nicht = (satz: string): never => {
	throw new AufnahmeFehler(satz);
};
/** Das Gewicht steht schon da. `danach` weiß, wo: Was sich auf diese Zutat und ihren Schritt bezieht, kommt dorthin. */
export class SchonEingetragen extends AufnahmeFehler {
	constructor(readonly danach: Aufnahme) {
		super(SCHON_EINGETRAGEN);
	}
}

export const neue_lage = (art: Art, herkunft: Record<string, string> = {}): Aufnahmelage => ({
	art,
	phase: 'laeuft',
	jetzt: null,
	nebenbei: [],
	zuletzt: null,
	tara: { nr: 0, g: 0 },
	herkunft
});

/* --- Ids -------------------------------------------------------------- */

/** Aus der Id der Handlung (uuid vom Telefon, 16 Hex-Zeichen von der Waage) die Id der neuen Zutat. */
export function zutat_id(handlung: string): string {
	const h = handlung.toLowerCase().replaceAll('-', '');
	if (h.length === 32) return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-4000-8000-${h.slice(12, 16)}00000000`;
}
/** Dieselbe, im letzten Zeichen anders: der neue Schritt. */
export function schritt_id(handlung: string): string {
	const z = zutat_id(handlung);
	return z.slice(0, -1) + (parseInt(z.at(-1)!, 16) ^ 1).toString(16);
}

/** Und wieder anders: die Zutaten aus einem gesprochenen Satz. */
function weitere_id(handlung: string, nr: number): string {
	const z = zutat_id(handlung);
	return z.slice(0, -4) + (parseInt(z.slice(-4), 16) ^ (nr << 4)).toString(16).padStart(4, '0');
}

/* --- Lesen ------------------------------------------------------------ */

/** Was in einem Schritt getan wird, kurz: das Verb, wenn Styr den Satz gebaut hat, sonst der Satz. */
export const schritt_name = (s: Pick<Rezeptschritt, 'text' | 'zutaten'> | undefined): string =>
	s ? (verb_des_satzes(s.text, namen(s))?.name ?? s.text.replace(/\.$/, '')) : '';
const namen = (s: Pick<Rezeptschritt, 'zutaten'>) => s.zutaten.map((z) => z.name);

/** Nach einer Änderung am Dokument, die nicht von hier kam: Schritte, die es nicht mehr gibt, haben keine Uhr. */
export function lage_richten(d: Rezeptdokument, l: Aufnahmelage): Aufnahmelage {
	const da = new Set(d.schritte.map((s) => s.id));
	return { ...l, jetzt: l.jetzt && da.has(l.jetzt.schritt) ? l.jetzt : null, nebenbei: l.nebenbei.filter((x) => da.has(x.schritt)) };
}

export const ohne_namen = (name: string) => name === '' || /^Zutat \d+$/.test(name);
export const naechster_name = (d: Rezeptdokument) =>
	`Zutat ${1 + Math.max(0, ...alle_zutaten(d).map((z) => Number(z.name.match(/^Zutat (\d+)$/)?.[1] ?? 0)))}`;
export const schritt_von = (d: Rezeptdokument, id: string | undefined): Rezeptschritt | undefined => d.schritte.find((s) => s.id === id);
const fertig = (s: Rezeptschritt) => s.dauer_gemessen_s !== null;
export const schritt_leer = (s: Rezeptschritt) => !s.text && s.zutaten.length === 0 && s.bildId === null && s.unterrezept === null;

/** Alles, was eine laufende Uhr hat, das Gegenwärtige zuerst. */
export const laeufe = (l: Aufnahmelage): Lauf[] => [...(l.jetzt?.beginn != null ? [l.jetzt as Lauf] : []), ...l.nebenbei.toReversed()];

/** Nachkochen: was gewogen oder gezählt noch fehlt, das Nächste zuerst. */
export function noch_offen({ dokument: d, lage }: Aufnahme): { id: string; name: string; g: number | null }[] {
	if (lage.art !== 'nachkochen') return [];
	const laufend = new Set(laeufe(lage).map((x) => x.schritt));
	const schritte = [...d.schritte].filter((s) => !fertig(s)).sort((a, b) => Number(laufend.has(b.id)) - Number(laufend.has(a.id)));
	return [...schritte.flatMap((s) => s.zutaten), ...d.zutaten]
		.filter((z) => z.gemessen === null && gramm(z.menge, z.einheit) !== null && lage.herkunft[z.id])
		.map((z) => ({ id: z.id, name: z.name, g: gramm(z.menge, z.einheit) }));
}

export const gramm = (menge: number | null, einheit: string | null) =>
	menge === null ? null : gleiche_einheit(einheit, 'g') ? menge : gleiche_einheit(einheit, 'kg') ? menge * 1000 : null;

/** Was hineinkam: beim Nachkochen das Gemessene, sonst die Menge, die dasteht. */
export const hineingekommen = (z: Pick<Zutatzeile, 'menge' | 'einheit' | 'gemessen'>): Pick<Zutatzeile, 'menge' | 'einheit'> =>
	z.gemessen === null ? { menge: z.menge, einheit: z.einheit } : { menge: z.gemessen, einheit: gramm(1, z.einheit) === null ? z.einheit : 'g' };

/** Ein Name, solange niemand einen vergeben hat: das Schwerste, was drin ist. */
export function titel_vorschlag(d: Rezeptdokument): string {
	const g = new Map<string, number>();
	for (const z of alle_zutaten(d)) if (!ohne_namen(z.name)) g.set(z.name, (g.get(z.name) ?? 0) + (gramm(z.menge, z.einheit) ?? 1));
	const namen = [...g].filter(([n]) => !/^(?:Wasser|Salz)$/i.test(n)).sort((a, b) => b[1] - a[1]).map(([n]) => n);
	return (namen.length > 1 ? `${namen[0]} mit ${namen[1]}` : (namen[0] ?? 'Neues Rezept')).slice(0, HOECHSTENS.titel);
}

/* --- Der Satz mit Mengen ---------------------------------------------- */

/** `zutat` null: Text. `zusatz`: Der Satz nennt sie nicht, sie steht dahinter. */
export type Satzteil = { text: string; zutat: string | null };

/** „500 g Hackfleisch anbraten.“ aus dem Satz ohne Mengen. Was der Satz nicht nennt, steht in `dazu`. */
export function satz_mit_mengen(s: Pick<Rezeptschritt, 'text' | 'zutaten'>): { teile: Satzteil[]; dazu: Satzteil[] } {
	const menge = (z: Zutatzeile) => menge_im_satz(hineingekommen(z));
	const teile: Satzteil[] = [];
	const genannt = new Set<string>();
	const { teile: roh } = schritt_details(s.text, s.zutaten.map((z) => ({ id: z.id, bezeichnung: z.name, menge: z.menge, einheit: z.einheit })));
	roh.forEach((t, i) => {
		// „Zutat 1“: Die Zahl gehört zum Namen, für schritt_details ist sie Text.
		const nr = t.text === 'Zutat' ? roh[i + 1]?.text.match(/^ \d+/)?.[0] : undefined;
		if (nr) {
			roh[i + 1] = { ...roh[i + 1], text: roh[i + 1].text.slice(nr.length) };
			t = { ...t, text: `Zutat${nr}` };
		}
		const passend = t.zutat ? s.zutaten.filter((z) => !genannt.has(z.id)) : [];
		const z =
			passend.find((x) => x.name === t.text) ??
			passend.find((x) => schritt_details(t.text, [{ id: x.id, bezeichnung: x.name, menge: null, einheit: null }]).zutaten.length > 0);
		if (z) {
			genannt.add(z.id);
			const m = menge(z);
			teile.push({ text: m ? `${m} ${t.text}` : t.text, zutat: z.id });
		} else if (t.text) teile.push({ text: t.text, zutat: null });
	});
	const dazu = s.zutaten.filter((z) => !genannt.has(z.id)).map((z) => ({ text: [menge(z), z.name || 'Ohne Namen'].filter(Boolean).join(' '), zutat: z.id }));
	return { teile, dazu };
}

/** „2“ statt „2 Stück“, wie man es sagt. */
export const menge_im_satz = (z: Pick<Zutatzeile, 'menge' | 'einheit'>) => menge_zeigen(z.menge, z.einheit === 'Stück' ? null : z.einheit);

/* --- Schritte --------------------------------------------------------- */

const verb_lesen = (name: string): Verb => {
	const n = name_aufraeumen(name.replace(/\s+/g, ' ')).slice(0, HOECHSTENS.kurz);
	if (!n) geht_nicht('Was wird getan?');
	return verb_finden(n) ?? eigenes_verb(n);
};

/** Ändert Zutaten eines Schritts. War der Satz von Styr, nennt er danach die neuen. Die des nachgekochten Rezepts bleiben, wie sie sind. */
function mit_satz({ lage }: Aufnahme, s: Rezeptschritt | null, tun: () => void) {
	const verb = s && !lage.herkunft[s.id] ? verb_des_satzes(s.text, namen(s)) : null;
	tun();
	if (s && verb) s.text = satz_bauen(verb, namen(s));
}

function verb_setzen(s: Rezeptschritt, name: string) {
	const v = verb_lesen(name);
	s.text = satz_bauen(v, namen(s));
	s.platz = v.platz;
	s.laeuft_allein = v.laeuft_allein;
}

/**
 * Worauf ein Schritt wartet, der jetzt beginnt: auf alles, was fertig ist
 * und worauf noch nichts Fertiges wartet. Nur der vorige heißt null. So
 * steht im Zeitplan, was nebeneinander lief.
 */
function wartet_auf(d: Rezeptdokument, id: string): string[] | null {
	const vor = vorgaenger(d.schritte);
	const erwartet = new Set(d.schritte.flatMap((s, i) => (s.id !== id && fertig(s) ? vor[i].map((j) => d.schritte[j].id) : [])));
	const enden = d.schritte.filter((s) => s.id !== id && fertig(s) && !erwartet.has(s.id)).map((s) => s.id);
	const i = d.schritte.findIndex((s) => s.id === id);
	if (i <= 0) return null;
	return enden.length === 1 && enden[0] === d.schritte[i - 1].id ? null : enden;
}

/** Schließt einen Schritt ab: Uhr anhalten, Zeit festhalten. */
function abschliessen(a: Aufnahme, id: string, t: number) {
	const { dokument: d, lage: l } = a;
	const s = schritt_von(d, id);
	const beginn = l.jetzt?.schritt === id ? l.jetzt.beginn : l.nebenbei.find((x) => x.schritt === id)?.beginn;
	if (l.jetzt?.schritt === id) l.jetzt = null;
	l.nebenbei = l.nebenbei.filter((x) => x.schritt !== id);
	if (!s) return;
	if (!l.herkunft[id] && schritt_leer(s)) {
		d.schritte = d.schritte.filter((x) => x !== s);
		return;
	}
	if (!s.text && !s.unterrezept) {
		verb_setzen(s, s.zutaten.length > 0 ? 'Dazugeben' : 'Anrichten');
		if (beginn == null) s.platz = null;
		if (l.art === 'neu') s.nach = wartet_auf(d, s.id);
	}
	s.dauer_gemessen_s = beginn == null ? 0 : Math.max(0, Math.round((t - beginn) / 1000));
	if (l.art !== 'neu') return;
	// Hat schon jemand eine Zeit eingetragen, gilt die und nicht die Uhr.
	if (s.dauer_s !== null) s.dauer_gemessen_s = 0;
	else if (s.dauer_gemessen_s >= OHNE_ZEIT_S) s.dauer_s = s.dauer_gemessen_s;
}

/** Macht Platz für den nächsten Schritt: Was allein läuft, läuft weiter, alles andere ist fertig. */
function beiseite(a: Aufnahme, t: number) {
	const { lage: l } = a;
	if (!l.jetzt) return;
	const s = schritt_von(a.dokument, l.jetzt.schritt);
	if (s?.laeuft_allein && l.jetzt.beginn !== null) {
		l.nebenbei.push(l.jetzt as Lauf);
		l.jetzt = null;
	} else abschliessen(a, l.jetzt.schritt, t);
}

function anlegen(a: Aufnahme, id: string): Rezeptschritt {
	const { dokument: d, lage: l } = a;
	if (d.schritte.length >= HOECHSTENS.schritte) geht_nicht(`Höchstens ${HOECHSTENS.schritte} Schritte.`);
	const s = neuer_schritt({ id });
	// Beim Nachkochen geht es nach dem weiter, was zuletzt dran war.
	const hinter = l.art === 'nachkochen' ? d.schritte.findLastIndex((x) => fertig(x) || laeufe(l).some((y) => y.schritt === x.id)) : -1;
	if (l.art === 'nachkochen') d.schritte.splice(hinter + 1, 0, s);
	else d.schritte.push(s);
	l.jetzt = { schritt: id, beginn: null };
	return s;
}

/** Ein Schritt, der erst nach dem Beenden dazukommt: ohne Uhr. */
function fertiger_schritt(a: Aufnahme, id: string): Rezeptschritt {
	const s = anlegen(a, id);
	s.dauer_gemessen_s = 0;
	a.lage.jetzt = null;
	return s;
}

function beginnen(a: Aufnahme, s: Rezeptschritt, t: number) {
	a.lage.jetzt = { schritt: s.id, beginn: t };
	if (a.lage.art === 'neu') s.nach = wartet_auf(a.dokument, s.id);
}

/** Nachkochen: der nächste Schritt, der nicht mehr warten muss. */
export function naechster_schritt({ dokument: d, lage: l }: Aufnahme): Rezeptschritt | undefined {
	if (l.art !== 'nachkochen') return undefined;
	const laufend = new Set(laeufe(l).map((x) => x.schritt));
	const vor = vorgaenger(d.schritte);
	return d.schritte.find((s, i) => !fertig(s) && !laufend.has(s.id) && vor[i].every((j) => fertig(d.schritte[j])));
}

/* --- Zutaten ---------------------------------------------------------- */

function zutat_suchen(d: Rezeptdokument, id: string): { z: Zutatzeile; s: Rezeptschritt | null; liste: Zutatzeile[] } {
	for (const s of [...d.schritte, null]) {
		const liste = s ? s.zutaten : d.zutaten;
		const z = liste.find((x) => x.id === id);
		if (z) return { z, s, liste };
	}
	return geht_nicht('Diese Zutat gibt es nicht mehr.');
}

function wohin(a: Aufnahme, h: Wohin, neu: string, t: number): Rezeptschritt {
	const { dokument: d, lage: l } = a;
	if (h.schritt) return schritt_von(d, h.schritt) ?? geht_nicht('Diesen Schritt gibt es nicht mehr.');
	if (l.phase === 'durchsehen') return d.schritte.findLast(fertig) ?? d.schritte.at(-1) ?? fertiger_schritt(a, neu);
	const jetzt = schritt_von(d, l.jetzt?.schritt);
	if (jetzt && (h.dazu || !jetzt.laeuft_allein || l.jetzt!.beginn === null || l.art === 'nachkochen')) return jetzt;
	if (!jetzt && (h.dazu || l.art === 'nachkochen')) {
		const s = schritt_von(d, l.nebenbei.at(-1)?.schritt) ?? d.schritte.findLast(fertig);
		if (s) return s;
	}
	beiseite(a, t);
	return anlegen(a, neu);
}

const name_lesen = (d: Rezeptdokument, name: string | undefined) =>
	name_aufraeumen((name ?? '').replace(/\s+/g, ' ')).slice(0, HOECHSTENS.name) || naechster_name(d);

/** Nachkochen: Hält in `gemessen` fest, was hineinkam, in g oder in der Einheit des Rezepts. false, wenn die Einheiten nicht passen. */
function messen(z: Zutatzeile, menge: number | null, einheit: string | null): boolean {
	const g = gramm(menge, einheit);
	if (g !== null && gramm(z.menge, z.einheit) !== null) z.gemessen = g;
	else if (menge !== null && z.menge !== null && gleiche_einheit(einheit ?? 'Stück', z.einheit ?? 'Stück')) z.gemessen = menge;
	else return false;
	return true;
}

/** Nachkochen: Nennt das Rezept diese Zutat und fehlt sie noch, wird sie dort gemessen: Dann kommt ihre Id. Der laufende Schritt geht vor. */
function im_rezept(a: Aufnahme, name: string, menge: number | null, einheit: string | null): string | null {
	const { dokument: d, lage: l } = a;
	if (l.art !== 'nachkochen') return null;
	const laufend = laeufe(l).flatMap((x) => schritt_von(d, x.schritt)?.zutaten ?? []);
	const da = [...laufend, ...alle_zutaten(d)].find((z) => l.herkunft[z.id] && z.gemessen === null && falten(z.name) === falten(name));
	return da && messen(da, menge, einheit) ? da.id : null;
}

function zutat_eintragen(a: Aufnahme, id: string, neu: Zutatzeile, h: Wohin, t: number) {
	const { dokument: d, lage: l } = a;
	if (alle_zutaten(d).length >= HOECHSTENS.zutaten) geht_nicht(`Höchstens ${HOECHSTENS.zutaten} Zutaten.`);
	const da_schon = im_rezept(a, neu.name, neu.menge, neu.einheit);
	if (da_schon) {
		l.zuletzt = da_schon;
		return;
	}
	const s = wohin(a, h, schritt_id(id), t);
	// Zweimal Mehl in dieselbe Schüssel ist eine Zeile.
	const da = l.phase === 'laeuft' && s.zutaten.find(
		(z) => falten(z.name) === falten(neu.name) && z.menge !== null && neu.menge !== null && gleiche_einheit(z.einheit, neu.einheit) && !l.herkunft[z.id]
	);
	if (da) {
		da.gemessen = da.gemessen === null || neu.gemessen === null ? null : da.gemessen + neu.gemessen;
		da.menge = Number((da.menge! + neu.menge!).toFixed(3));
	} else mit_satz(a, s, () => s.zutaten.push(neu));
	l.zuletzt = (da || neu).id;
	// Alles andere ist schon geglättet.
	if (l.phase === 'durchsehen' && l.art === 'neu' && neu.gemessen !== null) neu.menge = menge_glaetten(neu.gemessen);
}

/**
 * Der Schritt für ein Verb oder einen gesagten Satz: der, der darauf wartet,
 * wenn dort nichts Eigenes steht, sonst ein neuer. `zu` siehe `Handlung`. `beginnt`: Danach läuft seine Uhr.
 * `schon`: Das Gewicht, zu dem es gehört, stand schon da, und sein Schritt
 * tut bereits `dasselbe`.
 */
function neuer_griff(a: Aufnahme, zu: string | undefined, id: string, t: number, dasselbe: (s: Rezeptschritt) => boolean): { s: Rezeptschritt; beginnt: boolean; schon: boolean } {
	const { dokument: d, lage: l } = a;
	const doppelt = zu && l.statt?.[zu] ? zu : undefined;
	const eigener = schritt_von(d, doppelt);
	if (eigener && beschreibbar(a, eigener)) return { s: eigener, beginnt: false, schon: false };
	/** Unter welcher Id ein neuer entsteht: Das Gerät kennt ihn schon unter dieser. */
	const neu = eigener || !doppelt ? schritt_id(id) : doppelt;
	const seiner = doppelt && schritt_von(d, l.statt![doppelt].id);
	if (seiner && dasselbe(seiner)) return { s: seiner, beginnt: false, schon: true };
	if (l.phase === 'durchsehen') return { s: fertiger_schritt(a, neu), beginnt: false, schon: false };
	const dran = l.jetzt?.beginn === null ? schritt_von(d, l.jetzt.schritt) : undefined;
	const wartet = dran && beschreibbar(a, dran) ? dran : undefined;
	// Hier wartet etwas anderes auf sein Verb.
	if (wartet && doppelt && wartet !== seiner) return { s: daneben(a, neu), beginnt: false, schon: false };
	if (wartet) return { s: wartet, beginnt: true, schon: false };
	beiseite(a, t);
	return { s: anlegen(a, neu), beginnt: true, schon: false };
}

/** **Eigener Text wird nie ersetzt:** Verben und Gesprochenes schreiben nur, wo noch nichts steht oder ein Satz, den Styr selbst gebaut hat, gleich ob die Uhr läuft. Die Sätze eines nachgekochten Rezepts sind eigene. */
export const beschreibbar = ({ lage }: Pick<Aufnahme, 'lage'>, s: Rezeptschritt): boolean =>
	!s.text.trim() || (!lage.herkunft[s.id] && verb_des_satzes(s.text, namen(s)) !== null);

/** Was ein ergänzter Satz gegenüber dem alten dazutut: „Zwiebeln anbraten. Mit Deckel drauf.“ → „Mit Deckel drauf.“ Ein ganz neuer kommt ganz. */
const nur_das_neue = (alt: string, neu: string): string =>
	alt && neu.toLocaleLowerCase('de').startsWith(alt.toLocaleLowerCase('de')) ? neu.slice(alt.length).replace(/^[\s.]+/, '') || neu : neu;

/** Handlungen, die nur die laufende Aufnahme betreffen und am Rezept nichts hinzufügen. */
export const OHNE_INHALT: readonly Handlung['art'][] = ['beenden', 'runden', 'schritt_fertig', 'schritt_beginnen'];

/** Wozu ein Foto gehört, das jetzt gemacht wird. undefined: Es beginnt einen Schritt. */
export const foto_schritt = ({ dokument: d, lage: l }: Aufnahme): Rezeptschritt | undefined =>
	schritt_von(d, l.jetzt?.schritt) ??
	d.schritte.findLast(fertig) ??
	schritt_von(d, l.nebenbei.at(-1)?.schritt) ??
	(l.phase === 'durchsehen' ? d.schritte.at(-1) : undefined);

/* --- Dasselbe Gewicht zweimal ----------------------------------------- */

/**
 * Telefon und Waage haben dasselbe Gewicht bestätigt, und die Waage war
 * schneller. Eingetragen wird es nicht noch einmal. Ein Telefon ohne Netz
 * hat damit aber vielleicht schon einen Schritt begonnen, mit Text, Zeit und
 * Foto daran. In der Schüssel ist es einmal, also gehört das alles an den
 * Schritt, in dem es steht. Ist der weg, oder tut das Telefon etwas anderes
 * damit, entsteht der Schritt doch, ohne die Zutat.
 */
export function doppeltes_gewicht(a: Aufnahme, h: { g: number; tara_nr?: number }, id: string): Aufnahme {
	const zutat = a.lage.gewogen?.[h.tara_nr ?? -1] ?? '';
	const schritt = a.dokument.schritte.find((s) => s.zutaten.some((z) => z.id === zutat))?.id ?? '';
	return { ...a, lage: { ...a.lage, statt: { ...a.lage.statt, [zutat_id(id)]: { id: zutat, g: h.g }, [schritt_id(id)]: { id: schritt } } } };
}

/**
 * Nannte die abgelehnte Meldung einen Namen, und die Zutat, in der das
 * Gewicht steht, hat noch keinen, bekommt sie ihn. `a` kommt aus
 * `doppeltes_gewicht()`. Zurücknehmen lässt sich das für sich, deshalb hat es
 * eine eigene Id: `benennen_id()`. null: Es gibt nichts zu benennen.
 */
export function doppeltes_benennen(a: Aufnahme, h: { name?: string }, id: string, t: number): (Aufnahme & { was: string }) | null {
	const da = alle_zutaten(a.dokument).find((z) => z.id === a.lage.statt?.[zutat_id(id)]?.id);
	if (!da || !ohne_namen(da.name) || !h.name || ohne_namen(name_aufraeumen(h.name))) return null;
	return anwenden(a, { art: 'benennen', zutat: da.id, name: h.name }, benennen_id(id), t);
}
export const benennen_id = (handlung: string) => schritt_id(handlung);

/** Die Handlung mit den Ids, die es hier gibt. */
function umleiten(a: Aufnahme, h: Handlung): Handlung {
	const { dokument: d, lage: l } = a;
	if (!l.statt || h.art === 'schritt_weg' || h.art === 'zutat_weg') return h;
	if ('zutat' in h) {
		const z = l.statt[h.zutat];
		const da = z && alle_zutaten(d).find((x) => x.id === z.id);
		if (!da) return h;
		// Kam inzwischen etwas dazu oder hat jemand die Menge berichtigt, meint die Berichtigung vom Telefon nicht mehr diese.
		if (h.art === 'menge_aendern' && da.gemessen !== z.g) return geht_nicht(SCHON_EINGETRAGEN);
		return { ...h, zutat: z.id };
	}
	if (!('schritt' in h) || !h.schritt || !l.statt[h.schritt] || schritt_von(d, h.schritt)) return h;
	const da = schritt_von(d, l.statt[h.schritt].id);
	if (da) return { ...h, schritt: da.id };
	if (h.art !== 'schritt_fertig' && h.art !== 'schritt_beginnen') daneben(a, h.schritt);
	return h;
}

/** Ein fertiger Schritt, der nicht stört, woran gerade gearbeitet wird. */
function daneben(a: Aufnahme, id: string): Rezeptschritt {
	const { jetzt } = a.lage;
	const s = fertiger_schritt(a, id);
	a.lage.jetzt = jetzt;
	return s;
}

/* --- Eine Handlung ---------------------------------------------------- */

const zutat_text = (z: Zutatzeile) => [menge_im_satz(z), z.name].filter(Boolean).join(' ');

/**
 * Wendet eine Handlung an und gibt die neue Aufnahme zurück; die alte
 * bleibt, wie sie ist. `id` ist die der Handlung, `t` ihr Zeitpunkt. `was`
 * sagt in ein paar Worten, was Rückgängig zurücknimmt.
 */
export function anwenden(vorher: Aufnahme, h: Handlung, id: string, t: number): Aufnahme & { was: string } {
	const a: Aufnahme = structuredClone(vorher);
	const { dokument: d, lage: l } = a;
	const schritt = (x: string) => schritt_von(d, x) ?? geht_nicht('Diesen Schritt gibt es nicht mehr.');
	let was = '';
	// Kam mit einem behaltenen Rezept schon herein.
	if (alle_zutaten(d).some((z) => z.id === zutat_id(id)) || d.schritte.some((s) => s.id === schritt_id(id) || (h.art === 'foto' && h.bild !== null && s.bildId === h.bild))) return { ...a, was };

	h = umleiten(a, h);
	switch (h.art) {
		case 'wiegen': {
			// Weiter als dieser Stand kann nur sein, wer mehr weiß. Der Server nimmt nur genau seine (lib/server/aufnahme.ts).
			if (h.tara_nr !== undefined && h.tara_nr < l.tara.nr) {
				const da = doppeltes_gewicht(vorher, h, id);
				throw new SchonEingetragen(doppeltes_benennen(da, h, id, t) ?? da);
			}
			if (!(h.g > 0)) geht_nicht('Auf der Waage liegt nichts.');
			const z = neue_zutat({ id: zutat_id(id), name: name_lesen(d, h.name), menge: h.g, einheit: 'g', gemessen: h.g });
			const nr = Math.max(l.tara.nr, h.tara_nr ?? 0);
			l.tara = { nr: nr + 1, g: h.g };
			zutat_eintragen(a, id, z, h, t);
			l.gewogen = { ...l.gewogen, [nr]: l.zuletzt! };
			was = zutat_text(z);
			break;
		}
		case 'zutat_dazu': {
			const z = neue_zutat({ id: zutat_id(id), name: name_lesen(d, h.name), menge: h.menge ?? null, einheit: h.einheit ?? null });
			zutat_eintragen(a, id, z, h, t);
			was = zutat_text(z);
			break;
		}
		case 'benennen':
		case 'umbenennen': {
			const { z, s, liste } = zutat_suchen(d, h.zutat);
			const name = name_aufraeumen(h.name.replace(/\s+/g, ' ')).slice(0, HOECHSTENS.name);
			if (!name) geht_nicht('Bitte einen Namen eintragen.');
			was = `Name ${name}`;
			// Gewogen und danach benannt, und das Rezept nennt es schon: dann gehört das Gewicht dorthin.
			mit_satz(a, s, () => {
				const im = l.herkunft[z.id] ? null : im_rezept(a, name, z.menge, z.einheit);
				if (im) {
					liste.splice(liste.indexOf(z), 1);
					for (const [nr, x] of Object.entries(l.gewogen ?? {})) if (x === z.id) l.gewogen![nr] = im;
					for (const x of Object.values(l.statt ?? {})) if (x.id === z.id) x.id = im;
				} else if (z.name !== name) {
					z.name = name;
					z.lebensmittelId = null;
				}
			});
			break;
		}
		case 'menge_aendern': {
			const { z } = zutat_suchen(d, h.zutat);
			was = `Menge von ${z.name}`;
			if (l.art === 'nachkochen' && l.herkunft[z.id] && l.phase === 'laeuft') {
				// Das Rezept bleibt, was es ist. Festgehalten wird, was hineinkam.
				if (h.menge === null) z.gemessen = null;
				else if (!messen(z, h.menge, h.einheit)) geht_nicht(`Im Rezept steht ${z.name} in ${z.einheit ?? 'Stück'}.`);
				break;
			}
			z.menge = h.menge;
			z.einheit = h.einheit;
			z.gemessen = null;
			break;
		}
		case 'zutat_weg': {
			const { z, s, liste } = zutat_suchen(d, h.zutat);
			was = zutat_text(z);
			mit_satz(a, s, () => liste.splice(liste.indexOf(z), 1));
			if (l.zuletzt === z.id) l.zuletzt = null;
			if (!s) break;
			// Ein Schritt, der nur aus ihr bestand, war noch keiner.
			if (schritt_leer(s) && l.jetzt?.schritt === s.id && l.jetzt.beginn === null) {
				d.schritte = d.schritte.filter((x) => x !== s);
				l.jetzt = null;
			}
			break;
		}
		case 'verb': {
			was = verb_lesen(h.verb).name;
			if (h.schritt) {
				verb_setzen(schritt(h.schritt), h.verb);
				break;
			}
			const { s, beginnt, schon } = neuer_griff(a, h.zu, id, t, (x) => verb_des_satzes(x.text, namen(x))?.name === was);
			if (schon) break;
			verb_setzen(s, h.verb);
			if (beginnt) beginnen(a, s, t);
			break;
		}
		case 'satz': {
			const ganz = h.text.replace(/\s+/g, ' ').trim().slice(0, HOECHSTENS.text);
			if (!ganz) geht_nicht('Was wird getan?');
			const ziel = h.schritt ? schritt(h.schritt) : undefined;
			const hier = ziel && beschreibbar(a, ziel) ? ziel : undefined;
			// Sagte jemand inzwischen dort etwas Eigenes, kommt nur mit, was neu gesagt ist. Hat dort Styr anders gebaut, steht es dahinter.
			const mehr = nur_das_neue(h.alt ?? '', ganz);
			const text = !ziel || !hier ? mehr : hier.text && h.alt !== undefined && hier.text !== h.alt && mehr !== ganz ? `${hier.text} ${mehr}`.slice(0, HOECHSTENS.text) : ganz;
			const nur_verb = /^\p{L}+(?: lassen| stellen)?$/u.test(text);
			const gebaut = (x: Rezeptschritt) => verb_des_satzes(x.text, namen(x));
			const dasselbe = (x: Rezeptschritt) => !!gebaut(x) && (nur_verb ? gebaut(x)!.name === verb_lesen(text).name : falten(kurz_verb(x.text)) === falten(kurz_verb(text)));
			const { s, beginnt, schon } = hier ? { s: hier, beginnt: false, schon: false } : neuer_griff(a, h.zu, id, t, dasselbe);
			(h.zutaten ?? []).forEach((z, i) => {
				const da = im_rezept(a, z.name, z.menge, z.einheit);
				if (da) return void (l.zuletzt = da);
				if (alle_zutaten(d).length >= HOECHSTENS.zutaten) geht_nicht(`Höchstens ${HOECHSTENS.zutaten} Zutaten.`);
				const neu = neue_zutat({ id: weitere_id(id, i), name: name_lesen(d, z.name), menge: z.menge, einheit: z.einheit });
				s.zutaten.push(neu);
				l.zuletzt = neu.id;
			});
			if (nur_verb) {
				if (!schon) verb_setzen(s, text);
			} else {
				const { dauer_s: _, ...hitze } = angaben_aus_text(text);
				s.text = text;
				if (hitze.grad !== null || hitze.hitze !== null) Object.assign(s, hitze);
				Object.assign(s, ablauf_ableiten(text, s));
			}
			if (h.sekunden) {
				s.dauer_s = Math.max(1, Math.round(h.sekunden));
				if (l.art === 'nachkochen') l.von_hand = [...new Set([...(l.von_hand ?? []), s.id])];
			}
			if (beginnt) beginnen(a, s, t);
			was = kurz_text(s.text);
			break;
		}
		case 'saetze': {
			for (const x of h.saetze) {
				const s = schritt_von(d, x.schritt);
				if (s && s.text === x.alt && x.neu.trim()) s.text = x.neu.trim().slice(0, HOECHSTENS.text);
			}
			was = 'Sätze geglättet';
			break;
		}
		case 'text': {
			const s = schritt(h.schritt);
			s.text = h.text.trim().slice(0, HOECHSTENS.text);
			was = 'Text';
			break;
		}
		case 'zeit': {
			const s = schritt(h.schritt);
			const sekunden = h.sekunden === null ? null : Math.max(1, Math.round(h.sekunden));
			s.dauer_s = sekunden;
			// Eingetragen ist nicht gemessen. Beim Nachkochen läuft die Uhr trotzdem weiter, sie sagt, welcher Schritt dran ist.
			if (l.art === 'nachkochen') l.von_hand = [...new Set([...(l.von_hand ?? []), s.id])];
			else if (fertig(s)) s.dauer_gemessen_s = 0;
			was = 'Zeit';
			break;
		}
		case 'schritt_beginnen': {
			const s = schritt(h.schritt);
			was = 'Schritt begonnen';
			if (l.phase === 'durchsehen' || laeufe(l).some((x) => x.schritt === s.id)) break;
			beiseite(a, t);
			s.dauer_gemessen_s = null;
			beginnen(a, s, t);
			break;
		}
		case 'schritt_fertig': {
			const id_ = h.schritt ?? l.jetzt?.schritt ?? l.nebenbei.at(-1)?.schritt;
			was = 'Schritt fertig';
			// Zwei drücken zugleich: Der zweite Druck hat nichts mehr zu tun.
			if (!id_ || (l.jetzt?.schritt !== id_ && !l.nebenbei.some((x) => x.schritt === id_))) break;
			const war_dran = l.jetzt?.schritt === id_;
			abschliessen(a, id_, t);
			if (war_dran || !l.jetzt) {
				const n = naechster_schritt(a);
				if (n) beginnen(a, n, t);
			}
			break;
		}
		case 'schritt_weg': {
			schritt(h.schritt);
			was = 'Schritt gelöscht';
			a.dokument = schritt_entfernen(d, h.schritt);
			a.lage = lage_richten(a.dokument, l);
			break;
		}
		case 'foto': {
			// Ohne Angabe gehört es zu dem, was gerade geschieht oder eben fertig wurde. Ist sein Schritt inzwischen gelöscht, ebenso.
			const s = schritt_von(d, h.schritt) ?? foto_schritt(a) ?? anlegen(a, schritt_id(id));
			s.bildId = h.bild;
			was = 'Foto';
			break;
		}
		case 'beenden': {
			was = 'Beendet';
			// Zwei drücken zugleich.
			if (l.phase === 'durchsehen') break;
			for (const x of [...l.nebenbei, ...(l.jetzt ? [l.jetzt] : [])]) abschliessen(a, x.schritt, t);
			if (l.art === 'neu') runden(d, true);
			l.phase = 'durchsehen';
			break;
		}
		case 'runden': {
			runden(d, h.runden, h.eintrag);
			was = h.runden ? 'Gerundet' : 'Genau gelassen';
			break;
		}
	}
	// Wie im Editor: Was jemand ändert, hat er angesehen.
	a.dokument = geaendertes_bestaetigen(vorher.dokument, a.dokument);
	return { ...a, was };
}

/* --- Durchsehen ------------------------------------------------------- */

/** Das Gemessene, solange es noch gilt. null, wenn im Editor jemand etwas anderes eingetragen hat: Das bleibt dann. */
const messwert = (z: Zutatzeile) =>
	z.gemessen !== null && gleiche_einheit(z.einheit, 'g') && (z.menge === z.gemessen || z.menge === menge_glaetten(z.gemessen)) ? z.gemessen : null;
const messzeit = (s: Rezeptschritt) =>
	s.dauer_gemessen_s && s.dauer_s !== null && (s.dauer_s === s.dauer_gemessen_s || s.dauer_s === zeit_glaetten(s.dauer_gemessen_s)) ? s.dauer_gemessen_s : null;

/** Setzt gemessene Werte geglättet oder genau ein, alle oder den einen Eintrag. */
function runden(d: Rezeptdokument, rund: boolean, eintrag?: string) {
	for (const s of d.schritte) {
		const zeit = messzeit(s);
		if (zeit !== null && (!eintrag || eintrag === s.id)) s.dauer_s = rund ? zeit_glaetten(zeit) : zeit;
	}
	for (const z of alle_zutaten(d)) {
		const g = messwert(z);
		if (g !== null && (!eintrag || eintrag === z.id)) z.menge = rund ? menge_glaetten(g) : g;
	}
}

type Zeile = { id: string; art: 'zutat' | 'zeit'; name: string };
/** Gemessen und geglättet. Sind beide gleich, gibt es nichts zu wählen. `gerundet`: was gerade gilt. */
export type Messzeile = Zeile & { genau: number; rund: number; gerundet: boolean };
/** `genau` null: getippt, nicht gemessen. */
export type Pruefzeile = Messzeile | (Zeile & { genau: null; wert: string; gerundet?: undefined });
export type Pruefschritt = { schritt: string; titel: string; zeilen: Pruefzeile[] };

/** Was beim Durchsehen steht: je Schritt die Zutaten, dahinter die Zeit. */
export function pruefliste(d: Rezeptdokument): Pruefschritt[] {
	return d.schritte.map((s) => {
		const zeilen = s.zutaten.map((z): Pruefzeile => {
			const kopf = { id: z.id, art: 'zutat' as const, name: z.name };
			const genau = messwert(z);
			if (genau === null) return { ...kopf, genau: null, wert: menge_im_satz(z) };
			const rund = menge_glaetten(genau);
			return { ...kopf, genau, rund, gerundet: z.menge === rund };
		});
		const kopf = { id: s.id, art: 'zeit' as const, name: 'Zeit' };
		const genau = messzeit(s);
		const rund = genau === null ? null : zeit_glaetten(genau);
		if (s.dauer_s !== null)
			zeilen.push(rund === null ? { ...kopf, genau: null, wert: dauer_text(s.dauer_s) } : { ...kopf, genau: genau!, rund, gerundet: s.dauer_s === rund });
		return { schritt: s.id, titel: s.text.replace(/\.$/, ''), zeilen };
	});
}

/** Zum Schluss: Was nur für die Aufnahme da war, geht. */
export function abschluss(d: Rezeptdokument): Rezeptdokument {
	const ohne = (z: Zutatzeile) => ({ ...z, gemessen: null });
	return { ...d, zutaten: d.zutaten.map(ohne), schritte: d.schritte.map((s) => ({ ...s, dauer_gemessen_s: null, zutaten: s.zutaten.map(ohne) })) };
}
