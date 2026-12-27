/**
 * Ein getippter Satz wird ein Schritt (2026-12-23): „800 g Tomaten
 * dazugeben, 45 Minuten köcheln“ gibt die Zutat mit Menge, die Zeit und
 * den Satz „Tomaten dazugeben, 45 Minuten köcheln“. Die Menge steht
 * danach nur noch an der Zutat, sonst rechnete sie mit den Portionen
 * nicht mit.
 *
 * Eine Zutat ist eine Zahl, vielleicht eine Einheit und ein
 * großgeschriebenes Wort. Im Zweifel bleibt der Text, wie er ist.
 */
import { ZAHL_IM_TEXT, ZUM_MASS, einheit_lesen, falten, zahl_lesen } from './eingabe';
import { angaben_aus_text } from './schritt_details';

export type GeleseneZutat = { name: string; menge: number; einheit: string | null };
export type GelesenerSatz = {
	text: string;
	zutaten: GeleseneZutat[];
	/** Wo jede in `text` steht. */
	stellen: number[];
	/** Der Satz mit allen Mengen, und von wo bis wo darin Zahl und Einheit jeder Zutat stehen. */
	roh: string;
	bereiche: [number, number][];
	dauer_s: number | null;
	grad: number | null;
	hitze: string | null;
};

/** „10 min“, „5 Min.“, „2 Std.“, „1 h“: Eine Zahl vor einer Zeit ist nie eine Menge, gleich wie sie geschrieben ist. */
export const ZEIT = /^(?:s|sek(?:unden?)?|min(?:uten?)?|h|std|stunden?|tage?n?|wochen?)\.?$/iu;
/** In einem Rezept steht vor der Einheit auch das: „1 kleine Dose Mais“, „1 gute Prise Salz“. Es fällt weg, wie beim Import. */
const GROESSE = /^(?:(?:mittel)?(?:groß|klein)|gut)(?:e[nrs]?)?$/iu;
/** „3 Eier Größe M“, „Mehl Type 405“: gehört noch zur Zutat. */
const ZUSATZ = /^\s+(?:Type|Typ|Größe|Gr|Klasse|Sorte|Stufe)(?!\p{L})/u;
/** Hauptwörter nach einer Zahl, die keine Zutat sind. */
const KEINE_ZUTAT =
	/^(?:Sekunden?|Sek|Minuten?|Min|Stunden?|Std|Tagen?|Tage?|Wochen?|Grad|Uhr|Portion(?:en)?|Personen?|Schritt(?:e|en)?|Hälften?|Teilen?|Teile?|Stücken?|Stücke|Scheiben|Schichten|Kugeln?|Fladen|Mal|Zentimeter|Millimeter|Runden?|Blechen?|Bleche?|Form(?:en)?|Drittel|Viertel|Achtel|Nacht|Nächten?|Monate?n?|Jahre?n?)$/u;
/** „In 3 Stränge“, „in 2 Formen“: So viele Teile oder Gefäße, keine Zutat. „In 4 Paprikaschoten“ sind welche. */
const FORM_ODER_TEIL =
	/(?:str[äa]nge?|str[äa]ngen|teilst(?:ück|uck)\p{L}*|st[üu]cke?n?|streifen|w[üu]rfeln?|ringen?|spalten|stiften?|r[öo]schen|b[äa]llchen|rollen|bahnen|lagen|etagen|etappen|portionen|gruppen|dreiecken?|quadraten?|rechtecken?|rauten|p[äa]ckchen|formen?|f[öo]rmchen|mulden|gl[äa]sern?|sch[üu]sseln?|sch[äa]lchen|schalen|t[öo]pfen?|pfannen|tellern?|tassen|bechern?|backblechen?|durchg[äa]ngen?|minis?|laiben?|broten?|br[öo]tchen|platten|kreisen?|viertel|achtel)$/iu;
/** Danach wird geteilt, also zählt die Zahl Teile. */
const TEILT = /^[^.;]{0,25}?(?<!\p{L})(?:(?:auf|zer|ab)?teilen|(?:zer|auf|klein)?schneiden|zerlegen|trennen|portionieren|brechen|zupfen|formen)(?!\p{L})/iu;
const WORT = String.raw`\p{L}[\p{L}-]*`;
const STELLE = new RegExp(
	// „Stufe 6“ ist keine Menge, „oder 250 g Skyr“ keine Zutat, und in „2 oder 3“, „3 - 4“ und „2 x 400 g“ steht vor der Zahl schon eine.
	String.raw`(?<![\p{L}\d.,/–-])(?<!(?<!\p{L})(?:je|jeweils|pro|à|bis|auf|stufe|type|typ|oder|ersatzweise|alternativ|statt|anstatt)\s)(?<!\d\s*(?:oder|[x×–—-])\s*)(${ZAHL_IM_TEXT})\s*(${WORT}\.?(?:\s+${WORT}){0,4})(?![\p{L}])`,
	'giu'
);
/** Zwischen Zahl und Hauptwort steht höchstens eine Eigenschaft („rote Linsen“), keins von diesen. */
const KEINE_EIGENSCHAFT = /^(?:cm|mm|m|er|weitere[nrs]?|und|oder|mit|in|im|auf|bei|zu|zum|für|von|vom|bis|mal|x|gleich|der|die|das|den|dem)$/;
const HAUPTWORT = /^\p{Lu}[\p{L}-]+$/u;
/** „Daraus 8 Frikadellen formen“: Das kommt heraus, nicht hinein. */
const ERGIBT = /^[^.;,]{0,25}?(?<!\p{L})(?:formen|abstechen|ausstechen|drehen)(?!\p{L})/iu;
/** „1 Ei. Alles verkneten“, „500 g. Dann“: Hier endet der Satz. „1 Pck. Hefe“, „2 EL getr. Oregano“ sind Abkürzungen. */
const satz_endet = (wort: string) => wort.endsWith('.') && einheit_lesen(wort) === null && (HAUPTWORT.test(wort.slice(0, -1)) || einheit_lesen(wort.slice(0, -1)) !== null) && !/^(?:pck|pkg|stk|st|pr)\.$/i.test(wort);

/**
 * `vorher` ist der Satz, bevor ihn jemand geändert hat. Eine Zutat, deren
 * Menge schon da im Text stand, bleibt dort: „100 g Mehl einrühren, das
 * restliche Mehl zugeben“ sagt nicht, wie viel Mehl das Rezept braucht.
 * `lassen`: auch diese bleiben dort, gezählt in der Reihenfolge, in der sie
 * ohne `lassen` herauskämen (lib/satz_zutaten.ts).
 */
export function satz_lesen(eingabe: string, vorher = '', lassen: ReadonlySet<number> = new Set()): GelesenerSatz {
	const schon = new Set(vorher ? satz_lesen(vorher).zutaten.map((z) => falten(z.name)) : []);
	let nr = 0;
	const roh = eingabe.trim().replace(/\s+/g, ' ');
	const zutaten: GeleseneZutat[] = [];
	const stellen: number[] = [];
	const bereiche: [number, number][] = [];
	/** So viel ist bis hierher schon aus dem Satz heraus. */
	let kuerzer = 0;
	const text = roh.replace(STELLE, (ganz, zahl: string, folgt: string, wo: number) => {
		const menge = zahl_lesen(zahl);
		const worte = folgt.split(/(\s+)/);
		const ende = worte.findIndex(satz_endet);
		const dahinter = ende < 0 ? '' : `.${worte.splice(ende + 1).join('')}`;
		if (ende >= 0) worte[ende] = worte[ende].slice(0, -1);
		if (ZEIT.test(worte[0])) return ganz;
		let mass = 0;
		while (ZUM_MASS.test(worte[mass] ?? '') || GROESSE.test(worte[mass] ?? '')) mass += 2;
		if (mass > 0 && einheit_lesen(worte[mass] ?? '')) worte.splice(0, mass);
		const einheit = einheit_lesen(worte[0]);
		if (einheit) worte.splice(0, 2);
		// Danach die Eigenschaft, falls eine da ist, und das Hauptwort.
		const laenge = HAUPTWORT.test(worte[0] ?? '') ? 1 : 3;
		const teile = worte.slice(0, laenge);
		const haupt = teile[laenge - 1] ?? '';
		if (menge === null || !(menge > 0) || !HAUPTWORT.test(haupt) || KEINE_ZUTAT.test(haupt)) return ganz;
		if (laenge === 3 && KEINE_EIGENSCHAFT.test(teile[0])) return ganz;
		// „1 Klecks Schmand“: Ohne Einheit ist das erste Hauptwort ein Gebinde, das Styr nicht kennt. Der Satz bleibt, sonst fehlte der Schmand.
		const danach = worte.slice(laenge).join('') + dahinter + roh.slice(wo + ganz.length);
		if (!einheit && ERGIBT.test(danach)) return ganz;
		if (!einheit && /^\s+\p{Lu}/u.test(danach) && !ZUSATZ.test(danach)) return ganz;
		if (!einheit && /(?<!\p{L})in\s$/iu.test(roh.slice(0, wo)) && (FORM_ODER_TEIL.test(haupt) || TEILT.test(danach))) return ganz;
		const name = teile.join('');
		if (schon.has(falten(name)) || lassen.has(nr++)) return ganz;
		zutaten.push({ name, menge, einheit });
		stellen.push(wo - kuerzer);
		const bleibt = name + worte.slice(laenge).join('') + dahinter;
		bereiche.push([wo, wo + ganz.length - bleibt.length]);
		kuerzer += ganz.length - bleibt.length;
		return bleibt;
	});
	return {
		text: text.charAt(0).toLocaleUpperCase('de') + text.slice(1),
		zutaten,
		stellen,
		roh,
		bereiche,
		...angaben_aus_text(roh)
	};
}

/**
 * Dieselbe Stelle im geänderten Satz: hinter dem letzten Wort davor, das noch
 * dasteht. Sind Mengen heraus, bleibt der Cursor so zwischen seinen Wörtern.
 */
export function stelle_danach(alt: string, neu: string, stelle: number): number {
	const teile = (t: string) => [...t.toLocaleLowerCase('de').matchAll(/[\p{L}\d]+|[^\s\p{L}\d]/gu)];
	const danach = teile(neu);
	let i = 0;
	for (const [wort] of teile(alt.slice(0, stelle))) if (wort === danach[i]?.[0]) i++;
	return i === 0 ? 0 : danach[i - 1].index + danach[i - 1][0].length;
}

/** Endet der Text mitten in einer Zutat? Aus „500 g Zuck“ kann noch „Zucker“ werden. */
export const endet_in_zutat = (text: string, vorher = ''): boolean => satz_lesen(text, vorher).zutaten.some((z) => text.endsWith(z.name));
