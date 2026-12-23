/**
 * Klarere Sätze für ein Rezept: die Prüfung der Vorschläge. Ein Vorschlag
 * darf nur anders klingen. Mengen, Zeiten, Hitze und Zutaten müssen genau
 * dieselben sein, sonst fällt er weg. Geschrieben werden die Vorschläge von
 * lib/server/saetze_glaetten.ts.
 *
 * Geprüft wird Wort für Wort, nicht nur, was Styr als Zutat kennt: Steht
 * „Pfeffer“ nur im Satz, weiß sonst niemand, dass er fehlt. Dazukommen und
 * wegfallen dürfen allein Füllwörter und Wörter wie „dazugeben“.
 *
 * Lieber geht ein guter Vorschlag verloren, als dass ein falscher
 * durchkommt.
 */
import { einheit_lesen, falten } from './eingabe';
import { namensvarianten } from './mehrzahl';
import { HOECHSTENS, alle_zutaten, type Rezeptdokument, type Rezeptschritt } from './rezept_dokument';
import { satz_lesen } from './satz_lesen';
import { angaben_aus_text, schritt_details } from './schritt_details';
import { kennt_verb } from './verben';
import { wortzahl } from './zahlworte';

export type Vorschlag = { id: string; alt: string; neu: string };

const menge = (t: string) => new Set(t.split(' '));
/** Sagen nichts über das Kochen. */
const FUELLWORT = menge(
	'der die das den dem des dann danach anschliessend nun jetzt so noch mal halt eben auch schon und in im mit fur zu zum zur bei beim an am auf dazu rein hinein hinzu es sie man ich wir hab habe haben wird werden wurde ist sind lassen'
);
/** „Dazu tun“ und „dazugeben“ sind dasselbe. Zählen als ein Wort: `geben`. */
const GEBEN = /^(?:(?:da|hin)?zu|r?ein|hinein)?(?:geben|tun|fugen|machen|gib|gebe|gebt)$/;
/** Hauptwörter, bei denen gleich ist, ob sie vor oder nach einer Zutat stehen. */
const DRUMHERUM = /^(?:back)?(?:ofen|herd|pfanne|topf|schussel|hitze|umluft|ober|unterhitze|oberhitze|deckel|minuten?|stunden?|sekunden?|grad)$/;
/** Nach diesen Einheiten ist eine Zahl eine Zeit oder Temperatur, keine Menge. */
const ZEITWORT = /^(?:sek|sekunden?|min|minuten?|std|stunden?|tage?n?)$/;
const BRUCHWORT = /^(?:halb\p{L}*|anderthalb|\p{L}+einhalb|doppelt\p{L}*|dritte\p{L}*|viertel|dreiviertel|drittel|achtel|halfte|(?:ein|zwei|drei)mal|dutzend|paar)$/u;

type Wort = { art: 'wort'; w: string; gross: boolean; satz: number };
type Zahl = { art: 'zahl'; wert: string; einheit: string; grad: boolean; satz: number };

/** Ein Satz als Folge von Wörtern und Zahlen mit ihrer Einheit. */
function zerlegen(t: string): (Wort | Zahl)[] {
	const roh = [...t.matchAll(/\d+(?:[.,/]\d+)*|[½¼¾⅓⅔⅛]|°\s*C?|\p{L}+|[.!?;:]/gu)].map((m) => m[0]);
	const aus: (Wort | Zahl)[] = [];
	let satz = 0;
	for (let i = 0; i < roh.length; i++) {
		const x = roh[i];
		if (/^[.!?;:]$/.test(x)) {
			// „10 Min. backen“ geht weiter, „umrühren. Salzen“ nicht.
			if (aus.at(-1)?.art === 'wort') satz++;
			continue;
		}
		if (x.startsWith('°')) continue;
		const w = falten(x);
		const folgt = falten(roh[i + 1] ?? '');
		const eins = /^eine?[nrms]?$/.test(w);
		const einheit = einheit_lesen(roh[i + 1] ?? '') ?? (ZEITWORT.test(folgt) ? folgt.slice(0, 2) : null);
		// „Ein“ zählt vor einer Einheit und vor einem Hauptwort, das kein Topf ist: „eine Zwiebel“, nicht „in einer Pfanne“.
		const zaehlt = eins && (einheit !== null || (/^\p{Lu}/u.test(roh[i + 1] ?? '') && !DRUMHERUM.test(folgt)));
		if (/^[\d½¼¾⅓⅔⅛]/.test(x) || BRUCHWORT.test(w) || zaehlt || (!eins && wortzahl(x) !== null)) {
			const grad = folgt.startsWith('°') || folgt === 'grad';
			aus.push({ art: 'zahl', wert: eins ? 'ein' : w, einheit: grad ? '°' : (einheit ?? ''), grad, satz });
			if (einheit !== null || grad) i++;
		} else if (!eins) aus.push({ art: 'wort', w: GEBEN.test(w) ? 'geben' : w, gross: /^\p{Lu}/u.test(x), satz });
	}
	return aus;
}

const stamm = (w: string) => w.replace(/(?:en|ern|eln|er|es|em|e|n|t|s)$/, '');
/** Dasselbe Wort, höchstens anders gebeugt: „Zwiebel“ und „Zwiebeln“, „schneide“ und „schneiden“. Nicht „Butter“ und „Butterschmalz“. */
function gleiches(a: string, b: string): boolean {
	if (a === b || namensvarianten(a).some((v) => falten(v) === b)) return true;
	const [x, y] = [stamm(a), stamm(b)];
	return x.length >= 3 && x === y;
}
const fuellt = (w: string) => FUELLWORT.has(w) || w === 'geben';
const tut = (w: string) => w !== 'geben' && !FUELLWORT.has(w) && (kennt_verb(w) || /.{2}(?:en|ern|eln)$/.test(w));

/** Fehlt in `b` ein Wort aus `a`, das etwas sagt? Jedes zählt so oft, wie es dasteht. */
function etwas_fehlt(a: readonly Wort[], b: readonly Wort[]): boolean {
	const da = b.map((x) => x.w);
	/** „Klein schneiden“ und „kleinschneiden“: zwei Wörter hier sind eins dort. */
	const zusammen = (x: readonly Wort[], y: readonly string[], w: string) =>
		x.some((_, i) => i > 0 && (x[i - 1].w === w || x[i].w === w) && y.includes(x[i - 1].w + x[i].w));
	const getrennt = (x: readonly Wort[], w: string) => x.some((_, i) => i > 0 && x[i - 1].w + x[i].w === w);
	return a.some(({ w }) => {
		if (fuellt(w) || zusammen(a, b.map((x) => x.w), w) || getrennt(b, w)) return false;
		const j = da.findIndex((x) => gleiches(w, x));
		if (j >= 0) da.splice(j, 1);
		return j < 0;
	});
}

const gleich = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Die Zahlen, jede mit dem, was in ihrer Zeit oder mit ihrer Menge getan wird: dem nächsten Verb im selben Satz, sonst dem davor. */
function zahlen(teile: readonly (Wort | Zahl)[], grad: boolean): string[] {
	return teile.flatMap((z, i) => {
		if (z.art !== 'zahl' || z.grad !== grad) return [];
		const verb = (liste: readonly (Wort | Zahl)[]) => liste.find((x): x is Wort => x.art === 'wort' && x.satz === z.satz && !x.gross && tut(x.w))?.w;
		return [`${z.wert}|${z.einheit}|${stamm(verb(teile.slice(i + 1)) ?? verb(teile.slice(0, i).reverse()) ?? '')}`];
	});
}

/** Sagt der neue Satz dasselbe wie der alte? `zutaten`: alle des Rezepts. */
export function sagt_dasselbe(alt: string, neu: string, zutaten: readonly { id: string; name: string }[]): boolean {
	if (!neu.trim() || /[\n<>]/.test(neu) || neu.length > HOECHSTENS.text || neu.length > alt.length * 2 + 60) return false;
	if (!gleich(angaben_aus_text(alt), angaben_aus_text(neu))) return false;
	const suchen = zutaten.map((z) => ({ id: z.id, bezeichnung: z.name, menge: null, einheit: null }));
	const lesen = (t: string) => {
		const d = schritt_details(t, suchen);
		return [d.zutaten.map((z) => z.id).sort(), d.zeiten.map((z) => z.sekunden), d.hitze.map((h) => h.text), satz_lesen(t).zutaten.map((z) => [falten(z.name), z.menge, z.einheit]).sort()];
	};
	if (!gleich(lesen(alt), lesen(neu))) return false;

	const [a, b] = [zerlegen(alt), zerlegen(neu)];
	const nur_worte = (x: readonly (Wort | Zahl)[]) => x.filter((y): y is Wort => y.art === 'wort');
	const [wa, wb] = [nur_worte(a), nur_worte(b)];
	if (etwas_fehlt(wa, wb) || etwas_fehlt(wb, wa)) return false;
	if (!gleich(zahlen(a, false), zahlen(b, false)) || !gleich(zahlen(a, true), zahlen(b, true))) return false;

	// Was wozu gehört, sagt die Reihenfolge. Groß ist ein Hauptwort sicher nur mitten im Satz, dann gilt es für beide Sätze.
	const hauptworte = [wa, wb].flatMap((s) => s.filter((x, i) => x.gross && s[i - 1]?.satz === x.satz).map((x) => x.w));
	const kennt = new Set(zutaten.flatMap((z) => falten(z.name).split(/[^\p{L}]+/u)));
	const ist_ding = (w: string) => !DRUMHERUM.test(w) && (hauptworte.some((h) => gleiches(h, w)) || [...kennt].some((k) => k.length > 1 && gleiches(k, w)));
	const mehrere = a.filter((x) => x.art === 'zahl' && !x.grad).length > 1;
	const folge = (x: readonly (Wort | Zahl)[]) => x.flatMap((y) => (y.art === 'wort' ? (ist_ding(y.w) ? [stamm(y.w)] : []) : mehrere && !y.grad ? [`${y.wert}|${y.einheit}`] : []));
	return gleich(folge(a), folge(b));
}

/** Welche Schritte sich glätten lassen. Ein eingesetztes Rezept hat keinen eigenen Satz. */
export const glaettbar = (d: Pick<Rezeptdokument, 'schritte'>): Rezeptschritt[] => d.schritte.filter((s) => s.text.trim() && !s.unterrezept);

const ohne_ende = (t: string) => t.trim().replace(/[.!?]+$/, '');

/** Aus dem, was das Modell geschrieben hat, die brauchbaren Vorschläge. `verworfen` zählt, was etwas anderes sagte. */
export function vorschlaege_pruefen(d: Pick<Rezeptdokument, 'schritte' | 'zutaten'>, neue: ReadonlyMap<string, string>): { vorschlaege: Vorschlag[]; verworfen: number } {
	const zutaten = alle_zutaten(d);
	const vorschlaege: Vorschlag[] = [];
	let verworfen = 0;
	for (const s of glaettbar(d)) {
		const neu = neue.get(s.id)?.trim();
		// Nur ein Punkt am Ende ist keinen Vorschlag wert.
		if (!neu || ohne_ende(neu) === ohne_ende(s.text)) continue;
		if (sagt_dasselbe(s.text, neu, zutaten)) vorschlaege.push({ id: s.id, alt: s.text, neu });
		else verworfen++;
	}
	return { vorschlaege, verworfen };
}

/** Setzt Vorschläge ein, wo der Satz noch derselbe ist wie beim Fragen. Nur der Text ändert sich. */
export function vorschlaege_annehmen(d: Rezeptdokument, vorschlaege: readonly Vorschlag[]): Rezeptdokument {
	const je_schritt = new Map(vorschlaege.map((v) => [v.id, v]));
	return { ...d, schritte: d.schritte.map((s) => (je_schritt.get(s.id)?.alt === s.text ? { ...s, text: je_schritt.get(s.id)!.neu } : s)) };
}
