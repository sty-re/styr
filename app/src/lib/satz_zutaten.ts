/**
 * Was ein getippter Satz an Mengen nennt, und was davon schon an den
 * Zutatzeilen des Schritts steht (2026-12-27).
 *
 * Eine Menge wird nur dann zur Zeile, wenn klar ist, was sie dort soll. Sonst
 * bleibt sie im Satz stehen, und die Zeile bleibt, wie sie ist: Dann geht
 * nichts verloren, und nichts zählt doppelt. Klar ist es so:
 *
 * - **Dieselbe:** „100 g Zucker schlagen, 50 g Zucker darüberstreuen“ sind
 *   zusammen die 150 g an der Zeile.
 * - **Berichtigt:** Der erste Satz an einem Schritt nennt, wie viel es ist, und
 *   eine Zahl an einer Stelle, die vorher schon im Satz stand, gilt für deren
 *   Zeile: „Mehl sieben“ wird „600 g Mehl sieben“.
 * - **Dazu:** Das Mehl ist schon genannt, und jemand gibt „noch 100 g Mehl
 *   dazu“ oder „bestäubt mit 50 g Mehl“.
 *
 * Im Satz bleiben Teile dessen, was an der Zeile steht: „200 g Mehl
 * verrühren, das restliche Mehl unterkneten“, „davon 3 EL Milch abnehmen“. Und
 * alles Unklare: „Erdbeeren waschen. 400 g Erdbeeren pürieren.“ bei 500 g.
 *
 * Auch dort bleibt, was sich eine Zeile teilt: „60 g Zucker zum Eigelb, 120 g
 * Zucker zum Eiweiß“ sind 180 g an der Zeile, aber wie viel wohin gehört, sagt
 * nur der Satz. Was danach mit solchen Zahlen geschieht: satz_mengen.ts.
 */
import { falten } from './eingabe';
import { namensvarianten } from './mehrzahl';
import { gleiche_einheit, in_einheit } from './menge';
import { neue_zutat, type Zutatzeile } from './rezept_dokument';
import type { GeleseneZutat, GelesenerSatz } from './satz_lesen';

export type Mengenangabe = { menge: number | null; einheit: string | null };
export const auf_tausendstel = (x: number) => Math.round(x * 1000) / 1000;
/** Dieselbe Menge in einer anderen Einheit, null, wenn sie nicht zueinander passen. „3 Eier“ sind 3 Stück. */
export const umgerechnet = (z: Mengenangabe, einheit: string | null): number | null => in_einheit(z.menge ?? 0, z.einheit ?? 'Stück', einheit ?? 'Stück');
/** Was sich in die Einheit von `z` umrechnen lässt, und wie viel es darin zusammen ist. */
export const verwandt = <T extends Mengenangabe>(z: Mengenangabe, l: readonly T[]) => l.filter((x) => x.menge !== null && umgerechnet(x, z.einheit) !== null);
export const zusammen = (z: Mengenangabe, l: readonly Mengenangabe[]) => auf_tausendstel(verwandt(z, l).reduce((s, x) => s + umgerechnet(x, z.einheit)!, 0));
export const genau = (z: Mengenangabe, x: Mengenangabe) => x.menge !== null && umgerechnet(z, x.einheit) === x.menge;
/** „2 EL Butter erhitzen“ sagt nichts über die 200 g an der Zeile, und „6 Kartoffeln schälen“ nichts über 1 kg oder ein Netz. „2 Dosen Tomaten“ sagt schon etwas über 800 g. */
const LOEFFEL = new Set(['EL', 'TL', 'Prise', 'Msp.', 'Messerspitze', 'Schuss', 'Spritzer', 'Tropfen']);
const gezaehlt = (x: Mengenangabe) => gleiche_einheit(x.einheit ?? 'Stück', 'Stück');
const sagt_nichts_ueber = (z: Mengenangabe, x: Mengenangabe) => (gezaehlt(z) ? !gezaehlt(x) : LOEFFEL.has(z.einheit!) && !LOEFFEL.has(x.einheit ?? ''));

/* --- Welche Zutat ist gemeint? --------------------------------------- */

/** „1 Zwiebel“ gehört zur Zeile „2 Zwiebeln“, „1 rote Zwiebel“ zu „rote Zwiebeln“. */
export function dieselbe(a: string, b: string): boolean {
	// „Mit 2 Eiern“: Das n kommt in der Mehrzahl noch dazu.
	const formen = [a, ...namensvarianten(a), ...(a.endsWith('n') ? namensvarianten(a.slice(0, -1)) : [])];
	if (formen.some((v) => falten(v) === falten(b))) return true;
	// An der Zeile steht „Rote Zwiebeln“, im Satz „1 rote Zwiebel“.
	const [x, y] = [a, b].map((n) => n.match(/^(\p{L}[\p{L}-]*?)e[nrsm]?\s+(\p{Lu}[\p{L}-]*)$/u));
	return x !== null && y !== null && falten(x[1]) === falten(y[1]) && dieselbe(x[2], y[2]);
}
/** In welchem Zustand etwas in den Topf kommt, macht keine andere Ware daraus. „Saure Sahne“ und „brauner Zucker“ sind welche. */
const ZUSTAND = /^(?:weich|warm|lauwarm|zimmerwarm|heiß|kalt|kühl|flüssig|zerlassen|geschmolzen|gesiebt|gehackt|gerieben|geraspelt|gewürfelt|geschält|gekocht|geschlagen|reif|frisch|altbacken|groß|klein|mittelgroß)(?:e[nrsm]?)?\s+(?=\p{Lu})/u;

export type Zahl = GeleseneZutat & { /** Wo sie im Satz ohne Mengen steht. */ wo: number; /** Die wievielte Menge im Satz. */ nr: number };

/** Die Mengen je Zutat, mit dem Namen der Zeile, wenn es schon eine gibt. */
export function je_zutat(zutaten: readonly Zutatzeile[], satz: GelesenerSatz): Zahl[][] {
	const gruppen: Zahl[][] = [];
	satz.zutaten.forEach((z, nr) => {
		let [name, wo] = [z.name, satz.stellen[nr]];
		const klein = satz.text.slice(wo).toLocaleLowerCase('de');
		// „Crème fraîche“: Gelesen ist nur das Hauptwort, die Zeile heißt ganz.
		const ganz = zutaten.find((x) => x.name.length > name.length && klein.startsWith(x.name.toLocaleLowerCase('de')) && !/^[\p{L}\d]/u.test(klein.slice(x.name.length)));
		const zustand = name.match(ZUSTAND)?.[0].length ?? 0;
		const schlicht = name.slice(zustand);
		if (ganz) name = ganz.name;
		else if (zustand > 0 && !zutaten.some((x) => dieselbe(name, x.name)) && zutaten.some((x) => dieselbe(schlicht, x.name))) [name, wo] = [schlicht, wo + zustand];
		const zahl = { ...z, name, wo, nr };
		const da = gruppen.find((g) => dieselbe(g[0].name, name));
		if (da) da.push(zahl);
		else gruppen.push([zahl]);
	});
	return gruppen;
}

const muster = (name: string) => `(?:${[name, ...namensvarianten(name)].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)).join('|')})`;
/** „Zucker-Ei-Masse“ ist etwas anderes. */
export const nennung = (name: string) => new RegExp(String.raw`(?<![\p{L}\d-])${muster(name)}(?![\p{L}\d-])`, 'giu');
/** Wo der Satz die Zutat nennt. */
export const stellen_von = (satz: string, name: string): number[] => [...satz.matchAll(nennung(name))].map((m) => m.index);

/* --- Was der Satz damit tut ------------------------------------------ */

/** Was um eine Menge herum dazugehört: davor bis zum Satzzeichen oder „und“, danach bis zum Verb. */
function umfeld(satz: string, wo: number): { davor: string; danach: string } {
	const davor = satz.slice(0, wo).split(/[.,;:!?()]|\s(?:und|oder)\s/u).at(-1)!;
	let danach = '';
	for (const teil of satz.slice(wo).match(/^[^.,;:!?()]*/u)![0].split(/(?<=\s)(?=und\s)/u)) {
		danach += teil;
		if (/\p{Ll}(?:en|ern|eln)(?!\p{L})/u.test(teil)) break;
	}
	return { davor, danach };
}
/** Damit ist immer etwas Eigenes gemeint, neben dem, was in den Teig geht. */
const EXTRA = /(?<!\p{L})(?:bestäuben|(?:ein|aus)?fetten|ausstreuen|ausbuttern|(?:arbeits|back)?fläche|extra|(?:zum|fürs)\s+(?:bestäuben|ausrollen|(?:ein)?fetten|ausstreuen))(?!\p{L})/iu;
const NOCH = /(?<!\p{L})(?:noch(?:mals?)?|weitere[nrs]?|zusätzlich\p{L}*|extra)(?!\p{L})/iu;
const DAZU =
	/(?<!\p{L})(?:dazu\p{L}*|hinzu\p{L}*|zu(?:geben|fügen|gießen|schütten|setzen)|unter(?:heben|rühren|kneten|mischen|mengen|ziehen|arbeiten|schlagen)|ein(?:arbeiten|rühren|kneten|streuen|gießen)|(?:an|nach|auf|über)gießen|auffüllen|ablöschen|bestreuen|bestreichen|(?:dar|d)(?:über|auf)\p{L}*|(?:auf|über)?streuen|garnieren|verzieren|abschmecken|nachwürzen)(?!\p{L})/iu;
const ist_extra = (satz: string, z: Zahl) => {
	const { davor, danach } = umfeld(satz, z.wo);
	return NOCH.test(davor) || EXTRA.test(`${davor} ${danach}`);
};
export const kommt_dazu = (satz: string, z: Zahl) => {
	const { davor, danach } = umfeld(satz, z.wo);
	return ist_extra(satz, z) || DAZU.test(davor) || DAZU.test(danach);
};

const WEGLEGEN = String.raw`(?:abnehmen|abschöpfen|abzweigen|zurückbehalten|zurücklegen|zurückstellen|aufheben|aufbewahren|beiseite)`;
/** „Davon 50 g Schokolade“, „pro Person 100 g Nudeln“, „jede Portion mit 1 EL Sesam“. */
export const ist_davon = (satz: string, z: Zahl) => /(?<!\p{L})(?:[Dd]avon|(?:[Pp]ro|[Jj]e)\s+\p{Lu}\p{L}*|[Jj]ede[nrsm]?\s+\p{Lu}\p{L}*(?:\s+mit)?)\s+(?:(?:ca\.|etwa)\s+)?$/u.test(satz.slice(0, z.wo));
/** Auch „3 EL Milch abnehmen“, „1 Ei zum Bestreichen aufheben“. */
export const ist_ein_teil = (satz: string, z: Zahl) =>
	ist_davon(satz, z) ||
	new RegExp(String.raw`^${muster(z.name)}\s+(?:davon\s+|(?:für|zum|zur)\s+(?:\p{L}+\s+){1,3})?${WEGLEGEN}`, 'iu').test(satz.slice(z.wo));

/** „Sobald die Brühe kocht“, „dann alle Zutaten“: Was danach kommt, stand schon da. */
export const DIESELBEN = /(?<!\p{L})(?:die|den|der|das|dem|diese[nrsm]?|alle[nrsm]?|insgesamt)\s+$/iu;
/** „Sobald die 200 g Zucker geschmolzen sind“, „dann alle 150 g Zucker mischen“: dieselben wie eben, eine davon oder alle zusammen. */
export function ist_wieder(satz: string, z: Zahl, gruppe: readonly Zahl[]): boolean {
	if (!DIESELBEN.test(satz.slice(0, z.wo))) return false;
	const davor = gruppe.filter((y) => y.wo < z.wo);
	return davor.some((y) => genau(y, z)) || (davor.length > 1 && zusammen(z, davor) === z.menge);
}

/** Spricht der Satz danach vom Rest? Dann ist alles davor ein Teil von dem, was an der Zeile steht. */
export function der_rest_folgt(satz: string, genannt: readonly Zahl[], alle: readonly Zahl[], zutaten: readonly Zutatzeile[]): boolean {
	const wort = muster(genannt[0].name);
	const von = String.raw`(?:de[rs]|vom|von(?:\s+der)?)\s+`;
	/** Wo das steht. „Die übrigen 300 ml Brühe“ nennen ihre Menge, das ist kein offener Rest. */
	const steht = (was: string) =>
		[...satz.matchAll(new RegExp(String.raw`(?<![\p{L}\d-])${was}(?=${wort})`, 'giu'))].find((m) => !genannt.some((z) => z.wo === m.index + m[0].length))?.index ?? -1;
	// „Das restliche Mehl“, „das zweite Ei“, „den Rest der Milch“.
	if (steht(String.raw`(?:(?:restlich|übrig|verbleibend|verblieben|ander)\p{L}*|(?:letzt|zweit|dritt|viert)e[nrs]?|Rest)\s+(?:${von})?(?:\p{Ll}+\s+)?`) > genannt[0].wo) return true;
	// „Die Hälfte vom Mehl sieben, 250 g Mehl unterheben“. Hinter der Menge ist es die Hälfte davon.
	const haelfte = steht(String.raw`(?:Hälfte|Drittel|Viertel|Teil)\s+${von}(?:\p{Ll}+\s+)?`);
	if (haelfte >= 0 && haelfte < genannt[0].wo) return true;
	// „Den Rest zum Ausrollen nehmen“, „die übrigen in Stifte schneiden“: gemeint ist, was zuletzt mit Menge dastand.
	const rest = satz.match(/(?<!\p{L})(?:(?:(?:den|der|dem|vom)\s+)?Rest|(?:die|den)\s+(?:übrigen|restlichen|anderen?|zweiten?))\s+(?!(?:de[rs]|vom|von)\s)(?=\p{Ll})(?<tun>[^.;]*)/u);
	if (!rest || alle.filter((z) => z.wo < rest.index!).at(-1)?.wo !== genannt.at(-1)!.wo) return false;
	// Die Hälfte davon hier, der Rest dort: Beides zusammen ist die Menge im Satz.
	if (/(?<!\p{L})(?:davon|Hälfte|Drittel|Viertel|Teil)(?!\p{L})/u.test(satz.slice(genannt[0].wo, rest.index))) return false;
	// „Dann den Rest unterrühren“ sind die übrigen Zutaten, solange welche fehlen.
	return !(DAZU.test(rest.groups!.tun) && zutaten.some((x) => stellen_von(satz, x.name).length === 0));
}

/* --- Der Satz davor -------------------------------------------------- */

export type Bereich = { von: number; bis: number };
export const bereiche_von = (satz: string, name: string): Bereich[] => [...satz.matchAll(nennung(name))].map((m) => ({ von: m.index, bis: m.index + m[0].length }));

/** Der Satz mit „§“ statt der Zutat, denn „Ei“ und „Eiern“ sind dort gleich. */
export function mit_platzhaltern(satz: string, wo: readonly Bereich[]): string {
	let aus = '';
	let bis = 0;
	for (const x of wo) {
		aus += `${satz.slice(bis, x.von)}§`;
		bis = x.bis;
	}
	return (aus + satz.slice(bis)).toLocaleLowerCase('de').replace(/\s+/g, ' ').replace(/[\s.,;:!?]+$/, '');
}

/**
 * Die wievielte Nennung von damals ist jetzt die wievielte? Was vorn und hinten
 * gleich geblieben ist, hat niemand angefasst. null: Ihr Teil des Satzes ist
 * umgeschrieben oder weg.
 */
export function gegenueber(alt: string, neu: string): (number | null)[] {
	const kurz = Math.min(alt.length, neu.length);
	let hinten = 0;
	while (hinten < kurz && alt.at(-1 - hinten) === neu.at(-1 - hinten)) hinten++;
	let vorn = 0;
	while (vorn < kurz && alt[vorn] === neu[vorn]) vorn++;
	const [damals, jetzt] = [alt, neu].map((t) => [...t.matchAll(/§/g)].map((m) => ({ wo: m.index, weiter: t.slice(m.index).match(/^[^.,;:!?]*/)![0] })));
	const paare = damals.flatMap((x, i) => [...(x.wo < vorn ? [[i, i]] : []), ...(x.wo >= alt.length - hinten ? [[i, i + jetzt.length - damals.length]] : [])]);
	// „Eier schlagen. Mehl unterheben“, und dazwischen kommt „50 g Mehl aufstreuen“: Das alte Mehl ist das, hinter dem es weitergeht wie vorher.
	const passt = ([i, nr]: number[]) => damals[i].weiter === jetzt[nr]?.weiter;
	const aus: (number | null)[] = damals.map(() => null);
	for (const [i, nr] of [...paare.filter(passt), ...paare.filter((p) => !passt(p))]) if (jetzt[nr] && aus[i] === null && !aus.includes(nr)) aus[i] = nr;
	return aus;
}

/** Welche Nennungen standen schon im Satz davor? `fehlt`: so viele von damals sind darin nicht mehr zu finden, der Satz ist umgeschrieben. */
function von_vorher(vorher: string, satz: string, name: string): { stellen: number[]; fehlt: number } {
	const [a, b] = [vorher.trim(), satz].map((t) => mit_platzhaltern(t, bereiche_von(t, name)));
	const jetzt = stellen_von(satz, name);
	const wo = gegenueber(a, b);
	return { stellen: wo.flatMap((nr) => (nr === null ? [] : [jetzt[nr]])), fehlt: wo.filter((nr) => nr === null).length };
}

/** Steht die Stelle erst hinter allem, was der Satz vorher schon sagte? Dann hat jemand etwas angehängt, auch wenn dazwischen noch etwas dazukam. */
function kommt_nach(satz: string, stelle: number, vorher: string): boolean {
	const worte = (t: string) => t.toLocaleLowerCase('de').match(/[\p{L}\d]+/gu) ?? [];
	const alte = worte(vorher);
	let i = 0;
	for (const w of worte(satz.slice(0, stelle))) if (w === alte[i]) i++;
	return alte.length > 0 && i === alte.length;
}

/* --- Zuordnen -------------------------------------------------------- */

export const satz_anfang = (t: string) => t.charAt(0).toLocaleUpperCase('de') + t.slice(1);

/** Kommt zu dem, was an den Zeilen steht (`zeilen` ändert sich dabei). true: Dort steht jetzt die Summe, und wie viel es hier ist, sagt nur der Satz. */
export function dazuzaehlen(zeilen: Zutatzeile[], name: string, z: Zahl): boolean {
	const eigene = zeilen.filter((x) => dieselbe(name, x.name));
	const einheit = z.einheit ?? (eigene.length > 0 ? 'Stück' : null);
	const gleiche = eigene.find((x) => x.menge !== null && gleiche_einheit(x.einheit ?? 'Stück', einheit ?? 'Stück'));
	if (gleiche) zeilen[zeilen.indexOf(gleiche)] = { ...gleiche, menge: auf_tausendstel(gleiche.menge! + z.menge) };
	else zeilen.push(neue_zutat({ name: satz_anfang(z.name), menge: z.menge, einheit }));
	return gleiche !== undefined;
}

/** `bleibt`: Diese Mengen stehen danach weiter im Satz. */
function eintragen(alle: readonly Zutatzeile[], genannt: Zahl[], satz: string, vorher: string): { zutaten: Zutatzeile[]; bleibt: Zahl[] } {
	const name = genannt[0].name;
	const zeilen = alle.filter((x) => dieselbe(name, x.name));
	const mit_menge = zeilen.filter((x) => x.menge !== null);
	const erster = vorher.trim() === '';
	const damals = von_vorher(vorher, satz, name);
	const nennungen = [...new Set([...stellen_von(satz, name), ...genannt.map((z) => z.wo)])]
		.sort((a, b) => a - b)
		.map((wo) => ({ wo, zahl: genannt.find((z) => z.wo === wo) ?? null, alt: damals.stellen.includes(wo) }));
	const ohne_zahl_davor = nennungen.slice(0, nennungen.findIndex((n) => n.zahl));

	// Dieselbe. Ist die Zutat davor schon genannt, heißt „noch 200 g Zucker“ trotzdem noch einmal so viel.
	const mehrere = genannt.length > 1 ? genannt : [];
	const noch_einmal = (z: Zahl) => ohne_zahl_davor.length > 0 && NOCH.test(umfeld(satz, z.wo).davor);
	if (genannt.every((z) => zusammen(z, zeilen) === zusammen(z, genannt)) && !genannt.some(noch_einmal)) return { zutaten: [...alle], bleibt: mehrere };

	const aus = [...alle];
	const frei = [...zeilen];
	const nehmen = (x: Zutatzeile | undefined): boolean => x !== undefined && frei.includes(x) && frei.splice(frei.indexOf(x), 1).length > 0;
	const setzen = (z: Zahl, x: Zutatzeile | undefined): boolean => {
		if (!x || !nehmen(x)) return false;
		if (!genau(z, x)) aus[aus.findIndex((y) => y.id === x.id)] = { ...x, menge: z.menge, einheit: z.einheit ?? 'Stück' };
		return true;
	};
	const genau_die = (z: Zahl) => frei.find((x) => genau(z, x));
	const aehnliche = (z: Zahl) => verwandt(z, frei)[0];
	const leere = () => frei.find((x) => x.menge === null);
	/** Eine Zeile, um die es bei keiner genannten Menge geht. */
	const unbeteiligt = () => leere() ?? frei.find((x) => verwandt(x, genannt).length === 0);
	const andere = (z: Zahl) => frei.find((x) => !sagt_nichts_ueber(z, x));

	// Zuerst, was schon im Satz stand: Mit Zahl berichtigt es seine Zeile, ohne steht es für sie.
	let offen = genannt.filter((z) => !damals.stellen.includes(z.wo));
	const alte = nennungen.filter((n) => n.alt);
	const der_reihe_nach = alte.length > zeilen.length ? alte : [...alte.filter((n) => n.zahl), ...alte.filter((n) => !n.zahl)];
	for (const n of der_reihe_nach) {
		const eigene = alte.length === zeilen.length ? zeilen[alte.indexOf(n)] : undefined;
		if (!n.zahl) nehmen(eigene && frei.includes(eigene) ? eigene : (unbeteiligt() ?? frei.find((x) => !genannt.some((z) => genau(z, x))) ?? frei[0]));
		else if (!setzen(n.zahl, eigene && verwandt(n.zahl, [eigene]).length > 0 ? eigene : (genau_die(n.zahl) ?? aehnliche(n.zahl) ?? leere() ?? andere(n.zahl)))) offen.push(n.zahl);
	}

	// Dann, was neu ohne Zahl vor der ersten Menge steht. Gibt es dafür keine eigene Zeile, geht es um dieselbe wie bei der Menge.
	let geteilt = false;
	const umgeschrieben = !erster && damals.stellen.length === 0 && damals.fehlt > 0;
	for (const n of ohne_zahl_davor.filter((n) => !n.alt)) if (!nehmen(unbeteiligt() ?? (umgeschrieben || frei.length > 1 ? frei[0] : undefined)) && frei.length > 0) geteilt = true;

	// Nennt der Satz von sich aus, wie viel es ist? Dann gilt er.
	const viertel = genannt.every((z) => 4 * zusammen(z, genannt) >= zusammen(z, zeilen));
	const sagt_wie_viel = ohne_zahl_davor.length === 0 && (erster || (umgeschrieben && (viertel || nennungen.every((n) => n.zahl))));
	const im_satz_neu = !erster && damals.stellen.length === 0 && damals.fehlt === 0;
	const angehaengt = im_satz_neu && kommt_nach(satz, nennungen[0].wo, vorher);
	const halb = (z: Zahl) => 2 * zusammen(z, genannt) >= zusammen(z, zeilen) && verwandt(z, zeilen).length > 0;
	const gilt = (z: Zahl): boolean => {
		if (sagt_wie_viel) return !(ist_extra(satz, z) && !halb(z));
		if (geteilt || im_satz_neu) return !kommt_dazu(satz, z) && !angehaengt && halb(z);
		return true;
	};
	offen = offen.filter((z) => noch_einmal(z) || !setzen(z, genau_die(z)));
	offen = offen.filter((z) => !setzen(z, (gilt(z) ? aehnliche(z) : undefined) ?? leere()));
	if (sagt_wie_viel) offen = offen.filter((z) => ist_extra(satz, z) || !setzen(z, andere(z)));

	// Was jetzt noch übrig ist, kommt dazu, oder es bleibt im Satz.
	const bleibt: Zahl[] = [...mehrere];
	for (const z of offen) {
		const klar = mit_menge.length === 0 || kommt_dazu(satz, z) || (sagt_wie_viel && !zeilen.some((x) => sagt_nichts_ueber(z, x)));
		if (!klar || dazuzaehlen(aus, name, z)) bleibt.push(z);
	}
	return { zutaten: aus, bleibt };
}

/**
 * `lassen`: Diese Mengen (die wievielte im Satz) bleiben stehen, wo sie sind.
 * `zaehlt`: Diese sagen, wie viel es ist, die übrigen sind ein Teil davon oder
 * nennen dasselbe noch einmal. `mitgezogen` kommt von `mengen_mitziehen`:
 * Diese Zutaten sind schon verrechnet, und die Mengen an diesen Stellen auch.
 */
export function mengen_aus_satz(
	zutaten: readonly Zutatzeile[],
	satz: GelesenerSatz,
	vorher: string,
	mitgezogen: { gezaehlt: readonly string[]; gewandert: ReadonlySet<number> } = { gezaehlt: [], gewandert: new Set() }
): { zutaten: Zutatzeile[]; lassen: Set<number>; zaehlt: Set<number> } {
	const lassen = new Set<number>();
	const zaehlt = new Set<number>();
	const gruppen = je_zutat(zutaten, satz);
	const alle = gruppen.flat();
	let aus = [...zutaten];
	for (const alles of gruppen) {
		const { name } = alles[0];
		const fertig = mitgezogen.gezaehlt.some((n) => dieselbe(n, name));
		const gruppe = alles.filter((z) => !fertig && !mitgezogen.gewandert.has(satz.bereiche[z.nr][0]));
		for (const z of alles) if (!gruppe.includes(z)) lassen.add(z.nr);
		if (gruppe.length === 0) continue;
		const zeilen = zutaten.filter((x) => x.menge !== null && dieselbe(name, x.name));
		let genannt = gruppe.filter((z) => !ist_ein_teil(satz.text, z) && !ist_wieder(satz.text, z, gruppe));
		// Steht sonst nirgends, wie viel es ist, gilt auch das.
		if (genannt.length === 0 && zeilen.length === 0) genannt = gruppe;
		// „4 Paprika entkernen, 2 Paprika würfeln, 2 Paprika in Streifen schneiden“: Die erste ist die Summe der anderen. Kommt eine davon dazu, ist es Zufall.
		if (genannt.length > 2 && !genannt.some((z) => kommt_dazu(satz.text, z)) && verwandt(genannt[0], genannt).length === genannt.length && 2 * genannt[0].menge === zusammen(genannt[0], genannt)) genannt = [genannt[0]];
		// „3 Eier verquirlen, 1 Ei aufheben“ sind die 4 an der Zeile, das eine bleibt im Satz stehen.
		const mit_teil = zeilen.length > 0 && genannt.length < gruppe.length && gruppe.every((z) => zusammen(z, gruppe) === zusammen(z, zeilen));
		const weniger = genannt.every((z) => verwandt(z, zeilen).length === 0 || zusammen(z, genannt) < zusammen(z, zeilen));
		if (genannt.length > 0 && zeilen.length > 0 && weniger && der_rest_folgt(satz.text, genannt, alle, zutaten)) genannt = [];
		const e = genannt.length > 0 && !mit_teil ? eintragen(aus, genannt, satz.text, vorher) : { zutaten: aus, bleibt: [] };
		aus = e.zutaten;
		for (const z of genannt) if (!ist_ein_teil(satz.text, z)) zaehlt.add(z.nr);
		for (const z of gruppe) if (!genannt.includes(z) || e.bleibt.includes(z)) lassen.add(z.nr);
	}
	return { zutaten: aus, lassen, zaehlt };
}
