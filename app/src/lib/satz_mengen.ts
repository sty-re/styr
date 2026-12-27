/**
 * Mengen, die im Satz stehen bleiben (2026-12-27): „60 g Zucker zum Eigelb,
 * 120 g Zucker zum Eiweiß“, „Mehl kneten, mit 50 g Mehl bestäuben“, oder ein
 * Rezept aus dem Netz. Ändert jemand den Satz, die Zeile, oder teilt und
 * verbindet er Schritte, sollen Satz und Zeile weiter dasselbe sagen.
 *
 * Beim Ändern des Satzes gilt der Reihe nach:
 *
 * 1. Nennt er zusammen genau, was an der Zeile steht, bleibt sie.
 * 2. Tat das der alte Satz, gilt der neue, so als wäre er frisch getippt.
 * 3. Sonst zählt nur, was eindeutig ist: eine geänderte Zahl, die ihre eigene
 *    Zeile hat, und was zu „Mehl kneten“ noch dazukommt oder wieder wegfällt.
 *
 * Und im Zweifel bleibt die Zeile: Ist eine Zahl weg und das Wort noch da, oder
 * spricht der Satz jetzt vom Rest, sagt er nicht mehr, wie viel es ist.
 *
 * Steht an der Stelle einer Menge jetzt eine andere Zutat, zieht die Menge um:
 * Sie geht hier ab und kommt dort dazu, auch wieder zurück. Steckt sie dort
 * schon in der Zeile, bleiben beide, wie sie sind.
 */
import { ZAHL_IM_TEXT, einheit_lesen, zahl_lesen } from './eingabe';
import { einheit_fuer, gleiche_einheit } from './menge';
import { neue_zutat, type Zutatzeile } from './rezept_dokument';
import { ZEIT, satz_lesen, type GelesenerSatz } from './satz_lesen';
import {
	auf_tausendstel,
	bereiche_von,
	dazuzaehlen,
	der_rest_folgt,
	DIESELBEN,
	dieselbe,
	gegenueber,
	genau,
	ist_ein_teil,
	ist_wieder,
	je_zutat,
	kommt_dazu,
	mengen_aus_satz,
	mit_platzhaltern,
	satz_anfang,
	stellen_von,
	umgerechnet,
	verwandt,
	zusammen,
	type Mengenangabe,
	type Zahl
} from './satz_zutaten';

const mit_menge_wie = (zutaten: readonly Zutatzeile[], name: string) => zutaten.filter((x) => x.menge !== null && dieselbe(name, x.name));
const gleich_viel = (a: Zahl, b: Zahl) => a.menge === b.menge && a.einheit === b.einheit;
/** In jeder Einheit zusammen gleich viel, gleich auf wie viele Zeilen verteilt. */
const zusammen_gleich = (a: readonly Mengenangabe[], b: readonly Mengenangabe[]) => [...a, ...b].every((z) => zusammen(z, a) === zusammen(z, b));

/* --- Der Satz vorher und nachher ------------------------------------- */

/** Was der Satz für sich über eine Zutat sagt, als stünde an ihren Zeilen noch nichts, und welche seiner Zahlen dafür zählen. */
type Gelesen = { mengen: Zutatzeile[]; zaehlt: ReadonlySet<number> };
function gelesen(zutaten: readonly Zutatzeile[], eigene: readonly Zutatzeile[], satz: GelesenerSatz): Gelesen {
	const leer = zutaten.map((x) => (eigene.includes(x) ? { ...x, menge: null, einheit: null } : x));
	const { zutaten: danach, zaehlt } = mengen_aus_satz(leer, satz, '');
	return { mengen: mit_menge_wie(danach, eigene[0].name), zaehlt };
}

/** Eine Zutat im Satz: ihre Nennungen der Reihe nach, mit Zahl oder ohne, und der Satz mit „§“ an ihrer Stelle. */
type Nennungen = { folge: (Zahl | null)[]; muster: string };

function nennungen_in(satz: string, name: string, zahlen: readonly Zahl[], alle: readonly Zahl[]): Nennungen {
	// Der Zucker in „50 g braunen Zucker“ ist keine Nennung, die Menge gehört einer anderen Zutat.
	const fremd = alle.filter((z) => !zahlen.includes(z));
	const wo = bereiche_von(satz, name).filter((x) => !fremd.some((z) => z.wo <= x.von && x.von < z.wo + z.name.length));
	for (const z of zahlen) if (!wo.some((x) => x.von <= z.wo && z.wo < x.bis)) wo.push({ von: z.wo, bis: z.wo + satz.slice(z.wo).match(/^[\p{L}-]*/u)![0].length });
	wo.sort((a, b) => a.von - b.von);
	return { folge: wo.map((x) => zahlen.find((z) => x.von <= z.wo && z.wo < x.bis) ?? null), muster: mit_platzhaltern(satz, wo) };
}

/** Eine Menge im neuen Satz, und die wievielte sie ist. */
type Jetzt = { name: string; nr: number } | undefined;
/**
 * Ist der Satz derselbe, nur mit anderen Namen und Zahlen? Dann steht hier, was
 * jetzt an der Stelle einer alten Menge steht: „100 g Zucker und 50 g Butter“,
 * „100 g Honig und 50 g Öl“. `zeile`: dasselbe für eine Zutat, die ohne Menge
 * dastand, „Butter schmelzen“ und „200 g Margarine schmelzen“.
 */
function an_ihrer_stelle(frueher: GelesenerSatz, jetzt: GelesenerSatz, zeilen: readonly Zutatzeile[]): { menge: (z: Zahl) => Jetzt; zeile: (name: string) => Jetzt } {
	const [a, b] = [frueher, jetzt].map(({ text, zutaten, stellen }) => {
		const wo = zutaten.map(({ name }, nr) => ({ von: stellen[nr], bis: stellen[nr] + name.length, name, nr: nr as number | null }));
		// Auch wo sie ohne Menge stehen: „Den Zucker kühlen.“ In beiden Sätzen dieselben, eine kann vorher schon umbenannt sein.
		for (const { name } of [...frueher.zutaten, ...jetzt.zutaten, ...zeilen])
			for (const m of bereiche_von(text, name)) if (!wo.some((x) => x.von < m.bis && m.von < x.bis)) wo.push({ ...m, name, nr: null });
		wo.sort((x, y) => x.von - y.von);
		return { wo, muster: mit_platzhaltern(text, wo) };
	});
	if (a.muster !== b.muster) return { menge: () => undefined, zeile: () => undefined };
	const menge_dort = (nr: number | null | undefined): Jetzt => (typeof nr === 'number' ? { name: jetzt.zutaten[nr].name, nr } : undefined);
	return {
		menge: (z) => menge_dort(b.wo[a.wo.findIndex((x) => x.nr === z.nr)]?.nr),
		zeile(name) {
			const hier = a.wo.flatMap((x, i) => (dieselbe(x.name, name) ? [{ davor: x, danach: b.wo[i] }] : []));
			const dort = menge_dort(hier.find((x) => x.danach.nr !== null)?.danach.nr);
			return dort && !dieselbe(dort.name, name) && hier.every((x) => x.davor.nr === null && dieselbe(x.danach.name, dort.name)) ? dort : undefined;
		}
	};
}

/** Steht dieselbe Menge ohne ihre Zutat noch da: „50 g darüberstreuen“? */
const steht_noch_da = (satz: string, z: Zahl) =>
	[...satz.matchAll(new RegExp(String.raw`(${ZAHL_IM_TEXT})\s*(\p{L}+\.?)?`, 'gu'))].some(
		([, zahl, wort = '']) => zahl_lesen(zahl) === z.menge && (z.einheit === null ? !/^\p{Lu}/u.test(wort) && !ZEIT.test(wort) : gleiche_einheit(einheit_lesen(wort), z.einheit))
	);

/** Was aus den Zahlen einer Zutat geworden ist: `geaendert` von–nach, `weg`, `neu`. `ergaenzt`: Eine Nennung hatte keine, und jetzt haben alle eine. */
type Vergleich = { geaendert: [Zahl, Zahl][]; weg: Zahl[]; neu: Zahl[]; ergaenzt: boolean };

/** null: Der Satz sagt nicht mehr, wie viel es ist. `erklaert`: Der alte sagte alles, was an der Zeile stand. */
function vergleichen(damals: Nennungen & Gelesen, danach: Nennungen & Gelesen, jetzt: string, erklaert: boolean): Vergleich | null {
	const wohin = gegenueber(damals.muster, danach.muster);
	const paare = damals.folge.map((z, i) => ({ z, nr: wohin[i] }));
	const uebrig = danach.folge.filter((_, nr) => !paare.some((p) => p.nr === nr));
	const v: Vergleich = { geaendert: [], weg: [], neu: uebrig.filter((n) => n !== null), ergaenzt: false };
	for (const { z, nr } of paare) {
		const n = nr === null ? null : danach.folge[nr];
		if (nr !== null && z !== null && n === null) return null;
		if (nr !== null && z === null && n !== null) {
			// „200 g Mehl sieben, Mehl unterheben“ sind die 200 g der Zeile. Bekommt das zweite auch eine Zahl, kann es dasselbe Mehl sein.
			if (danach.folge.includes(null) || (erklaert && damals.folge[0] !== null)) return null;
			v.ergaenzt = true;
		}
		// „200 g Zucker … die 200 g Zucker“, und nur eine davon ist geändert: Ab jetzt hieße es zweimal so viel.
		if (z && n && damals.zaehlt.has(z.nr) !== danach.zaehlt.has(n.nr)) return null;
		if (z && n && !gleich_viel(z, n)) v.geaendert.push([z, n]);
		if (z && !n) v.weg.push(z);
	}
	// „50 g darüberstreuen“: Die Menge ist noch da, ohne ihre Zutat. „Den Zucker abwiegen“: Die Zutat ist noch da, ohne ihre Menge.
	if (v.weg.length > 0 && (uebrig.includes(null) || v.weg.some((z) => steht_noch_da(jetzt, z)))) return null;
	// Umgestellt: Was ging, kam an anderer Stelle wieder. Eine ging, eine kam: Sie ist geändert.
	for (const z of [...v.weg]) {
		const n = v.neu.find((x) => gleich_viel(z, x)) ?? (v.weg.length === 1 && v.neu.length === 1 ? v.neu[0] : undefined);
		if (!n) continue;
		v.weg.splice(v.weg.indexOf(z), 1);
		v.neu.splice(v.neu.indexOf(n), 1);
		if (!gleich_viel(z, n)) v.geaendert.push([z, n]);
	}
	return v;
}

/* --- Die Zeilen ------------------------------------------------------ */

/** Neue Mengen für die Zeilen einer Zutat. Was schon so dasteht, bleibt in seiner, der Rest kommt der Reihe nach. */
function verteilt(zutaten: readonly Zutatzeile[], eigene: readonly Zutatzeile[], mengen: readonly Mengenangabe[]): Zutatzeile[] {
	const offen = [...mengen];
	const nehmen = (i: number): Mengenangabe | undefined => (i < 0 ? undefined : offen.splice(i, 1)[0]);
	const danach = new Map(eigene.map((x) => [x, nehmen(offen.findIndex((m) => genau(x, m)))]));
	for (const x of eigene) if (!danach.get(x)) danach.set(x, nehmen(offen.findIndex((m) => umgerechnet(m, x.einheit) !== null)) ?? offen.shift());
	const aus = zutaten.flatMap((x): Zutatzeile[] => {
		if (!eigene.includes(x)) return [x];
		const m = danach.get(x);
		if (!m) return [];
		if (genau(x, m)) return [x];
		const hier = umgerechnet(m, x.einheit);
		return [hier === null ? { ...x, menge: m.menge, einheit: m.einheit ?? 'Stück' } : { ...x, menge: auf_tausendstel(hier) }];
	});
	return [...aus, ...offen.map((m) => neue_zutat({ name: eigene[0].name, menge: m.menge, einheit: m.einheit ?? 'Stück' }))];
}

/** Der alte Satz erklärt die Zeile nicht: Es zählt nur, was für sich eindeutig ist. null: Etwas ist es nicht. */
function einzeln(zutaten: readonly Zutatzeile[], eigene: readonly Zutatzeile[], v: Vergleich, alt: readonly Zahl[], neu: readonly Zahl[], frueher: string, jetzt: string): Zutatzeile[] | null {
	let aus = [...zutaten];
	const frei = [...eigene];
	const { name } = eigene[0];
	/** „Mehl kneten, noch 50 g Mehl dazu“, auch andersherum: Die Menge kam zu dem, was die Zeile vorher sagte. „Sobald die Brühe verkocht ist“ meint dahinter dieselbe. */
	const kam_dazu = (satz: string, l: readonly Zahl[], z: Zahl) =>
		kommt_dazu(satz, z) && stellen_von(satz, z.name).some((wo) => !l.some((y) => y.wo === wo) && (wo < z.wo || !DIESELBEN.test(satz.slice(0, wo))));
	// „3 Eier verquirlen, 1 Ei aufheben“ sind zusammen die 4 an der Zeile.
	const alle_zusammen = zusammen_gleich(alt, eigene);
	const um = (z: Zahl | null, n: Zahl | null): boolean => {
		const x = aus.filter((y) => y.menge !== null && dieselbe(name, y.name) && umgerechnet((z ?? n)!, y.einheit) !== null);
		const [weniger, mehr] = [z, n].map((y) => (y ? umgerechnet(y, x[0]?.einheit ?? null) : 0));
		if (x.length !== 1 || weniger === null || mehr === null) return false;
		const menge = auf_tausendstel(x[0].menge! + mehr - weniger);
		aus = aus.map((y) => (y === x[0] ? { ...y, menge } : y));
		return menge > 0;
	};
	for (const [z, n] of [...v.geaendert, ...v.weg.map((z) => [z, null] as const)]) {
		const x = frei.find((y) => genau(z, y) && aus.includes(y));
		if (x) {
			frei.splice(frei.indexOf(x), 1);
			aus = aus.flatMap((y) => (y !== x ? [y] : n ? [{ ...y, menge: n.menge, einheit: n.einheit ?? 'Stück' }] : []));
		} else if (ist_ein_teil(frueher, z) && !alle_zusammen) {
			if (n) return null;
		} else if (!(alle_zusammen || kam_dazu(frueher, alt, z)) || !um(z, n)) return null;
	}
	for (const n of v.neu) {
		if (ist_ein_teil(jetzt, n) || ist_wieder(jetzt, n, neu)) continue;
		if (!kam_dazu(jetzt, neu, n)) return null;
		if (!um(null, n)) aus.push(neue_zutat({ name: satz_anfang(n.name), menge: n.menge, einheit: n.einheit ?? 'Stück' }));
	}
	return mit_menge_wie(aus, name).length > 0 ? aus : null;
}

/** Wie oft die Zutat ohne Zahl dasteht. „100 ml Milch erhitzen, bis die Milch kocht“ meint zweimal dieselben. */
const ohne_zahl = (satz: string, zahlen: readonly Zahl[]) =>
	stellen_von(satz, zahlen[0].name).filter((wo) => !zahlen.some((z) => z.wo === wo) && !(DIESELBEN.test(satz.slice(0, wo)) && zahlen.some((z) => z.wo < wo))).length;

/** Nennt der Satz mit diesen Mengen zusammen genau, was an ihren Zeilen steht? */
const sagt_alles = (zutaten: readonly Zutatzeile[], satz: GelesenerSatz, mengen: readonly Zahl[]): boolean => {
	const eigene = mengen.length > 0 ? mit_menge_wie(zutaten, mengen[0].name) : [];
	return eigene.length > 0 && zusammen_gleich(gelesen(zutaten, eigene, satz).mengen, eigene);
};

/** Die Zeilen ohne diese Mengen. null: Es geht nicht auf, dort steht weniger. */
function ohne_mengen(zutaten: readonly Zutatzeile[], name: string, mengen: readonly Zahl[]): Zutatzeile[] | null {
	let aus = [...zutaten];
	for (const z of mengen) {
		const eigene = mit_menge_wie(aus, name);
		const bleibt = (y: Zutatzeile) => auf_tausendstel(y.menge! - (umgerechnet(z, y.einheit) ?? Infinity));
		// Sonst von der ersten, die reicht. Dort käme sie auch wieder dazu.
		const x = eigene.find((y) => genau(z, y)) ?? eigene.find((y) => bleibt(y) > 0);
		if (!x || (bleibt(x) === 0 && eigene.length === 1)) return null;
		const rest = bleibt(x);
		aus = aus.flatMap((y) => (y !== x ? [y] : rest > 0 ? [{ ...y, menge: rest }] : []));
	}
	return aus;
}

/**
 * Zieht die Zeilen mit, wenn jemand Mengen im Satz ändert. `gezaehlt`: Was der
 * Satz von diesen Zutaten nennt, ist damit erledigt. `gewandert`: Die Mengen an
 * diesen Stellen gehörten eben noch einer anderen Zutat und sind jetzt hier
 * mitgezählt.
 */
export function mengen_mitziehen(zutaten: readonly Zutatzeile[], frueher: GelesenerSatz, jetzt: GelesenerSatz): { zutaten: Zutatzeile[]; gezaehlt: string[]; gewandert: Set<number> } {
	let aus = [...zutaten];
	const gezaehlt: string[] = [];
	/** Hier ging nur etwas ab. Was im selben Zug ankommt, fehlt noch. */
	const nur_weniger: string[] = [];
	const abgegangen = new Set<number>();
	const [alte, neue] = [je_zutat(zutaten, frueher), je_zutat(zutaten, jetzt)];
	const statt = an_ihrer_stelle(frueher, jetzt, zutaten);
	const gibt_es = (name: string) => [...zutaten, ...alte.flat()].some((x) => dieselbe(x.name, name));
	const genannt_war = (name: string) => stellen_von(frueher.text, name).length > 0;
	/**
	 * Diese Menge kommt neu zu einer Zutat, die schon eine Zeile hat. Steckt sie
	 * darin, statt dazuzukommen? „Davon 50 g Mehl“, „das restliche Mehl“ danach,
	 * „die 200 g Zucker“, und „3 Eier schlagen“, wenn die 3 Eier schon am Schritt
	 * stehen und der Satz sie bisher nur nicht nannte. `ganz`: Von der Zutat
	 * davor bliebe im Satz nichts, ihre Zeile fiele weg. Dann reicht es, dass hier
	 * mehr dasteht: „100 g Butter schmelzen“, „50 g Mehl schmelzen“ bei 500 g.
	 */
	const steckt_drin = (nr: number, ganz = false): boolean => {
		const gruppe = neue.find((g) => g.some((z) => z.nr === nr))!;
		const z = gruppe.find((x) => x.nr === nr)!;
		const da = mit_menge_wie(zutaten, z.name);
		if (da.length === 0) return false;
		if (ist_ein_teil(jetzt.text, z) || ist_wieder(jetzt.text, z, gruppe) || der_rest_folgt(jetzt.text, gruppe, neue.flat(), zutaten)) return true;
		const alt = alte.find((g) => dieselbe(g[0].name, z.name)) ?? [];
		if (sagt_alles(zutaten, frueher, alt)) return false;
		// „Mehl sieben“ meint die ganze Zeile, „mit 100 g Mehl bestreuen“ kommt dazu, auch wenn dort zufällig 100 g stehen.
		if (stellen_von(frueher.text, z.name).length === alt.length && sagt_alles(zutaten, jetzt, gruppe)) return true;
		if (genannt_war(z.name)) return DIESELBEN.test(jetzt.text.slice(0, z.wo)) && zusammen(z, da) === z.menge;
		return ganz && (verwandt(z, da).length === 0 || z.menge < zusammen(z, da));
	};
	/** Diese bleiben im Satz stehen, ohne dass sich an den Zeilen etwas ändert. */
	const nur_im_satz = new Set<number>();
	const halten = (nr: number) => steckt_drin(nr, true) && !steckt_drin(nr) && nur_im_satz.add(nr);
	// „Butter schmelzen“ wird „200 g Margarine schmelzen“: Die Zeile heißt jetzt so, statt dass beide dastehen.
	for (const x of zutaten) {
		const n = neue.flat().find((z) => z.nr === statt.zeile(x.name)?.nr);
		// „Mehl und Butter“, „Butter und 450 g Mehl“: Das ist nur umgestellt.
		if (!n || !aus.includes(x) || mit_menge_wie(aus, x.name).length !== 1 || dieselbe(n.name, x.name) || stellen_von(jetzt.text, x.name).length > 0) continue;
		// Wie viel Butter es war, stand nie im Satz. Deshalb nur, wenn klar ist, dass es um dasselbe geht: nicht bei „2 EL Öl“, und nicht bei Zucker, der schon eine Zeile hat. Dann bleiben beide.
		if (gibt_es(n.name)) halten(n.nr);
		if (gibt_es(n.name) || umgerechnet(n, x.einheit) === null) continue;
		aus = aus.map((y) => (y === x ? { ...y, name: satz_anfang(n.name), lebensmittelId: null, menge: n.menge, einheit: n.einheit ?? 'Stück' } : y));
	}
	for (const alt of alte) {
		const { name } = alt[0];
		const bisher = mit_menge_wie(aus, name);
		if (bisher.length === 0) continue;
		const vorhin = gelesen(aus, bisher, frueher);
		const erklaert = zusammen_gleich(vorhin.mengen, bisher);
		const steht_noch = stellen_von(jetzt.text, name).length > 0;
		/** Was hier zählte und jetzt bei einer anderen steht. */
		const umgezogen = alt.filter((z) => vorhin.zaehlt.has(z.nr) && !dieselbe(statt.menge(z)?.name ?? name, name));
		const wandern = () => {
			for (const z of umgezogen) abgegangen.add(statt.menge(z)!.nr);
		};
		/**
		 * „200 g Dinkelmehl verrühren, das restliche Mehl unterkneten“: Es geht hier
		 * ab, auch wenn der Satz nicht sagt, wie viel es zusammen ist. Nannte er nur
		 * einen Teil („250 g Mehl“ von 500) und jetzt etwas, das es noch nicht gibt,
		 * ist das unklar, und die Zeile bleibt.
		 */
		const abziehen = () => {
			if (erklaert || umgezogen.length === 0 || umgezogen.some((z) => steckt_drin(statt.menge(z)!.nr))) return null;
			return (steht_noch && ohne_zahl(frueher.text, alt) > 0) || umgezogen.every((z) => gibt_es(statt.menge(z)!.name)) ? ohne_mengen(aus, name, umgezogen) : null;
		};
		let neu = neue.find((g) => dieselbe(g[0].name, name)) ?? [];
		// „Mehl kneten, 50 g Stärke sieben“ wird „Stärke kneten, 50 g Mehl sieben“: Beide stehen noch da, nur sagt der Satz nicht mehr, wie viel Stärke es ist.
		if (umgezogen.length > 0 && neu.length === 0 && stellen_von(jetzt.text, name).length > stellen_von(frueher.text, name).length - alt.length) {
			for (const z of umgezogen) if (gibt_es(statt.menge(z)!.name)) nur_im_satz.add(statt.menge(z)!.nr);
			continue;
		}
		const andere = neu.length > 0 ? [] : alt.map(statt.menge);
		if (andere[0] && andere.every((x) => x !== undefined) && (erklaert || !steht_noch)) {
			// An ihrer Stelle steht jetzt eine andere, „Rohrzucker“ statt „Zucker“: Die Zeile zieht mit. Gibt es die andere schon, geht die Menge dorthin.
			const eine = andere.every((x) => dieselbe(x.name, andere[0]!.name)) && !gibt_es(andere[0].name);
			// Aber nur, wenn wirklich alles davon gemeint ist: „250 g Mehl unterrühren“ sind nicht die 500 g an der Zeile, und „4 Eier“ keine 500 g.
			const alles = erklaert || (ohne_zahl(frueher.text, alt) > 0 && andere.every((x) => umgerechnet(jetzt.zutaten[x!.nr], bisher[0].einheit) !== null));
			if (eine && alles) neu = neue.find((g) => dieselbe(g[0].name, andere[0]!.name))!;
			else if (erklaert) {
				if (umgezogen.some((z) => steckt_drin(statt.menge(z)!.nr, true))) {
					for (const z of umgezogen) halten(statt.menge(z)!.nr);
					continue;
				}
				aus = aus.filter((x) => !bisher.includes(x));
				wandern();
				continue;
			}
		}
		if (neu.length === 0 && !steht_noch) {
			const ohne = abziehen();
			if (!ohne) continue;
			aus = ohne;
			wandern();
			continue;
		}

		const heisst = neu[0]?.name ?? name;
		const zeilen = dieselbe(heisst, name) ? aus : aus.map((x) => (bisher.includes(x) ? { ...x, name: satz_anfang(heisst), lebensmittelId: null } : x));
		const eigene = zeilen.filter((_, i) => bisher.includes(aus[i]));
		const nun = neu.length > 0 ? gelesen(zeilen, eigene, jetzt) : { mengen: [], zaehlt: new Set<number>() };
		let fertig: Zutatzeile[] | null = null;
		if (zusammen_gleich(nun.mengen, eigene)) {
			aus = zeilen;
			gezaehlt.push(eigene[0].name);
			if (erklaert) wandern();
			continue;
		}
		if (neu.length === 0 || !der_rest_folgt(jetzt.text, neu, neue.flat(), zutaten)) {
			const v = vergleichen({ ...nennungen_in(frueher.text, name, alt, alte.flat()), ...vorhin }, { ...nennungen_in(jetzt.text, heisst, neu, neue.flat()), ...nun }, jetzt.text, erklaert);
			if (v && nun.mengen.length > 0 && (v.ergaenzt || erklaert)) fertig = verteilt(zeilen, eigene, nun.mengen);
			else if (v && !v.ergaenzt && !der_rest_folgt(frueher.text, alt, alte.flat(), zutaten)) fertig = einzeln(zeilen, eigene, v, alt, neu, frueher.text, jetzt.text);
		}
		if (!fertig && zeilen === aus) {
			fertig = abziehen();
			if (fertig) nur_weniger.push(name);
		}
		// Unklar, wie viel es ist, aber nicht, wie es heißt.
		if (!fertig && zeilen === aus) continue;
		aus = fertig ?? zeilen;
		gezaehlt.push(eigene[0].name);
		wandern();
	}
	// Hat die andere schon eine Zeile, kommt es dort dazu, auch wenn der Satz nicht sagt, dass es dazukommt.
	const gewandert = new Set<number>();
	const ist_dabei = (l: readonly string[], z: Zahl) => l.some((n) => dieselbe(n, z.name));
	for (const g of neue.filter((x) => x.some((z) => nur_im_satz.has(z.nr)))) {
		for (const z of g) if (nur_im_satz.has(z.nr)) gewandert.add(jetzt.bereiche[z.nr][0]);
		// Es ändert sich nichts, aber weniger, als der Satz nennt, steht nie an der Zeile.
		const x = verwandt(g[0], mit_menge_wie(aus, g[0].name))[0];
		const fehlt = x ? zusammen(x, g.filter((z) => !ist_ein_teil(jetzt.text, z) && !ist_wieder(jetzt.text, z, g))) - zusammen(x, mit_menge_wie(aus, g[0].name)) : 0;
		if (x && fehlt > 0) aus = aus.map((y) => (y === x ? { ...y, menge: auf_tausendstel(y.menge! + fehlt) } : y));
	}
	for (const z of neue.flat()) {
		const da = mit_menge_wie(aus, z.name);
		if (!abgegangen.has(z.nr) || steckt_drin(z.nr) || da.length === 0 || (ist_dabei(gezaehlt, z) && !ist_dabei(nur_weniger, z))) continue;
		// „2 EL Butter erhitzen“ sagt nichts über 200 g Butter am Schritt, die der Satz bisher nicht nannte.
		if (!genannt_war(z.name) && verwandt(z, da).length === 0) continue;
		dazuzaehlen(aus, z.name, z);
		gewandert.add(jetzt.bereiche[z.nr][0]);
	}
	return { zutaten: aus, gezaehlt, gewandert };
}

/* --- Schritte teilen und verbinden ----------------------------------- */

/**
 * Jemand teilt den Schritt. Steht im Satz, wie viel davon hinten gebraucht
 * wird, geht so viel mit: je Zeile (Id) die Menge für hinten.
 */
export function mengen_hinten(zutaten: readonly Zutatzeile[], vorn: GelesenerSatz, hinten: GelesenerSatz): Map<string, number> {
	const aus = new Map<string, number>();
	const [davor, danach] = [je_zutat(zutaten, vorn), je_zutat(zutaten, hinten)];
	for (const x of zutaten) {
		if (x.menge === null) continue;
		const [hier, dort] = [davor, danach].map((l) => l.find((g) => dieselbe(g[0].name, x.name)) ?? []);
		const [vorn_ohne_zahl, hinten_ohne_zahl] = [stellen_von(vorn.text, x.name).length - hier.length, stellen_von(hinten.text, x.name).length - dort.length];
		const zeilen = mit_menge_wie(zutaten, x.name);
		const [menge, bleibt, alles] = [dort, hier, zeilen].map((l) => zusammen(x, l));
		// „Mehl kneten, | noch 50 g Mehl dazu“: Der Rest gehört nach vorn. „200 g Mehl verrühren, | das restliche Mehl unterkneten“: Er gehört nach hinten.
		const kam_dazu = menge < alles && vorn_ohne_zahl > 0 && hinten_ohne_zahl === 0 && dort.every((z) => !ist_ein_teil(hinten.text, z) && kommt_dazu(hinten.text, z));
		const rest_hinten = bleibt > 0 && bleibt + menge < alles && vorn_ohne_zahl === 0 && hinten_ohne_zahl > 0 && !hier.some((z) => ist_ein_teil(vorn.text, z));
		if (rest_hinten && zeilen.length === 1) aus.set(x.id, auf_tausendstel(alles - bleibt));
		else if (menge === 0 || !(auf_tausendstel(bleibt + menge) === alles || kam_dazu)) continue;
		else if (verwandt(x, zeilen).length === 1) aus.set(x.id, menge);
		else if (dort.some((z) => genau(z, x)) && !hier.some((z) => genau(z, x))) aus.set(x.id, x.menge);
	}
	return aus;
}

const ist_gezaehlt = (z: Mengenangabe) => gleiche_einheit(z.einheit ?? 'Stück', 'Stück');
/** „0,125 kg“: Im Satz steht die ganze Zahl, sonst sagte er etwas anderes als die Zeile. */
const menge_im_satz = (z: { menge: number; einheit: string | null }) =>
	`${z.menge.toLocaleString('de-DE', { maximumFractionDigits: 3, useGrouping: false })}${ist_gezaehlt(z) ? '' : ` ${einheit_fuer(z.menge, z.einheit!)}`}`;

/** Davor darf „100 g“ stehen: „mit 100 g Zucker“, aber nicht „den feinen 100 g Zucker“. */
const PLATZ_FUER_MENGE = /(?:^|[.,;:!?(]\s*|(?<!\p{L})(?:und|sowie|oder|mit|in|zu|aus|von|dann|danach|nun|jetzt|zuerst|zuletzt|noch|auch|de[rnms]|die|das)\s+)$/iu;

/** Zwei Schritte werden einer, und beide brauchen davon: Wie viel es hier ist, steht danach im Satz, die Zeile nennt nur die Summe. */
export function mit_menge_im_satz(text: string, { name, menge, einheit }: Zutatzeile): string {
	if (menge === null || satz_lesen(text).zutaten.some((x) => dieselbe(x.name, name))) return text;
	const [wo] = stellen_von(text, name);
	if (wo === undefined || !PLATZ_FUER_MENGE.test(text.slice(0, wo))) return text;
	return `${text.slice(0, wo)}${menge_im_satz({ menge, einheit })} ${text.slice(wo)}`;
}

/** Die Menge an der Zeile ist umgestellt. Nennt der Satz genau die alte, steht dort danach die neue, sonst widersprächen sie sich. `zeilen` sind alle des Schritts. */
export function menge_im_satz_umstellen(text: string, alt: Zutatzeile, neu: Zutatzeile, zeilen: readonly Zutatzeile[]): string {
	const satz = satz_lesen(text);
	const alle = je_zutat([alt], satz);
	const genannt = alle.find((g) => dieselbe(g[0].name, alt.name)) ?? [];
	if (genannt.length === 0 || der_rest_folgt(satz.text, genannt, alle.flat(), [alt])) return text;
	// „1 Eier“ schreibt niemand: Wird es eins oder war es eins, steht die Menge danach nur noch an der Zeile.
	const eins = ist_gezaehlt(neu) && (neu.menge === 1 || alt.menge === 1);
	const statt = neu.menge === null || eins ? '' : `${menge_im_satz({ menge: neu.menge, einheit: neu.einheit })} `;
	let treffer = genannt.filter((x) => genau(x, alt));
	// Zwei Zeilen mit 100 g Zucker, und der Satz nennt zweimal 100 g: Die erste Zeile ist die erste davon.
	const gleiche = mit_menge_wie(zeilen, alt.name).filter((x) => genau(alt, x));
	if (gleiche.length > 1) treffer = treffer.length === gleiche.length ? [treffer[gleiche.findIndex((x) => x.id === alt.id)]] : [];
	let aus = satz.roh;
	for (const z of treffer.toReversed()) {
		const [von, bis] = satz.bereiche[z.nr];
		aus = aus.slice(0, von) + statt + aus.slice(bis);
	}
	return satz_anfang(aus);
}
