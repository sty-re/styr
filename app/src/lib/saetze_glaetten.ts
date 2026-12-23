/**
 * Klarere Sätze für ein Rezept: die Prüfung der Vorschläge. Ein Vorschlag
 * darf nur anders klingen. Mengen, Zeiten, Hitze und Zutaten müssen genau
 * dieselben sein, sonst fällt er weg. Geschrieben werden die Vorschläge von
 * lib/server/saetze_glaetten.ts.
 *
 * Lieber geht ein guter Vorschlag verloren, als dass ein falscher
 * durchkommt.
 */
import { falten } from './eingabe';
import { namensvarianten } from './mehrzahl';
import { HOECHSTENS, alle_zutaten, type Rezeptdokument, type Rezeptschritt } from './rezept_dokument';
import { satz_lesen } from './satz_lesen';
import { angaben_aus_text, schritt_details } from './schritt_details';

export type Vorschlag = { id: string; alt: string; neu: string };

const ZAHLWORT = 'zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|fünfzehn|zwanzig|dreißig|halb\\p{L}*|anderthalb|eineinhalb|doppelt\\p{L}*|dritte\\p{L}*|viertel|drittel|hälfte|einmal|zweimal|dreimal';
const ZAHLEN = new RegExp(String.raw`\d+(?:[.,/]\d+)*|[½¼¾⅓⅔⅛]|(?<!\p{L})(?:${ZAHLWORT})(?!\p{L})`, 'giu');
/** Worte, die den Sinn umkehren oder begrenzen. Fehlt eins oder kommt eins dazu, sagt der Satz etwas anderes. */
const SINN = /(?<!\p{L})(?:nicht|kein\p{L}*|ohne|nie|niemals|nur|höchstens|mindestens|maximal|vorher|vor|bevor|bis|abgedeckt|zugedeckt|offen|geschlossen\p{L}*|deckel|kalt\p{L}*|warm\p{L}*|heiß\p{L}*|lauwarm\p{L}*|kochend\p{L}*|roh\p{L}*)(?!\p{L})/giu;
/** Womit ein Satz beginnen darf, ohne dass das Wort schon dastand. */
const ANFANG = new Set(
	'alle alles als am an anschließend auf aus bei bis da dabei dafür damit danach dann daraus darauf das dazu dem den der des die dies diese dieses ein eine einen einmal es für im in inzwischen ist jetzt mit nach nebenbei noch nun ob ohne sobald solange über und unter vom von vor während währenddessen wenn zu zuerst zuletzt zum zur zwischendurch'.split(' ')
);

const sortiert = (t: string, muster: RegExp) => [...t.matchAll(muster)].map((m) => m[0].toLocaleLowerCase('de')).sort().join('|');
const gleich = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const worte = (t: string) => [...t.matchAll(/\p{L}+/gu)].map((m) => ({ wort: m[0], anfang: /(?:^|[.!?:]\s+)[„"(]?$/.test(t.slice(0, m.index)) }));

/** Die Hauptwörter, die neu dazukamen. Am Satzanfang ist jedes Wort groß, dort genügt derselbe Stamm. */
function neue_hauptworte(alt: string, neu: string): string[] {
	const da = worte(alt).map((w) => falten(w.wort));
	const bekannt = (w: string) => da.includes(falten(w)) || namensvarianten(w.toLocaleLowerCase('de')).some((v) => da.includes(falten(v)));
	const stamm = (w: string) => da.some((x) => x.length >= 4 && falten(w).slice(0, 4) === x.slice(0, 4));
	return worte(neu)
		.filter(({ wort, anfang }) => /^\p{Lu}/u.test(wort) && !bekannt(wort) && !(anfang && (ANFANG.has(wort.toLocaleLowerCase('de')) || stamm(wort))))
		.map((w) => w.wort);
}

/** Sagt der neue Satz dasselbe wie der alte? `zutaten`: alle des Rezepts. */
export function sagt_dasselbe(alt: string, neu: string, zutaten: readonly { id: string; name: string }[]): boolean {
	if (!neu.trim() || /[\n<>]/.test(neu) || neu.length > HOECHSTENS.text || neu.length > alt.length * 2 + 60) return false;
	if (sortiert(alt, ZAHLEN) !== sortiert(neu, ZAHLEN) || sortiert(alt, SINN) !== sortiert(neu, SINN)) return false;
	if (!gleich(angaben_aus_text(alt), angaben_aus_text(neu))) return false;
	const suchen = zutaten.map((z) => ({ id: z.id, bezeichnung: z.name, menge: null, einheit: null }));
	const lesen = (t: string) => {
		const d = schritt_details(t, suchen);
		return [d.zutaten.map((z) => z.id).sort(), d.zeiten.map((z) => z.sekunden), d.hitze.map((h) => h.text), satz_lesen(t).zutaten.map((z) => [falten(z.name), z.menge, z.einheit]).sort()];
	};
	return gleich(lesen(alt), lesen(neu)) && neue_hauptworte(alt, neu).length === 0;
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
