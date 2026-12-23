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
import { einheit_lesen, menge_lesen } from './eingabe';
import { schritt_details } from './schritt_details';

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
const ZAHL = String.raw`\d+(?:[.,/]\d+)?(?:\s?[½¼¾⅓⅔⅛])?|[½¼¾⅓⅔⅛]`;
const WORT = String.raw`\p{L}[\p{L}-]*`;
const STELLE = new RegExp(
	String.raw`(?<![\p{L}\d.,/–-])(?<!(?<!\p{L})(?:je|jeweils|pro|à|bis|auf)\s)(${ZAHL})\s*(${WORT}\.?(?:\s+${WORT}){0,2})(?![\p{L}])`,
	'giu'
);
/** Zwischen Zahl und Hauptwort steht höchstens eine Eigenschaft („rote Linsen“), keins von diesen. */
const KEINE_EIGENSCHAFT = /^(?:cm|mm|m|und|oder|mit|in|im|auf|bei|zu|zum|für|von|vom|bis|mal|x|gleich|der|die|das|den|dem)$/;
const HAUPTWORT = /^\p{Lu}[\p{L}-]{2,}$/u;

export function satz_lesen(eingabe: string): GelesenerSatz {
	const roh = eingabe.trim().replace(/\s+/g, ' ');
	const zutaten: GeleseneZutat[] = [];
	const text = roh.replace(STELLE, (ganz, zahl: string, folgt: string) => {
		const menge = menge_lesen(zahl.replace(' ', ''));
		const worte = folgt.split(/(\s+)/);
		const einheit = einheit_lesen(worte[0]);
		if (einheit) worte.splice(0, 2);
		// Danach die Eigenschaft, falls eine da ist, und das Hauptwort.
		const laenge = HAUPTWORT.test(worte[0] ?? '') ? 1 : 3;
		const teile = worte.slice(0, laenge);
		const haupt = teile[laenge - 1] ?? '';
		if (menge === null || !(menge > 0) || !HAUPTWORT.test(haupt) || KEINE_ZUTAT.test(haupt)) return ganz;
		if (laenge === 3 && KEINE_EIGENSCHAFT.test(teile[0])) return ganz;
		const name = teile.join('');
		zutaten.push({ name, menge, einheit });
		return name + worte.slice(laenge).join('');
	});
	const d = schritt_details(roh, []);
	const ofen = d.hitze.find((h) => h.grad !== undefined);
	return {
		text: text.charAt(0).toLocaleUpperCase('de') + text.slice(1),
		zutaten,
		dauer_s: d.zeiten.length > 0 ? d.zeiten.reduce((summe, z) => summe + z.sekunden, 0) : null,
		grad: ofen?.grad ?? null,
		hitze: ofen ? (ofen.art ?? null) : (d.hitze[0]?.text ?? null)
	};
}
