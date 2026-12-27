/**
 * Mengen auf andere Portionen umrechnen (2026-12-23). Zeiten und
 * Temperaturen rechnet Styr nie um: Doppelt so viel Teig ruht nicht
 * doppelt so lang.
 *
 * Gerundet wird auf das, was man abmessen kann: Gramm und Milliliter auf
 * ganze, unter 10 auf eine Nachkommastelle, Gezähltes auf halbe, unter
 * 1 auf viertel. Aus etwas wird dabei nie nichts.
 */
import { ZAHL_IM_TEXT, einheit_lesen, zahl_lesen } from './eingabe';
import { namensvarianten } from './mehrzahl';
import { einheit_fuer, gleiche_einheit, zahl_zeigen } from './menge';
import { schritt_details } from './schritt_details';

const auf = (x: number, schritt: number) => Math.round(x / schritt) * schritt;

function runden(menge: number, einheit: string | null): number {
	const e = (einheit ?? '').trim().toLowerCase();
	let gerundet: number;
	if (e === 'g' || e === 'ml') gerundet = menge < 10 ? auf(menge, 0.1) : Math.round(menge);
	else if (e === 'kg' || e === 'l') gerundet = auf(menge, 0.001);
	else if (e === 'cl' || e === 'dl') gerundet = auf(menge, 0.1);
	else gerundet = menge < 1 ? auf(menge, 0.25) : auf(menge, 0.5);
	return Number((gerundet > 0 ? gerundet : menge).toFixed(3));
}

export function menge_umrechnen(menge: number, einheit: string | null, faktor: number): number {
	return faktor === 1 ? menge : runden(menge * faktor, einheit);
}

/** Dieselbe Zutat in anderer Menge. Was nicht mitrechnet, bleibt. */
export function zutat_umrechnen<Z extends { menge: number | null; einheit: string | null; skaliert: boolean }>(z: Z, faktor: number): Z {
	return z.menge === null || !z.skaliert || faktor === 1 ? z : { ...z, menge: menge_umrechnen(z.menge, z.einheit, faktor) };
}

/** „Ich habe 730 g Mehl“, im Rezept stehen 500: der Faktor fürs ganze Rezept, oder null. */
export function faktor_nach_zutat(vorhanden: number, im_rezept: number | null): number | null {
	if (im_rezept === null || !(im_rezept > 0) || !(vorhanden > 0) || !Number.isFinite(vorhanden)) return null;
	return vorhanden / im_rezept;
}

/* --- Mengen, die noch im Text stehen -------------------------------- */

const EINHEITEN =
	'kg|g|Gramm|Kilo|ml|cl|dl|l|Liter|EL|TL|Esslöffel|Teelöffel|Msp\\.|Prisen?|Stück|Dosen?|Packung(?:en)?|Päckchen|Becher|Zehen?|Bund|Scheiben?|Tassen?|Gläser|Glas|Flaschen?|Zweige?|Stangen?';
/** „je 100 g“ ist die Größe eines Stücks. Die bleibt, es werden mehr Stücke. */
const TEXTMENGE = new RegExp(
	String.raw`(?<![\p{L}\d.,/])(?<je>(?:[Jj]e|[Jj]eweils|[Pp]ro|à)\s+(?:ca\.\s+|etwa\s+)?)?(?<von>${ZAHL_IM_TEXT})(?:(?<strich>\s*(?:–|-|bis)\s*)(?<bis>${ZAHL_IM_TEXT}))?(?<luecke>\s*)(?<einheit>${EINHEITEN})(?![\p{L}])`,
	'gu'
);
const KLEIN: Record<string, string> = { Gramm: 'g', Kilo: 'kg', Liter: 'l' };

/**
 * Auch das sind Größen (2026-12-27): „12 Kugeln zu 80 g formen“, aber nicht
 * „zu 200 g Mehl geben“, „125 g Nudeln pro Person“, „in einem 5 l Topf“ und
 * „den 1 l-Messbecher“.
 */
const STUECKE =
	'kugeln? klöße?n? klößchen knödeln? bällchen stücke?n? portionen teiglinge?n? teile?n? laibe?n? fladen brötchen semmeln röllchen rollen rouladen scheiben frikadellen buletten taler kekse?n? plätzchen würfeln? streifen schnitzeln? steaks filets medaillons koteletts schnecken hörnchen häufchen nocken spieße?n? puffern? patties strängen? pizzen ballen zöpfen? baguettes brezeln gnocchi gläsern? flaschen tassen schälchen förmchen bechern?';
const STUECK_DAVOR = new RegExp(
	// „12 Kugeln zu“ ist gezählt, „in Kugeln zu“, „Teigkugeln zu“ sind auch welche. „Einen Braten von 1,5 kg“ und „mit Brühe zu 1 l auffüllen“ sind keine.
	String.raw`(?:\d\s+(?!(?:${EINHEITEN})\s)(?:\p{Ll}+\s+)?\p{Lu}[\p{L}-]*|(?<!\p{L})\p{L}*(?:${STUECKE.split(' ').map((w) => `[${w[0].toUpperCase()}${w[0]}]${w.slice(1)}`).join('|')}))\s+(?:zu|von)\s+(?:(?:ca\.|etwa)\s+)?$`,
	'u'
);
/** „1 Soße von 1 l auf 500 ml reduzieren“: Das ist keine Größe, beides rechnet mit. */
const AUF_DANACH = /^\s+(?:bis\s+)?auf\s+(?:(?:ca\.|etwa)\s+)?\d/u;
const ZUTAT_DANACH = /^\s+\p{Lu}/u;
const PRO_DANACH = /^(?:\s+\p{L}[\p{L}-]*){0,2}\s+(?:pro|je)\s+\p{Lu}/u;
const GEFAESS_DANACH = /^(?:-\p{L}|\s+\p{L}*(?:topf|schüssel|form|kanne|krug|becher|kessel|eimer|gefäß|bräter|glas|gläser)(?!\p{L}))/iu;
const ist_groesse = (davor: string, danach: string) =>
	(STUECK_DAVOR.test(davor) && !ZUTAT_DANACH.test(danach) && !AUF_DANACH.test(danach)) || PRO_DANACH.test(danach) || GEFAESS_DANACH.test(danach);

/** „3 Eier“, „2 große Zwiebeln“. */
const GEZAEHLT = new RegExp(String.raw`(?<![\p{L}\d.,/–-])(${ZAHL_IM_TEXT})(\s+(?:\p{Ll}+\s+)?)(\p{Lu}[\p{L}-]*)`, 'gu');

type Fest = { name: string; menge: number | null; einheit: string | null };
const gemeint_ist = (wort: string, z: Fest) => schritt_details(wort, [{ id: '', bezeichnung: z.name, menge: z.menge, einheit: z.einheit }]).zutaten.length > 0;

/**
 * „200 ml Wasser angießen“ für die doppelte Menge: „400 ml Wasser
 * angießen“. `fest` sind Zutaten, die nicht mitrechnen: Ihre Menge bleibt
 * auch im Satz stehen. `gezaehlt` sind die, die mitrechnen: „3 Eier“ nennt
 * keine Einheit und zählt nur mit, wenn eine davon genau das sagt, oder alle
 * im Satz zusammen: „2 Eier trennen, 1 Ei verquirlen“ sind die 3 der Zeile.
 * `ganz` ist der Satz, zu dem `text` gehört, wenn darin schon etwas fehlt.
 */
export function text_umrechnen(text: string, faktor: number, fest: readonly Fest[] = [], gezaehlt: readonly Fest[] = [], ganz_satz = text): string {
	if (faktor === 1) return text;
	const mit_einheit = text.replace(TEXTMENGE, (ganz, ...rest) => {
		const g = rest.at(-1) as Record<string, string | undefined>;
		const stelle = rest.at(-3) as number;
		const dahinter = text.slice(stelle + ganz.length);
		if (g.je || ist_groesse(text.slice(0, stelle), dahinter)) return ganz;
		const danach = dahinter.match(/^\s*(?:\p{L}[\p{L}-]*\s*){1,2}/u)?.[0] ?? '';
		const gemeint = fest.filter((z) => gemeint_ist(danach, z));
		if (gemeint.some((z) => z.menge === null || (z.menge === zahl_lesen(g.von!) && gleiche_einheit(z.einheit, einheit_lesen(g.einheit!) ?? g.einheit!)))) return ganz;
		const einheit = KLEIN[g.einheit!] ?? g.einheit!;
		const neu = (z: string | undefined) => {
			const n = z === undefined ? null : zahl_lesen(z);
			return n === null ? null : menge_umrechnen(n, einheit, faktor);
		};
		const von = neu(g.von);
		const bis = neu(g.bis);
		if (von === null || (g.bis !== undefined && bis === null)) return ganz;
		// „1 Prise“ wird „2 Prisen“.
		return `${zahl_zeigen(von)}${bis === null ? '' : `${g.strich}${zahl_zeigen(bis)}`}${g.luecke}${einheit_fuer(bis ?? von, g.einheit!)}`;
	});
	const stueck = gezaehlt.filter((z) => z.menge !== null && (z.einheit === null || gleiche_einheit(z.einheit, 'Stück')));
	if (stueck.length === 0) return mit_einheit;
	const im_satz = [...ganz_satz.matchAll(GEZAEHLT)].map((m) => ({ n: zahl_lesen(m[1]) ?? 0, wort: m[3] }));
	const zusammen = new Map(stueck.map((x) => [x, im_satz.filter((m) => gemeint_ist(m.wort, x)).reduce((s, m) => s + m.n, 0)]));
	return mit_einheit.replace(GEZAEHLT, (ganz, zahl: string, dazwischen: string, wort: string) => {
		const n = zahl_lesen(zahl);
		const z = stueck.find((x) => (x.menge === n || x.menge === zusammen.get(x)) && gemeint_ist(wort, x));
		if (n === null || !z) return ganz;
		const neu = menge_umrechnen(n, 'Stück', faktor);
		// „1 Ei“ wird „2 Eier“, wenn die Zutat so heißt. Mehrzahlen bildet Styr nicht selbst.
		const name = z.name.split(/\s+/).at(-1)!;
		const passt = (neu === 1) === (name.length < wort.length) && namensvarianten(wort).includes(name.toLowerCase());
		return `${zahl_zeigen(neu)}${dazwischen}${passt && (n === 1) !== (neu === 1) ? name : wort}`;
	});
}

type Zeile = Fest & { lebensmittelId: string | null; skaliert: boolean };

/**
 * Der Satz eines Schritts für andere Portionen, passend zu den Zutatzeilen,
 * die er vorher hatte. `alle` sind die des ganzen Rezepts.
 */
export function satz_umrechnen(s: { text: string; zutaten: readonly Zeile[] }, faktor: number, alle: readonly Zeile[], ganz = s.text): string {
	const rechnet_mit = (z: Zeile) => s.zutaten.some((x) => x.skaliert && (x.lebensmittelId ? x.lebensmittelId === z.lebensmittelId : x.name === z.name));
	// Rechnet die Zutat an diesem Schritt nicht mit, bleibt jede Menge davon stehen, auch „davon 50 g“. Von denen anderer Schritte nur genau ihre.
	const fest = alle.flatMap((z) => (z.skaliert || (rechnet_mit(z) && !s.zutaten.includes(z)) ? [] : [s.zutaten.includes(z) && !rechnet_mit(z) ? { ...z, menge: null } : z]));
	return text_umrechnen(s.text, faktor, fest, s.zutaten.filter((z) => z.skaliert), ganz);
}

/** „200 g“, „2 Zwiebeln“, und bei „2 rote Zwiebeln“ dahinter noch das Hauptwort, das beim Rechnen seine Mehrzahl bekommt. */
const MIT_WORT = new RegExp(String.raw`((?:${ZAHL_IM_TEXT})(?:\s*(?:–|-|bis)\s*(?:${ZAHL_IM_TEXT}))?(?:\s*\p{L}+)?)((?<=\s\p{Ll}+)\s+\p{Lu}[\p{L}-]*)?`, 'gu');

/**
 * Und zurück. `gerechnet` ist der Satz, wie er aus `damals` entstanden ist, und
 * `s` der, den jemand daraus gemacht hat. Was er nicht angefasst hat, steht
 * danach genau wie damals da, denn beim Rechnen ist gerundet: „1,13 l“ waren
 * 1,5 l, „0,75 Eier“ ein Ei.
 */
export function satz_zurueckrechnen(s: { text: string; zutaten: readonly Zeile[] }, faktor: number, alle: readonly Zeile[], gerechnet: string, damals: string): string {
	const [jetzige, alte] = [gerechnet, damals].map((t) => [...t.matchAll(MIT_WORT)].map(([, menge, hauptwort = '']) => ({ menge, hauptwort })));
	const behalten: string[] = [];
	const genommen = new Set<number>();
	let ab = 0;
	const text = s.text.replace(MIT_WORT, (ganz, menge: string, hauptwort = '') => {
		const passt = (x: { menge: string }, nr: number) => x.menge === menge && !genommen.has(nr);
		// Der Reihe nach, und wer zwei Teile vertauscht hat, findet seine davor.
		const weiter = jetzige.findIndex((x, nr) => nr >= ab && passt(x, nr));
		const i = jetzige.length !== alte.length ? -1 : weiter >= 0 ? weiter : jetzige.findIndex(passt);
		if (i < 0) return ganz;
		genommen.add(i);
		ab = i + 1;
		// Ein Zeichen, das in keinem Satz vorkommt, hält so lange den Platz.
		return String.fromCodePoint(0xe000 + behalten.push(alte[i].menge + (hauptwort === jetzige[i].hauptwort ? alte[i].hauptwort : hauptwort)) - 1);
	});
	return satz_umrechnen({ ...s, text }, faktor, alle, s.text).replace(/[\ue000-\uf8ff]/g, (c) => behalten[c.codePointAt(0)! - 0xe000]);
}
