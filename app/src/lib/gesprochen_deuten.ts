/**
 * Was jemand beim Kochen sagt, wird zu Handlungen der Aufnahme
 * (lib/aufnahme.ts): „zwei Esslöffel Olivenöl“, „jetzt anbraten“,
 * „fertig“, „das waren 300 Gramm Linsen“. Ein freier Satz wird ein Schritt
 * oder gehört zu dem, der gerade läuft.
 *
 * Ohne Modell. Wo es unsicher ist (`sicher: false`), kann eins das Gesagte
 * vorher in kurze Stücke zerlegen (lib/server/gesprochen.ts). Die gehen
 * dann hier hindurch, es kommt also nie etwas anderes heraus.
 *
 * **Nichts Zerstörendes:** Löschen, Zurücknehmen und Beenden gehen nur mit
 * dem Finger. Alles andere nimmt Rückgängig wieder zurück.
 */
import { anwenden, AufnahmeFehler, beschreibbar, laeufe, naechster_schritt, ohne_namen, SCHON_EINGETRAGEN, SchonEingetragen, schritt_von, type Aufnahme, type Handlung } from './aufnahme';
import { eingabe_zerlegen, einheit_lesen, falten, name_aufraeumen } from './eingabe';
import { teilschritte } from './kochschritte';
import { namensvarianten } from './mehrzahl';
import { alle_zutaten, type Rezeptschritt, type Zutatzeile } from './rezept_dokument';
import { satz_lesen } from './satz_lesen';
import { angaben_aus_text, ohne_zeiten, schritt_details } from './schritt_details';
import { neue_id } from './uuid';
import { kennt_verb, kurz_verb, VERBEN, verb_des_satzes } from './verben';
import { zahlen_aus_worten } from './zahlworte';

export type Umgebung = {
	/** Was ruhig auf der Waage liegt, in g, mit der Nummer der Null, zu der es gehört. */
	liegt: { g: number; tara_nr?: number } | null;
	/** Namen der Lebensmittel, die Styr kennt. */
	bekannte: readonly string[];
};
export type Gedeutet = {
	/** Der Reihe nach anzuwenden, jede mit ihrer Id: Spätere nennen Schritte, die frühere erst anlegen. */
	handlungen: { id: string; handlung: Handlung }[];
	/** false: Es kam etwas heraus, aber vielleicht nicht das Gemeinte. */
	sicher: boolean;
	/** Ein Satz für die Person, wenn etwas nicht geht. */
	sagen: string | null;
};

type Deutung = { handlungen: Handlung[]; sicher?: boolean } | { sagen: string };
type Zutat = { name: string; menge: number | null; einheit: string | null };

/* --- Worte ------------------------------------------------------------- */

/** Was vorn steht und nichts sagt. */
const VORN = /^(?:(?:und|so|also|okay|ok|ja|gut|ähm?|hm+|jetzt|nun|dann|danach|anschließend|als\s+nächstes|bitte|noch|hier|erst(?:\s+mal|mal)?)(?=[\s,.]|$)[\s,.]*)+/iu;
const kern = (t: string) => t.replace(/(?<!\p{L})ähm?(?!\p{L})[\s,]*/giu, '').trim().replace(VORN, '').replace(/[\s,.!?;]+$/, '').trim();
const gross = (t: string) => t.charAt(0).toLocaleUpperCase('de') + t.slice(1);
const klein = (t: string) => t.charAt(0).toLocaleLowerCase('de') + t.slice(1);
const als_satz = (t: string) => `${gross(t.trim())}${/[.!?]$/.test(t.trim()) ? '' : '.'}`;

/** Mengen, die nur beim Erzählen vorkommen. Umgerechnet wird nichts. */
const GEFUEHLT = /^(handvoll|schuss|spritzer|klecks|schluck|pfund)$/i;

/** „Mit Deckel drauf“ und „ohne Fett“ sind keine Zutaten. */
const KEIN_NAME = /^(?:mit|ohne|bei|auf|aus|nach|vor|für|bis|zum|zur|vom|über|unter|neben|durch|gegen)$/iu;

/** „2 EL Olivenöl“, „Salz“, „400 g“ (ohne Namen). null: Das ist keine Zutat. */
function zutat_lesen(teil: string): Zutat | null {
	const t = teil.trim().replace(/^(?:etwas|ein\s+bisschen|ein\s+wenig|ein\s+paar|circa|ca\.|etwa|ungefähr|rund|genau|den|die|das|der)\s+/i, '');
	const nur_menge = t.match(/^[\d.,/½¼¾⅓⅔⅛]+\s*(\p{L}*)$/u);
	if (nur_menge && (!nur_menge[1] || einheit_lesen(nur_menge[1]))) return { ...eingabe_zerlegen(`${t} x`), name: '' };
	let { name, menge, einheit } = eingabe_zerlegen(t);
	const [erstes, ...rest] = name.split(' ');
	if (einheit === null && menge !== null && rest.length > 0 && GEFUEHLT.test(erstes)) [name, einheit] = [rest.join(' '), gross(erstes.toLowerCase())];
	name = name.replace(/^(?:vo[nm]|an)\s+(?:de[mnr]\s+)?/i, '');
	const worte = name.split(' ');
	const haupt = worte.at(-1) ?? '';
	if (!/^\p{Lu}[\p{L}-]+$/u.test(haupt) || worte.length > 4 || DRUMHERUM.test(haupt) || worte.slice(0, -1).some((w) => !/^[\p{L}-]{3,}$/u.test(w) || KEIN_NAME.test(w) || kennt_verb(w))) return null;
	return { name: name_aufraeumen(name), menge, einheit };
}

function zutaten_lesen(t: string): Zutat[] | null {
	const aus = t.split(/,(?!\d)\s*|\s+(?:und|sowie|plus)\s+(?:(?:dann|noch|dazu)\s+)*/i).filter((x) => x.trim()).map(zutat_lesen);
	return aus.length > 0 && aus.every((z) => z !== null) ? (aus as Zutat[]) : null;
}

/** „eine Zwiebel“ → „1 Zwiebel“, aber nur bei etwas Essbarem oder einer Einheit: „eine Pfanne erhitzen“ zählt nichts. */
function gezaehltes(t: string, bekannte: ReadonlySet<string>): string {
	return t.replace(/(?<!\p{L})eine?n?\s+(\p{Lu}[\p{L}-]+)/giu, (ganz, wort: string) =>
		(einheit_lesen(wort) && !/^glas$/i.test(wort)) || GEFUEHLT.test(wort) || [wort, ...namensvarianten(wort.toLocaleLowerCase('de'))].some((n) => bekannte.has(falten(n))) ? `1 ${wort}` : ganz
	);
}

/** Nur eine Tätigkeit: „anbraten“, „köcheln lassen“. Großgeschrieben zählt nur, was Styr als Verb kennt: „Linsen“ endet auch auf -en. */
function nur_verb(t: string): string | null {
	const fest = VERBEN.find((v) => v.satz === klein(t) || v.name === gross(t));
	if (fest) return fest.name;
	const m = t.match(/^(\p{L}{3,})(\s+lassen)?$/u);
	return m && (kennt_verb(m[1]) || (/^\p{Ll}+(?:en|ern|eln)$/u.test(m[1]) && m[1] !== 'lassen')) ? klein(t) : null;
}

const hat_verb = (t: string) => {
	const worte = t.match(/\p{L}+/gu) ?? [];
	return worte.some((w, i) => (i === 0 || w === w.toLocaleLowerCase('de')) && kennt_verb(w)) || /(?:\p{Ll}{2,}(?:en|ern|eln)(?:\s+lassen)?|(?<!\p{L})(?:da)?(?:zu|rein)?tun)$/u.test(t);
};
/** Erzählt statt gesagt: „Ich hab die Zwiebeln kleingeschnitten“. */
const ERZAEHLT = /(?<!\p{L})(?:ich|wir|mir|uns|hab|habe|haben|hatte|hatten|bin|wurde|wurden|wird|werden)(?!\p{L})|(?<!\p{L})\p{Ll}*ge\p{Ll}{2,}(?:t|en)$/u;
const LANG = 22;

/* --- Ein Stück --------------------------------------------------------- */

const LOESCHEN = /^(?:(?:bitte\s+)?(?:lösche?|streiche?|verwirf|vergiss)(?!\p{L})|(?:nimm|mach)\s.*(?:zurück|rückgängig|weg)$)|(?<!\p{L})(?:löschen|verwerfen|rückgängig(?:\s+machen)?|zurücknehmen)$|^zurück$/iu;
const BEENDEN = /^(?:(?:die\s+)?aufnahme\s+(?:ist\s+)?(?:fertig|beenden|zu\s+ende|stoppen)|(?:das\s+)?(?:rezept|essen)\s+(?:ist\s+)?fertig|(?:wir\s+sind|ich\s+bin|alles)\s+fertig|beenden|stopp?|das\s+war['’]?s|das\s+war\s+(?:es|alles))$/iu;
const FERTIG = /^(?:(?:der|die|das|den)\s+)?(?:(.+?)\s+)?(?:(?:ist|sind|wäre|war)\s+)?(?:jetzt\s+|soweit\s+)?fertig$/iu;
const WEITER = /^(?:weiter|nächster?\s+schritt|nächstes|zum\s+nächsten(?:\s+schritt)?)$/iu;
const BERICHTIGT = /^((?:(?:nein|nee|ne|doch|quatsch|halt|moment|stimmt\s+nicht)[\s,]+)+)?(?:(?:das|es)\s+(?:war(?:en)?|sind|ist)\s+)?((?:(?:doch|nur|genau|eigentlich|aber)\s+)*)(.+)$/iu;
const ZEIT_REST = /(?<!\p{L})(?:das|es|hat|haben|war|waren|sind|dauert|dauerte|gedauert|gebraucht|ungefähr|etwa|circa|ca|rund|genau|lang|insgesamt|schon|bis|und|so|mal|gut|knapp)(?!\p{L})|[\s.,]+/giu;

function deuten(roh: string, a: Aufnahme, k: Umgebung, bekannte: ReadonlySet<string>): Deutung {
	const t = kern(roh);
	if (!t) return { handlungen: [] };
	const { dokument: d, lage: l } = a;
	const laeuft = laeufe(l).map((x) => schritt_von(d, x.schritt)).filter((s) => s !== undefined);
	const jetzt = schritt_von(d, l.jetzt?.schritt);
	const zuletzt_fertig = d.schritte.findLast((s) => s.dauer_gemessen_s !== null);

	if (LOESCHEN.test(t)) return { sagen: 'Löschen und Zurücknehmen geht nur mit dem Finger.' };
	if (BEENDEN.test(t)) return { sagen: 'Die Aufnahme endet mit „Beenden“ oben rechts.' };

	const fertig = t.match(FERTIG);
	if (fertig || WEITER.test(t)) {
		const was = fertig?.[1]?.replace(/^schritt$/i, '');
		if (laeuft.length === 0 && !jetzt) {
			const n = naechster_schritt(a);
			return n && !fertig ? { handlungen: [{ art: 'schritt_beginnen', schritt: n.id }] } : { sagen: 'Gerade läuft kein Schritt.' };
		}
		if (!was) return { handlungen: [{ art: 'schritt_fertig' }] };
		const gemeint = laeuft.filter((s) => meint(s, was));
		if (gemeint.length === 1) return { handlungen: [{ art: 'schritt_fertig', schritt: gemeint[0].id }] };
		return laeuft.length === 1 ? { handlungen: [{ art: 'schritt_fertig' }], sicher: false } : { sagen: `Was ist fertig? „${gross(was)}“ läuft gerade nicht.` };
	}

	const { dauer_s } = angaben_aus_text(t);
	const ohne_zeit = dauer_s === null ? t : kern(ohne_zeiten(t));
	if (dauer_s !== null && !ohne_zeit.replace(ZEIT_REST, '')) {
		const s = l.jetzt?.beginn != null ? jetzt : (laeuft[0] ?? zuletzt_fertig ?? jetzt);
		return s ? { handlungen: [{ art: 'zeit', schritt: s.id, sekunden: dauer_s }] } : { sagen: 'Noch gibt es keinen Schritt für diese Zeit.' };
	}

	const b = t.match(BERICHTIGT)!;
	if (b[3] !== t) {
		const z = zutat_lesen(b[3]);
		const h = z && berichtigen(z, alle_zutaten(d).find((x) => x.id === l.zuletzt), !!b[1], k.liegt);
		if (h) return { handlungen: h };
	}

	const verb = nur_verb(ohne_zeit);
	if (verb) {
		const n = naechster_schritt(a);
		if (n && falten(kurz_verb(n.text)) === falten(kurz_verb(verb))) return { handlungen: [{ art: 'schritt_beginnen', schritt: n.id }] };
		return { handlungen: [dauer_s === null ? { art: 'verb', verb } : { art: 'satz', text: verb, sekunden: dauer_s }] };
	}

	const dazu = t.match(/^(?:(?:dazu|da\s+rein)\s+(?:kommt|kommen)?\s*)?(.+?)((?:\s+(?:kommt|kommen))?\s+(?:dazu|rein|hinein|hinzu|drauf))?$/iu)!;
	const zutaten = zutaten_lesen(dazu[1]);
	if (zutaten) {
		if (zutaten.length === 1 && zutaten[0].menge === null && k.liegt !== null) return { handlungen: [{ art: 'wiegen', ...k.liegt, name: zutaten[0].name }] };
		// „Die Tomaten dazu“, und sie stehen schon da: Gemeint sind dieselben.
		const da = new Set((jetzt?.zutaten ?? []).map((z) => falten(z.name)));
		const neue = zutaten.filter((z) => z.menge !== null || !da.has(falten(z.name)));
		if (neue.length === 0) return { sagen: `${zutaten.map((z) => `„${z.name}“`).join(' und ')} ${zutaten.length > 1 ? 'stehen' : 'steht'} schon im Schritt.` };
		return { handlungen: neue.map((z) => ({ art: 'zutat_dazu', name: z.name || undefined, menge: z.menge, einheit: z.einheit, ...(dazu[1] === t ? {} : { dazu: true }) })) };
	}

	/* Ein Satz. */
	const g = satz_lesen(gezaehltes(t, bekannte));
	const satz = { text: als_satz(g.text), zutaten: g.zutaten.map((z) => ({ ...z, name: name_aufraeumen(z.name) })) };
	const uebrig = ohne_zeiten(g.text).replace(/\d+\s*(?:°\s*C?|Grad)/gi, '');
	const sicher = !ERZAEHLT.test(t) && t.split(' ').length <= LANG && !/\d/.test(uebrig);
	const ziel = l.jetzt?.beginn != null ? jetzt : (laeuft[0] ?? (jetzt ? undefined : zuletzt_fertig));
	// Nur zu einem Satz, den Styr gebaut hat. Zu etwas Eigenem kommt nichts dazu, das wird ein neuer Schritt.
	if (ziel?.text && beschreibbar(a, ziel)) {
		if (hat_verb(t) && laeuft.includes(ziel) && nur_genauer(g.text, ziel)) return { handlungen: [{ art: 'satz', schritt: ziel.id, alt: ziel.text, ...satz }], sicher };
		if (!hat_verb(t)) return { handlungen: [{ art: 'satz', schritt: ziel.id, alt: ziel.text, ...satz, text: `${als_satz(ziel.text)} ${satz.text}` }], sicher };
	}
	return { handlungen: [{ art: 'satz', ...satz, ...(dauer_s === null ? {} : { sekunden: dauer_s }) }], sicher };
}

/** Hauptwörter, die nichts Neues in den Topf bringen. */
const DRUMHERUM = /^(?:(?:Back)?Ofen|Herd|Pfanne|Topf|Schüssel|Hitze|Stufe|Umluft|Deckel|Grad|Minuten?|Stunden?|Sekunden?|Farbe)$/u;

/**
 * Dasselbe Verb noch einmal: Ist es der Satz dieses Schritts, nur genauer?
 * Dann ersetzt es ihn. Das geht allein, wenn Styr den Satz gebaut hat und
 * nichts anderes darin vorkommt. Was jemand selbst geschrieben oder gesagt
 * hat, ersetzt niemand mit dem nächsten Satz.
 */
function nur_genauer(text: string, s: Rezeptschritt): boolean {
	if (!verb_des_satzes(s.text, s.zutaten.map((z) => z.name)) || falten(kurz_verb(text)) !== falten(kurz_verb(s.text))) return false;
	const { teile } = schritt_details(text, s.zutaten.map((z) => ({ id: z.id, bezeichnung: z.name, menge: null, einheit: null })));
	const uebrig = teile.filter((x) => !x.zutat).map((x) => x.text).join(' ');
	return !(uebrig.match(/(?<!^)\p{Lu}[\p{L}-]+/gu) ?? []).some((w) => !DRUMHERUM.test(w) && !kennt_verb(w));
}

/** Ist dieser Schritt gemeint? „Die Zwiebeln sind fertig“, „Köcheln fertig“. */
function meint(s: Rezeptschritt, was: string): boolean {
	const w = falten(was);
	return falten(kurz_verb(s.text)) === falten(kurz_verb(was)) || s.zutaten.some((z) => falten(z.name) === w || namensvarianten(z.name.toLocaleLowerCase('de')).some((n) => falten(n) === w));
}

/** „Das waren 300 g Linsen“, „nein, 400“: Es geht um die Zutat von eben. null: Es ist doch etwas Neues. */
function berichtigen(z: Zutat, letzte: Zutatzeile | undefined, nein: boolean, liegt: Umgebung['liegt']): Handlung[] | null {
	const neu = (): Handlung[] | null => (z.name ? [{ art: 'zutat_dazu', name: z.name, menge: z.menge, einheit: z.einheit }] : null);
	if (!nein && z.name && z.menge === null && liegt !== null) return [{ art: 'wiegen', ...liegt, name: z.name }];
	if (!letzte) return neu();
	const menge: Handlung = { art: 'menge_aendern', zutat: letzte.id, menge: z.menge, einheit: z.einheit ?? letzte.einheit };
	if (!z.name) return z.menge === null ? null : [menge];
	if (ohne_namen(letzte.name)) return [{ art: 'benennen', zutat: letzte.id, name: z.name }, ...(z.menge !== null && letzte.menge === null ? [menge] : [])];
	if (falten(letzte.name) === falten(z.name)) return z.menge === null ? [] : [menge];
	return nein && z.menge === null ? [{ art: 'umbenennen', zutat: letzte.id, name: z.name }] : neu();
}

/* --- Alles, was gesagt wurde --------------------------------------------- */

/** „Zwei Esslöffel Öl, jetzt anbraten“ sind zwei Stücke. „Tomaten dazugeben und dann köcheln“ ist eins, der erste Teil ist schon ein Satz, und „die Tomaten dann noch dazu tun“ auch. */
function stuecke(text: string): string[] {
	return teilschritte(zahlen_aus_worten(text.replace(/\s+/g, ' ').trim())).flatMap((s) => {
		const m = s.match(/^(.+?)[\s,]+(?:und\s+)?(?:jetzt|nun|dann|danach)\s+(?!(?:(?:noch|auch|gleich|einfach|alle)\s+)*(?:dazu|rein|hinein|hinzu|darüber|drüber|unter(?:heben|rühren|mischen)))(.+)$/iu);
		return m && (zutaten_lesen(kern(m[1])) || FERTIG.test(kern(m[1]))) ? [m[1], m[2]] : [s];
	});
}

/**
 * Welches Gewicht mit „Mehl“ gemeint ist: was am Ende des Sprechens liegt.
 * Hat es währenddessen jemand an der Waage bestätigt, ist sie auf null, und
 * gemeint ist das von eben (`dabei`). Was nur wieder herunterkam, nicht.
 */
export const gemeintes_gewicht = (liegt: Umgebung['liegt'], dabei: Umgebung['liegt'], tara_nr: number): Umgebung['liegt'] =>
	liegt ?? (dabei?.tara_nr !== undefined && dabei.tara_nr !== tara_nr ? dabei : null);

/**
 * Ein Verb oder Satz zu einem Gewicht, das schon in Schritt `da` stand: Tut
 * der bereits dasselbe, gehört es dorthin und beginnt nichts Neues. null: Es
 * ist nichts mehr zu tun.
 */
function zum_schritt(h: Handlung, da: Rezeptschritt | undefined): Handlung | null {
	if (!da || (h.art !== 'verb' && h.art !== 'satz') || h.schritt) return h;
	const verb = verb_des_satzes(da.text, da.zutaten.map((z) => z.name));
	const gesagt = h.art === 'verb' ? h.verb : h.text;
	if (!verb || ![verb.name, kurz_verb(da.text)].some((x) => falten(x) === falten(kurz_verb(gesagt)))) return h;
	if (h.art === 'verb') return null;
	return nur_verb(gesagt) ? (h.sekunden ? { art: 'zeit', schritt: da.id, sekunden: h.sekunden } : null) : { ...h, schritt: da.id, alt: da.text };
}

/**
 * Deutet alles der Reihe nach, jedes Stück auf dem Stand nach dem vorigen.
 * Angewendet wird hier nichts. `teile`: schon zerlegt.
 */
export function gesprochenes_deuten(gesagt: string | readonly string[], a: Aufnahme, k: Umgebung, jetzt = Date.now()): Gedeutet {
	const bekannte = new Set(k.bekannte.map(falten));
	const aus: Gedeutet = { handlungen: [], sicher: true, sagen: null };
	let liegt = k.liegt;
	/** Der Schritt, in dem das gemeinte Gewicht schon stand, bis zum nächsten Verb. */
	let schon_in: string | undefined;
	let schon = false;
	for (const stueck of typeof gesagt === 'string' ? stuecke(gesagt) : gesagt.flatMap(stuecke)) {
		const e = deuten(stueck, a, { ...k, liegt }, bekannte);
		if ('sagen' in e) {
			aus.sagen = e.sagen;
			// Danach weiß niemand mehr, worauf sich der Rest bezieht.
			break;
		}
		if (e.sicher === false) aus.sicher = false;
		for (const roh of e.handlungen) {
			let handlung = zum_schritt(roh, schritt_von(a.dokument, schon_in));
			if (roh.art === 'verb' || roh.art === 'satz') {
				schon_in = undefined;
				// Trägt die Waage dasselbe Gewicht gerade ein, weiß der Server so, wozu das Verb gehört.
				if (handlung && (handlung.art === 'verb' || handlung.art === 'satz') && !handlung.schritt && a.lage.jetzt?.beginn === null) handlung = { ...handlung, zu: a.lage.jetzt.schritt };
			}
			if (!handlung) continue;
			const id = neue_id();
			try {
				a = anwenden(a, handlung, id, jetzt);
			} catch (f) {
				if (f instanceof SchonEingetragen && handlung.art === 'wiegen') {
					// Das Gewicht steht schon da. Der Name gilt, wenn es noch keinen hat, und was danach gesagt ist, sowieso.
					const da = alle_zutaten(a.dokument).find((z) => z.id === a.lage.gewogen?.[(handlung as { tara_nr?: number }).tara_nr ?? -1]);
					schon_in = a.dokument.schritte.find((s) => s.zutaten.some((z) => z.id === da?.id))?.id;
					schon = true;
					liegt = null;
					if (!da || !ohne_namen(da.name) || !handlung.name) continue;
					const benennen: Handlung = { art: 'benennen', zutat: da.id, name: handlung.name };
					a = anwenden(a, benennen, id, jetzt);
					aus.handlungen.push({ id, handlung: benennen });
					continue;
				}
				if (!(f instanceof AufnahmeFehler)) throw f;
				return { ...aus, sagen: f.message };
			}
			if (handlung.art === 'wiegen') liegt = null;
			aus.handlungen.push({ id, handlung });
		}
	}
	if (schon && aus.handlungen.length === 0) aus.sagen ??= SCHON_EINGETRAGEN;
	return aus;
}
