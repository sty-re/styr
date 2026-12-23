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
import { ZAHL_IM_TEXT, einheit_lesen, falten, zahl_lesen } from './eingabe';
import { angaben_aus_text } from './schritt_details';

export type GeleseneZutat = { name: string; menge: number; einheit: string | null };
export type GelesenerSatz = {
	text: string;
	zutaten: GeleseneZutat[];
	dauer_s: number | null;
	grad: number | null;
	hitze: string | null;
};

/** Hauptwörter nach einer Zahl, die keine Zutat sind. */
const KEINE_ZUTAT =
	/^(?:Sekunden?|Sek|Minuten?|Min|Stunden?|Std|Tagen?|Tage?|Wochen?|Grad|Uhr|Portion(?:en)?|Personen?|Schritt(?:e|en)?|Hälften?|Teilen?|Teile?|Stücken?|Stücke|Scheiben|Schichten|Kugeln?|Fladen|Mal|Zentimeter|Millimeter|Runden?|Blechen?|Bleche?|Formen?|Drittel|Viertel|Achtel)$/u;
/** „In 3 Stränge“, „in 2 Formen“: So viele Teile oder Gefäße, keine Zutat. „In 4 Paprikaschoten“ sind welche. */
const FORM_ODER_TEIL =
	/(?:str[äa]nge?|str[äa]ngen|teilst(?:ück|uck)\p{L}*|st[üu]cke?n?|streifen|w[üu]rfeln?|ringen?|spalten|stiften?|r[öo]schen|b[äa]llchen|rollen|bahnen|lagen|etagen|etappen|portionen|gruppen|dreiecken?|quadraten?|rechtecken?|rauten|p[äa]ckchen|formen?|f[öo]rmchen|mulden|gl[äa]sern?|sch[üu]sseln?|sch[äa]lchen|schalen|t[öo]pfen?|pfannen|tellern?|tassen|bechern?|backblechen?|durchg[äa]ngen?|minis?|laiben?|broten?|br[öo]tchen|platten|kreisen?|viertel|achtel)$/iu;
/** Danach wird geteilt, also zählt die Zahl Teile. */
const TEILT = /^[^.;]{0,25}?(?<!\p{L})(?:(?:auf|zer|ab)?teilen|(?:zer|auf|klein)?schneiden|zerlegen|trennen|portionieren|brechen|zupfen|formen)(?!\p{L})/iu;
const WORT = String.raw`\p{L}[\p{L}-]*`;
const STELLE = new RegExp(
	String.raw`(?<![\p{L}\d.,/–-])(?<!(?<!\p{L})(?:je|jeweils|pro|à|bis|auf)\s)(${ZAHL_IM_TEXT})\s*(${WORT}\.?(?:\s+${WORT}){0,2})(?![\p{L}])`,
	'giu'
);
/** Zwischen Zahl und Hauptwort steht höchstens eine Eigenschaft („rote Linsen“), keins von diesen. */
const KEINE_EIGENSCHAFT = /^(?:cm|mm|m|und|oder|mit|in|im|auf|bei|zu|zum|für|von|vom|bis|mal|x|gleich|der|die|das|den|dem)$/;
const HAUPTWORT = /^\p{Lu}[\p{L}-]+$/u;

/**
 * `vorher` ist der Satz, bevor ihn jemand geändert hat. Eine Zutat, deren
 * Menge schon da im Text stand, bleibt dort: „100 g Mehl einrühren, das
 * restliche Mehl zugeben“ sagt nicht, wie viel Mehl das Rezept braucht.
 */
export function satz_lesen(eingabe: string, vorher = ''): GelesenerSatz {
	const schon = new Set(vorher ? satz_lesen(vorher).zutaten.map((z) => falten(z.name)) : []);
	const roh = eingabe.trim().replace(/\s+/g, ' ');
	const zutaten: GeleseneZutat[] = [];
	const text = roh.replace(STELLE, (ganz, zahl: string, folgt: string, wo: number) => {
		const menge = zahl_lesen(zahl);
		const worte = folgt.split(/(\s+)/);
		const einheit = einheit_lesen(worte[0]);
		if (einheit) worte.splice(0, 2);
		// Danach die Eigenschaft, falls eine da ist, und das Hauptwort.
		const laenge = HAUPTWORT.test(worte[0] ?? '') ? 1 : 3;
		const teile = worte.slice(0, laenge);
		const haupt = teile[laenge - 1] ?? '';
		if (menge === null || !(menge > 0) || !HAUPTWORT.test(haupt) || KEINE_ZUTAT.test(haupt)) return ganz;
		if (laenge === 3 && KEINE_EIGENSCHAFT.test(teile[0])) return ganz;
		if (!einheit && /(?<!\p{L})in\s$/iu.test(roh.slice(0, wo)) && (FORM_ODER_TEIL.test(haupt) || TEILT.test(`${worte.slice(laenge).join('')}${roh.slice(wo + ganz.length)}`))) return ganz;
		const name = teile.join('');
		if (schon.has(falten(name))) return ganz;
		zutaten.push({ name, menge, einheit });
		return name + worte.slice(laenge).join('');
	});
	return {
		text: text.charAt(0).toLocaleUpperCase('de') + text.slice(1),
		zutaten,
		...angaben_aus_text(roh)
	};
}
