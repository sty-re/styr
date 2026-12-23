/**
 * Ein Rezept aus freiem Text, ohne Modell: eingefügt aus einer Mail, einer
 * Notiz oder einem Chat, oder gesprochen. Name, Portionen, Zutatenliste und
 * Zubereitung erkennt Styr an der Form der Zeilen. Ohne Zutatenliste stehen
 * die Mengen in den Sätzen, dann liest sie `satz_lesen()` dort.
 *
 * Im Zweifel ist eine Zeile ein Schritt: So geht nichts verloren.
 */
import { abschrift_auswerten, type Abschrift, type Gelesen } from './gelesen';
import { handlungen } from './kochschritte';

const ZUTATEN = /^(?:die\s+)?zutaten(?:liste)?(?:\s*[(:–-]|\s+für\b|\s*$)/i;
const ZUBEREITUNG = /^(?:die\s+)?(?:zubereitung|anleitung|arbeitsschritte|schritte|und\s+so\s+geht['’]?s|so\s+geht['’]?s)\s*:?\s*$/i;
const PORTIONEN = /(?<![\d,.])(\d{1,2})\s*(?:[-–]\s*\d{1,2}\s*)?(?:Portion(?:en)?|Person(?:en)?|Pers\.)(?!\p{L})/iu;
const AUFZAEHLUNG = /^[-–—•*·▪◦☐□]\s*/;
const NUMMER = /^\d{1,2}[.)](?!\d)\s+/;
const MENGE_VORN = /^(?:\d|[½¼¾⅓⅔⅛]|(?:eine?n?|etwas|ca\.|etwa|einige)\s)/i;
/** „Für den Teig:“ innerhalb der Zutaten. */
const GRUPPE = /^[^.!?]{1,50}:$/;
/** So lang ist keine Zutatenzeile mehr. */
const ZUTAT_HOECHSTENS = 90;

/** Hinten ein Verb („2 Zwiebeln schälen“): Das ist ein Schritt. */
const TAETIGKEIT = /\s\p{Ll}{2,}(?:en|ern|eln)$/u;

const satzende = (z: string) => /[.!?]$/.test(z) && !/(?:Msp|Pck|Pkg|Stk|Bd|EL|TL|gestr)\.$/.test(z);
/** Beginnt wie eine Zutat und ist kein Satz. */
const wie_zutat = (z: string) => !NUMMER.test(z) && MENGE_VORN.test(z.replace(AUFZAEHLUNG, '')) && z.length <= ZUTAT_HOECHSTENS && !satzende(z) && !TAETIGKEIT.test(z);

/** Aus einem PDF oder einer Mail kommt ein Satz oft in mehreren Zeilen. Beginnt die nächste klein, gehört sie dazu. */
const zusammenfuegen = (text: string) =>
	text
		.replace(/\r\n?/g, '\n')
		.replace(/[\u200b\u00ad\ufeff]/g, '')
		.replace(/(\p{Ll})-\n(?=\p{Ll})/gu, '$1')
		.replace(/([^\n.!?:]{30,})\n[ \t]*(?=\p{Ll})/gu, '$1 ');

export function text_abschreiben(text: string): Abschrift {
	const zeilen = zusammenfuegen(text)
		.split('\n')
		.map((z) => z.replace(/[\t\u00a0 ]+/g, ' ').trim());
	const zutaten: string[] = [];
	const rest: string[] = [];
	let portionen: number | null = null;
	let teil: 'vorn' | 'zutaten' | 'zubereitung' = 'vorn';
	const mit_koepfen = zeilen.some((z) => ZUTATEN.test(z) || ZUBEREITUNG.test(z));
	/** Ohne Überschriften zählen erst zwei Zeilen hintereinander als Liste. „2 Zwiebeln schälen“ allein ist ein Schritt. */
	const liste = (i: number) => wie_zutat(zeilen[i]) && [i - 1, i + 1].some((j) => zeilen[j] !== undefined && wie_zutat(zeilen[j]));

	zeilen.forEach((z, i) => {
		const kurz = z.length <= 60 && !satzende(z);
		const p = kurz ? z.match(PORTIONEN) : null;
		if (p && portionen === null) portionen = Number(p[1]);
		if (ZUTATEN.test(z) && kurz) teil = 'zutaten';
		else if (ZUBEREITUNG.test(z)) teil = 'zubereitung';
		// Eine Zeile, die nur die Portionen nennt.
		else if (p && z.replace(PORTIONEN, '').replace(/für|ergibt|ca\.|etwa|portionen|[\s:()–-]/gi, '') === '') return;
		else if (teil === 'zutaten') {
			if (!z || GRUPPE.test(z)) return;
			if (z.length > ZUTAT_HOECHSTENS || (satzende(z) && z.split(' ').length > 4) || NUMMER.test(z)) {
				teil = 'zubereitung';
				rest.push(z);
			} else zutaten.push(z.replace(AUFZAEHLUNG, ''));
		} else if (teil === 'vorn' && !mit_koepfen && liste(i)) zutaten.push(z.replace(AUFZAEHLUNG, ''));
		else rest.push(z.replace(AUFZAEHLUNG, ''));
	});

	let titel = '';
	const erste = rest.findIndex(Boolean);
	const z = rest[erste];
	// Der Name steht allein vorn, und danach kommt etwas, das nach Rezept aussieht.
	if (z && z === zeilen.find(Boolean) && z.length <= 90 && !satzende(z) && !NUMMER.test(z) && !GRUPPE.test(z) && (mit_koepfen || zutaten.length > 0 || (rest[erste + 1] === '' && rest.slice(erste + 2).some(Boolean)))) {
		titel = z.replace(PORTIONEN, '').replace(/[\s(]*(?:für)?[\s()]*$/i, '').trim() || z;
		rest.splice(erste, 1);
	}
	return {
		titel,
		portionen,
		zutaten: zutaten.map((zeile) => ({ zeile })),
		schritte: handlungen(rest.join('\n')).map((h) => ({ text: h.text, abschnitt: h.teil === 0 ? h.abschnitt : null }))
	};
}

export const text_lesen = (text: string): Gelesen => abschrift_auswerten(text_abschreiben(text));

/** Ein Buch ist kein Rezept. So viel nimmt auch der Server an (lib/server/ki_rezept.ts). */
const HOECHSTENS_ZEICHEN = 40_000;

/** Sieht Eingefügtes nach mehr als einem Satz aus? Zwei Zeilen können eine umbrochene sein. */
export function ist_langer_text(text: string): boolean {
	if (text.length > HOECHSTENS_ZEICHEN) return false;
	const zeilen = zusammenfuegen(text).split('\n').filter((z) => z.trim());
	return zeilen.length >= 3 || (zeilen.length === 2 && text.trim().length > 160);
}
