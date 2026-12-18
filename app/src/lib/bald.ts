/**
 * Was bald abläuft (2026-12-18, styr-intern #86). Rein, ohne Server; die
 * Packungen liest `packungen_mit_datum()` in lib/server/bald.ts.
 *
 * Drei Stellen nutzen es:
 *
 * - **Kochvorschläge:** Rezepte, die etwas verbrauchen, das heute bis in
 *   `BALD_TAGE` Tagen abläuft, rücken in ihrem Abschnitt nach vorn
 *   („verbraucht Lauch · heute“). Jedes Datum zählt, egal welcher Art.
 *   Was schon vorbei ist, schlägt Styr nicht zum Kochen vor.
 * - **Morgenmitteilung:** heute und morgen, aber ohne MHD aus dem Code –
 *   danach ist die Ware oft noch gut. Von Hand eingetragene Daten zählen
 *   (im Vorrat steht fast nur so etwas).
 * - **Essensplan:** Hinweis unter dem Essen, wenn am geplanten Tag nicht
 *   mehr genug da ist, das dann noch gilt (`ablauf_vor()`).
 *
 * Styr bucht dabei nichts aus und setzt nichts auf die Liste.
 */
import { gleiche_einheit } from './menge';
import { haltbarkeit_text, type DatumArt } from './haltbarkeit';
import { tage_bis } from './termine';

/** „Bald“ heißt heute bis in so vielen Tagen. */
export const BALD_TAGE = 3;

/** Eine Packung (Charge) mit Datum, mit dem Namen ihres Lebensmittels. */
export type Packung = {
	lebensmittelId: string;
	name: string;
	einheit: string;
	menge: number;
	bis: Date;
	art: DatumArt | null;
	nurMonat: boolean;
};

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** Mittag des Tages `JJJJ-MM-TT` in Ortszeit: der Bezugspunkt für `tage_bis()`. */
export const als_jetzt = (tag: string) => new Date(`${tag}T12:00:00`);

/**
 * „heute“, „bis morgen“, „bis So“ (innerhalb einer Woche), sonst „bis
 * 28.12.“; nur der Monat bekannt: „bis Ende Dezember“.
 */
export function bis_wann(p: Pick<Packung, 'bis' | 'nurMonat'>, jetzt = new Date()): string {
	const d = new Date(p.bis);
	if (p.nurMonat) return `bis Ende ${MONATE[d.getUTCMonth()]}`;
	const tage = tage_bis(d, jetzt)!;
	if (tage === 0) return 'heute';
	if (tage === 1) return 'bis morgen';
	if (tage > 1 && tage < 7) return `bis ${WOCHENTAGE[d.getUTCDay()]}`;
	return `bis ${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.`;
}

const frueher = (a: Packung, b: Packung) => new Date(a.bis).getTime() - new Date(b.bis).getTime() || a.name.localeCompare(b.name, 'de');

/**
 * Je Lebensmittel die Packung, die als nächste abläuft, wenn das heute
 * bis in `tage` Tagen ist. Leere und schon abgelaufene zählen nicht.
 */
export function bald_je_lebensmittel(packungen: Packung[], jetzt = new Date(), tage = BALD_TAGE): Map<string, Packung> {
	const je = new Map<string, Packung>();
	for (const p of [...packungen].sort(frueher)) {
		if (!(p.menge > 0) || je.has(p.lebensmittelId)) continue;
		const t = tage_bis(new Date(p.bis), jetzt)!;
		if (t >= 0 && t <= tage) je.set(p.lebensmittelId, p);
	}
	return je;
}

/** „verbraucht Lauch · heute“, „verbraucht Quark und Sahne · bis morgen“: früheste zuerst, höchstens zwei Namen. */
export function verbraucht_text(bald: Packung[], jetzt = new Date()): string | null {
	if (bald.length === 0) return null;
	const sortiert = [...bald].sort(frueher);
	const namen = sortiert.map((p) => p.name);
	const wer = namen.length <= 2 ? namen.join(' und ') : `${namen.slice(0, 2).join(', ')} und ${namen.length - 2} mehr`;
	return `verbraucht ${wer} · ${bis_wann(sortiert[0], jetzt)}`;
}

/**
 * Für die Morgenmitteilung: Namen, die heute und morgen ablaufen,
 * jedes Lebensmittel einmal, an seinem frühesten Tag. Ohne MHD aus dem
 * Code und ohne nur bekannten Monat (das Monatsende ist kein Tag, an dem
 * etwas abläuft).
 */
export function morgen_bald(packungen: Packung[], jetzt = new Date()): { heute: string[]; morgen: string[] } {
	const zaehlt = packungen.filter((p) => p.art !== 'mhd' && !p.nurMonat);
	const je = bald_je_lebensmittel(zaehlt, jetzt, 1);
	const heute: string[] = [];
	const morgen: string[] = [];
	for (const p of [...je.values()].sort(frueher)) (tage_bis(new Date(p.bis), jetzt) === 0 ? heute : morgen).push(p.name);
	return { heute, morgen };
}

/** Eine Zutat eines geplanten Essens. */
export type PlanZutat = { lebensmittelId: string; name: string; menge: number | null; einheit: string | null };

/**
 * Hinweis für ein Essen am Tag `tag` (`JJJJ-MM-TT`): Zutaten, für die am
 * Tag nicht mehr genug da ist, das dann noch gilt, obwohl heute genug da
 * ist. Gezählt wird in der Einheit der Zutat (Styr rechnet nicht um);
 * Packungen ohne Datum gelten immer. Gibt „Mozzarella läuft vorher ab ·
 * bis So“ zurück, oder für schon Vorbeies den Wortlaut der Vorratsseite
 * („Paprika: MHD seit 2 Tagen über“). Null, wenn alles passt.
 *
 * `ohne_datum`: Bestand ohne Datum je Lebensmittel und Einheit, aus
 * `vorrat.menge` minus der Packungen mit Datum.
 */
export function ablauf_vor(
	zutaten: PlanZutat[],
	tag: string,
	packungen: Packung[],
	ohne_datum: { lebensmittelId: string; einheit: string; menge: number }[],
	jetzt = new Date()
): string | null {
	const am_tag = als_jetzt(tag);
	if (tage_bis(am_tag, jetzt)! < 0) return null; // Vergangenes kocht niemand mehr.
	const passt = (e: string, z: PlanZutat) => z.einheit === null || gleiche_einheit(e, z.einheit);
	const treffer: { name: string; p: Packung }[] = [];
	for (const z of zutaten) {
		const eigene = packungen.filter((p) => p.lebensmittelId === z.lebensmittelId && p.menge > 0 && passt(p.einheit, z));
		const vorher = eigene.filter((p) => tage_bis(new Date(p.bis), am_tag)! < 0).sort(frueher);
		if (vorher.length === 0) continue;
		const ohne = ohne_datum.filter((o) => o.lebensmittelId === z.lebensmittelId && passt(o.einheit, z)).reduce((s, o) => s + o.menge, 0);
		const gilt = ohne + eigene.filter((p) => !vorher.includes(p)).reduce((s, p) => s + p.menge, 0);
		const genug = z.menge === null ? gilt > 0 : gilt >= z.menge;
		if (!genug) treffer.push({ name: z.name, p: vorher[0] });
	}
	if (treffer.length === 0) return null;
	treffer.sort((a, b) => frueher(a.p, b.p));
	const erster = treffer[0];
	if (tage_bis(new Date(erster.p.bis), jetzt)! < 0) {
		const text = haltbarkeit_text({ bis: erster.p.bis, art: erster.p.art, nurMonat: erster.p.nurMonat }, jetzt);
		return `${erster.name}: ${text ?? 'Datum vorbei'}${treffer.length > 1 ? ` (und ${treffer.length - 1} mehr)` : ''}`;
	}
	const namen = treffer.map((t) => t.name);
	const wer = namen.length <= 2 ? namen.join(' und ') : `${namen.slice(0, 2).join(', ')} und ${namen.length - 2} mehr`;
	return `${wer} ${namen.length === 1 ? 'läuft' : 'laufen'} vorher ab · ${bis_wann(erster.p, jetzt)}`;
}
