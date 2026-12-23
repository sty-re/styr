/**
 * Ein gelesenes Rezept auf dem Weg ins Rezeptdokument: aus freiem Text
 * (lib/text_lesen.ts) oder aus Fotos und Text mit einem Modell
 * (lib/server/ki_rezept.ts). Beide liefern nur Zeilen und Sätze. Mengen,
 * Einheiten, Zeiten, Hitze und Platz liest immer Styr selbst daraus, nach
 * denselben Regeln wie beim Import einer Webseite.
 */
import { falten } from './eingabe';
import { rezept_leer, satz_uebernehmen, schritt_aendern, schritt_einfuegen, stelle_von } from './rezept_bearbeiten';
import { namensvarianten } from './mehrzahl';
import { satz_lesen } from './satz_lesen';
import { schritt_details } from './schritt_details';
import { HOECHSTENS, neue_zutat, neuer_schritt, type Rezeptdokument, type Rezeptschritt, type Zutatzeile } from './rezept_dokument';
import { zutaten_lesen } from './rezept_lesen';
import { schritt_aus_satz } from './schritt_aus_satz';
import { zahlen_aus_worten } from './zahlworte';

/** Was dasteht, noch unausgewertet. */
export type Abschrift = {
	titel: string;
	beschreibung?: string | null;
	quelle?: string | null;
	portionen?: number | null;
	dauer_minuten?: number | null;
	/** `schritt`: Stelle des Schritts, zu dem die Zeile gehört. Ohne Angabe der erste, der sie nennt. */
	zutaten: { zeile: string; schritt?: number | null; fraglich?: boolean }[];
	schritte: { text: string; abschnitt?: string | null; fraglich?: boolean }[];
	/** Sind Name oder Portionen unsicher? */
	fraglich?: ('titel' | 'portionen')[];
};

const MENGE_VORN = /^(?:\d|[½¼¾⅓⅔⅛]|(?:eine?n?|etwas|ca\.|etwa|einige)\s).*\p{Lu}/u;
const NUR_NAME = /^\p{Lu}[\p{L}-]*$/u;
/** Gehört noch zur Zutat davor: „400 g Abtropfgewicht“, „à 250 g“, „Type 405“, „Größe M“. */
const ANGABE = /^(?:(?:à|je|ca\.)\s)|(?:gewicht|einwaage|füllmenge)$|^(?:Type|Typ|Größe|Klasse|Sorte|Stufe)(?:\s|$)|^\d+(?:[.,]\d+)?\s*%/iu;
/** Zustand und Gebinde, keine eigene Zutat. */
const ZUSTAND = /^(?:Bio|TK|Tiefkühl(?:ware)?|Demeter|Fairtrade|Dosenware|Zimmertemperatur|Raumtemperatur|Weinstein)$/iu;
/** Sorten, wie sie hinter dem Komma stehen: „200 g Käse, Gouda“. */
const SORTEN: [RegExp, RegExp][] = [
	[/käse$/iu, /^(?:Gouda|Emmentaler|Cheddar|Bergkäse|Gruyère|Edamer|Parmesan|Feta|Mozzarella|Raclette|Appenzeller|Butterkäse|Pecorino)$/iu],
	[/(?:nudeln|pasta)$/iu, /^(?:Penne|Fusilli|Spaghetti|Farfalle|Rigatoni|Tagliatelle|Linguine|Makkaroni|Spirelli|Conchiglie|Bandnudeln)$/iu],
	[/kartoffeln?$/iu, /^(?:Linda|Sieglinde|Annabelle|Drillinge|Laura|Agria|Nicola|Gala)$/iu],
	[/äpfel$|apfel$/iu, /^(?:Boskoop|Elstar|Braeburn|Gala|Jonagold|Cox|Topaz|Gravensteiner|Granny)$/iu],
	[/reis$/iu, /^(?:Basmati|Jasmin|Arborio|Carnaroli|Langkorn|Rundkorn|Vialone)$/iu],
	[/mehl$/iu, /^(?:Weizen|Dinkel|Roggen|Vollkorn)(?:mehl)?$/iu],
	[/(?:wein|bohnen|tomaten|öl|schokolade|pilze)$/iu, /^(?:Riesling|Silvaner|Merlot|Kidney|Kidneybohnen|Borlotti|Cannellini|Roma|San-Marzano|Datteltomaten|Raps|Sonnenblume|Zartbitter|Vollmilch|Champignons)$/iu]
];
const gehoert_dazu = (davor: string, t: string) => ANGABE.test(t) || ZUSTAND.test(t) || SORTEN.some(([was, sorte]) => was.test(davor) && sorte.test(t));

const am_komma = (zeile: string) => zeile.split(/,(?!\d)|;|\s\+\s/).map((t) => t.trim()).filter(Boolean);

/** „500 g Mehl, 1 Würfel Hefe“ und „Salz, Pfeffer“ sind je zwei Zutaten, „1 Zwiebel, fein gewürfelt“ und „1 Dose Tomaten, 400 g Abtropfgewicht“ eine. */
export function zeile_teilen(zeile: string): string[] {
	const teile = am_komma(zeile).filter((t, i, alle) => i === 0 || !gehoert_dazu(alle[i - 1], t));
	return teile.length > 1 && teile.every((t) => MENGE_VORN.test(t) || NUR_NAME.test(t)) ? teile : [zeile];
}

/**
 * Eine ganze Zutatenliste in einer Zeile: „500 g Kartoffeln, geschält, 2
 * Zwiebeln, Salz“. Was keine Zutat ist, bleibt bei der davor. Kürzer als drei
 * Teile gilt, was `zeile_teilen()` sagt.
 */
export function aufzaehlung_teilen(zeile: string): string[] {
	const teile = am_komma(zeile.replace(/\.$/, ''));
	if (teile.filter((t) => MENGE_VORN.test(t)).length < 2) return zeile_teilen(zeile);
	const aus: string[] = [];
	for (const t of teile) {
		if (aus.length > 0 && (gehoert_dazu(aus.at(-1)!, t) || !(MENGE_VORN.test(t) || NUR_NAME.test(t)))) aus.push(`${aus.pop()}, ${t}`);
		else aus.push(t);
	}
	return aus;
}

/** `portionen` null: steht nicht da. */
export type Gelesen = Omit<Rezeptdokument, 'portionen' | 'bildId'> & { portionen: number | null };

/* --- Eine Zutat, auf mehrere Schritte verteilt ------------------------- */

/** g und kg, ml und l lassen sich zusammenzählen, und „4 Stück Zwiebeln“ sind „4 Zwiebeln“. Umgerechnet wird nur für diese Rechnung. */
const GROB: Record<string, [string, number]> = { kg: ['g', 1000], l: ['ml', 1000] };
const fein = (menge: number, einheit: string | null) => {
	const [e, mal] = GROB[einheit ?? ''] ?? [einheit === 'Stück' ? null : einheit, 1];
	return { menge: menge * mal, einheit: e };
};
const rund = (x: number) => Number(x.toFixed(3));

/** Die Zeilen der Liste zu einer Zutat, von der die Sätze Teilmengen nennen: „500 g Mehl“, erst 100 g, dann 400 g. */
type Rest = { zeilen: Zutatzeile[]; name: string; einheit: string | null; /** In der Liste und in allen Sätzen zusammen. */ liste: number; saetze: number };

function reste_bilden(texte: readonly string[], je_schritt: ReadonlyMap<number, Zutatzeile[]>, lose: readonly Zutatzeile[]): Rest[] {
	const zeilen = [...[...je_schritt.values()].flat(), ...lose].filter((z) => z.menge !== null);
	const reste: Rest[] = [];
	for (const g of texte.flatMap((t) => satz_lesen(t).zutaten)) {
		const { menge, einheit } = fein(g.menge, g.einheit);
		const passend = zeilen.filter((z) => gleicher_name(z.name, g.name) && fein(z.menge!, z.einheit).einheit === einheit);
		if (passend.length === 0) continue;
		const schon = reste.find((r) => r.zeilen.includes(passend[0]));
		if (schon) schon.saetze += menge;
		else reste.push({ zeilen: passend, name: g.name, einheit, liste: passend.reduce((s, z) => s + fein(z.menge!, z.einheit).menge, 0), saetze: menge });
	}
	return reste;
}
const gleicher_name = (a: string, b: string) => falten(a) === falten(b) || namensvarianten(a.toLocaleLowerCase('de')).some((v) => falten(v) === falten(b));

/**
 * Jetzt stehen alle Schritte da: Was sie ausdrücklich nennen, bleibt, und
 * nur was die Liste mehr hat, kommt noch dazu. Zu dem Schritt, der die
 * Zutat ohne Menge nennt („das restliche Mehl“), sonst zu dem aus der Liste.
 */
function rest_verteilen(r: Rest, schritte: Rezeptschritt[], je_schritt: ReadonlyMap<number, Zutatzeile[]>, lose: Zutatzeile[], fraglich: string[]) {
	const mit = schritte.map((s) => s.zutaten.filter((z) => gleicher_name(z.name, r.name) && z.menge !== null && fein(z.menge, z.einheit).einheit === r.einheit));
	const bekommen = mit.flat();
	const uebrig = rund(r.liste - r.saetze);
	if (uebrig > 0) {
		const nennt = schritte.findIndex((s, i) => mit[i].length === 0 && schritt_details(s.text, r.zeilen.map((z) => ({ ...z, bezeichnung: z.name }))).zutaten.length > 0);
		const eigener = [...je_schritt].find(([nr, z]) => schritte[nr] && z.some((x) => r.zeilen.includes(x)))?.[0] ?? -1;
		const nr = nennt >= 0 ? nennt : eigener;
		const da = mit[nr]?.[0];
		if (da) Object.assign(da, { menge: rund(fein(da.menge!, da.einheit).menge + uebrig), einheit: r.einheit });
		else {
			const neu = neue_zutat({ name: r.zeilen[0].name, menge: uebrig, einheit: r.einheit });
			(schritte[nr]?.zutaten ?? lose).push(neu);
			bekommen.push(neu);
		}
	}
	// Eine unsichere Zeile macht alles unsicher, was aus ihr wurde. Und nennen die Sätze mehr als die Liste, stimmt eins von beiden nicht.
	const unsicher = r.zeilen.some((z) => fraglich.includes(z.id)) || r.saetze > r.liste * 1.01;
	if (unsicher) fraglich.push(...bekommen.map((z) => z.id));
}

export function abschrift_auswerten(a: Abschrift): Gelesen {
	const fraglich: string[] = [...(a.fraglich ?? [])];
	const zeilen = a.zutaten.flatMap((z) => zeile_teilen(z.zeile).map((zeile) => ({ ...z, zeile }))).slice(0, HOECHSTENS.zutaten);
	const gelesen = zutaten_lesen(zeilen.map((z) => z.zeile));
	const je_schritt = new Map<number, Zutatzeile[]>();
	let lose: Zutatzeile[] = [];
	zeilen.forEach((z, i) => {
		if (!gelesen[i].name) return;
		if (z.fraglich) fraglich.push(gelesen[i].id);
		const nr = z.schritt ?? null;
		if (nr !== null && a.schritte[nr]) je_schritt.set(nr, [...(je_schritt.get(nr) ?? []), gelesen[i]]);
		else lose.push(gelesen[i]);
	});
	const reste = reste_bilden(a.schritte.slice(0, HOECHSTENS.schritte).map((s) => s.text), je_schritt, lose);
	lose = lose.filter((z) => !reste.some((r) => r.zeilen.includes(z)));
	const schritte = a.schritte.slice(0, HOECHSTENS.schritte).map((s, nr): Rezeptschritt => {
		const eigene = (je_schritt.get(nr) ?? []).filter((z) => !reste.some((r) => r.zeilen.includes(z)));
		// Was zu diesem Schritt gehört, zuerst. Was zu einem anderen gehört, bekommt er gar nicht zu sehen.
		const da = [...eigene, ...lose];
		const schritt = schritt_aus_satz({ text: s.text.slice(0, HOECHSTENS.text), abschnitt: s.abschnitt?.slice(0, HOECHSTENS.titel) || null }, da);
		for (const z of eigene) if (da.includes(z)) schritt.zutaten.push(z);
		lose = da.filter((z) => !eigene.includes(z));
		if (s.fraglich) fraglich.push(schritt.id);
		return schritt;
	});
	for (const r of reste) rest_verteilen(r, schritte, je_schritt, lose, fraglich);
	const text = (t: string | null | undefined, hoechstens: number) => t?.trim().slice(0, hoechstens) || null;
	const ids = new Set(['titel', 'portionen', ...schritte.flatMap((s) => [s.id, ...s.zutaten.map((z) => z.id)]), ...lose.map((z) => z.id)]);
	return {
		titel: text(a.titel, HOECHSTENS.titel) ?? '',
		beschreibung: text(a.beschreibung, HOECHSTENS.text),
		quelle: text(a.quelle, HOECHSTENS.name),
		portionen: a.portionen && a.portionen >= 1 && a.portionen <= 99 ? Math.round(a.portionen) : null,
		dauer_minuten: a.dauer_minuten && a.dauer_minuten >= 1 && a.dauer_minuten <= 30 * 1440 ? Math.round(a.dauer_minuten) : null,
		schritte,
		zutaten: lose,
		fraglich: fraglich.filter((x) => ids.has(x))
	};
}

/**
 * Setzt Gelesenes in ein Rezept ein. In ein leeres kommt alles; ist
 * inzwischen etwas da, bleibt es stehen: Schritte und Zutaten kommen dazu,
 * Name und Angaben nur, wo noch nichts steht. `stelle`: vor welchem
 * Schritt, sonst am Ende. `beginn` ist das Rezept, wie es war, als das
 * Lesen anfing: Wer seitdem die Portionen gestellt hat, behält sie.
 */
export function gelesenes_einsetzen(d: Rezeptdokument, g: Gelesen, o: { stelle?: number; beginn?: Rezeptdokument } = {}): Rezeptdokument {
	const leer = rezept_leer(d);
	const vorher = leer ? [] : d.schritte;
	const i = Math.min(o.stelle ?? vorher.length, vorher.length);
	const beginn = o.beginn ?? d;
	const portionen_frei = rezept_leer({ ...beginn, titel: '' }) && beginn.portionen === d.portionen;
	const titel_neu = !d.titel.trim() && !!g.titel;
	const portionen_neu = portionen_frei && (g.portionen !== null || g.fraglich.includes('portionen'));
	const fraglich = g.fraglich.filter((x) => (x === 'titel' ? titel_neu : x === 'portionen' ? portionen_neu : true));
	return {
		...d,
		titel: titel_neu ? g.titel : d.titel,
		beschreibung: d.beschreibung ?? g.beschreibung,
		quelle: d.quelle ?? g.quelle,
		portionen: portionen_neu ? (g.portionen ?? d.portionen) : d.portionen,
		dauer_minuten: d.dauer_minuten ?? (vorher.length === 0 ? g.dauer_minuten : null),
		schritte: vorher.toSpliced(i, 0, ...g.schritte),
		zutaten: [...d.zutaten, ...g.zutaten],
		fraglich: [...new Set([...(d.fraglich ?? []), ...fraglich])]
	};
}

/** Ein gesprochener Satz kommt an diesen Schritt, hinter das, was schon dasteht. Gelesen wird nur das Neue. Gibt es den Schritt noch nicht, entsteht er an der Stelle. */
export function gesprochenes_anhaengen(d: Rezeptdokument, id: string, stelle: number, gesprochen: string): Rezeptdokument {
	if (stelle_von(d, id) < 0) d = schritt_einfuegen(d, neuer_schritt({ id }), stelle);
	const alt = d.schritte[stelle_von(d, id)].text.trim();
	const text = `${alt}${alt && !/[.!?:,;]$/.test(alt) ? '.' : ''} ${zahlen_aus_worten(gesprochen.trim())}`.trim().slice(0, HOECHSTENS.text);
	return satz_uebernehmen(schritt_aendern(d, id, { text }), id, alt);
}
