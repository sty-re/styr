/**
 * Vom Kassenbon in den Vorrat, die Regeln dazu (2026-12-26). Reine
 * Funktionen, getestet in tests/kassenbon.test.ts; abgeglichen und gebucht
 * wird in lib/server/kassenbon.ts.
 */
import { gleiche_einheit, in_einheit } from './menge';

/** Eine Zeile, wie sie auf dem Bon steht. Preise bekommt Styr nicht, es braucht sie nicht. */
export type BonZeile = {
	/** Laufende Nummer auf dem Bon. */
	nr: number;
	/** Wörtlich: „G&G SPAGHETTI 500G“. */
	text: string;
	/** Was es ist, in gewöhnlichen Worten: „Spaghetti“. */
	name: string | null;
	/** Ein Lebensmittel aus Styr, das der Absender dafür hält. */
	vorschlag: string | null;
	anzahl: number;
	/** Gewogen, in kg. */
	gewicht: number | null;
	/** Was in einer Packung ist, wenn es auf dem Bon steht. */
	packung: { menge: number; einheit: string } | null;
};

/** Was sich Styr zu einem Bon-Namen gemerkt hat (Tabelle `bon_name`). */
export type Gemerkt = { menge: number | null; jeKilo: boolean };

/** Im Urlaub heißt es „MÆLK“ und „RØDKÅL“: Ausgeschrieben statt weggelassen, sonst bliebe von „ÆG“ nur ein G. */
const umlaute = (t: string) =>
	t.normalize('NFC').replace(/[äæ]/gi, 'AE').replace(/[öø]/gi, 'OE').replace(/ü/gi, 'UE').replace(/å/gi, 'AA').replace(/ß/g, 'SS').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** „JA! H-Milch 3,5 %“ → „JAHMILCH35“: gleich, egal wie Leerzeichen, Punkte und Groß und Klein gelesen wurden. */
export const bon_kennung = (text: string) => umlaute(text).toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Unter welchen Namen eine Kette auftritt. Überall dort heißen dieselben Sachen auf dem Bon gleich. */
const KETTEN: [RegExp, string][] = [
	[/\bedeka\b|\be[\s-]?(?:center|neukauf|aktiv)|\bnah\s?(?:&|und)\s?gut\b|\bmarktkauf\b/i, 'EDEKA'],
	[/\brewe\b|\bnahkauf\b/i, 'REWE'],
	[/\baldi\b|\bhofer\b/i, 'ALDI'],
	[/\blidl\b/i, 'LIDL'],
	[/\bnetto\b/i, 'NETTO'],
	[/\bdm\b/i, 'DM']
];

/** „E center Musterstadt“ und „EDEKA Meyer“ → „EDEKA“. Unbekanntes behält seinen Namen, ohne Angabe leer. */
export function laden_kennung(laden: string | null | undefined): string {
	const t = laden?.trim() ?? '';
	return KETTEN.find(([muster]) => muster.test(t))?.[1] ?? bon_kennung(t).slice(0, 40);
}

const MASSE = new Set(['g', 'kg', 'ml', 'l']);
const ist_stueck = (einheit: string) => gleiche_einheit(einheit, 'Stück');
const runden = (x: number) => Math.round(x * 1000) / 1000;
const ganz = (x: number) => runden(x) >= 1 && Number.isInteger(runden(x));

/**
 * Was eine Zeile im Vorrat ausmacht, in `einheit`. `null` heißt: Das sagt
 * der Bon nicht, da muss ein Mensch ran. Geraten wird nie.
 *
 * `lose` ist, was der Vorrat einzeln zählt und der Laden im Netz verkauft:
 * 1 kg Zwiebeln ist nicht eine Zwiebel.
 *
 * Gewogenes rechnet Styr mit `in_einheit()` um, wie das Gewicht aus einem
 * GS1-Code: Es verschiebt sich nur das Komma.
 */
export function menge_deuten(z: Pick<BonZeile, 'anzahl' | 'gewicht' | 'packung'>, einheit: string, gemerkt?: Gemerkt | null, lose = false): number | null {
	if (z.gewicht !== null) {
		const gewogen = in_einheit(z.gewicht, 'kg', einheit);
		if (gewogen !== null) return runden(gewogen);
		if (gemerkt?.jeKilo && gemerkt.menge) return Math.max(1, Math.round(z.gewicht * gemerkt.menge));
		// Beim letzten Mal war kein Gewicht zu lesen, und „1 Stück“ war geraten: Dann sagt es über 1,2 kg nichts.
		if (gemerkt?.menge && !ist_stueck(einheit)) return runden(z.anzahl * gemerkt.menge);
		// Hack oder Käse mit eigenem Gewicht ist eine Packung. Lose Bananen sind nicht ein Stück.
		return ist_stueck(einheit) || MASSE.has(einheit) ? null : z.anzahl;
	}
	// Je Kilo gemerkt, und diesmal steht kein Gewicht da: Vielleicht war es nur nicht zu lesen.
	if (gemerkt?.jeKilo) return null;
	if (gemerkt?.menge) return runden(z.anzahl * gemerkt.menge);
	const inhalt = z.packung && in_einheit(z.packung.menge, z.packung.einheit, einheit);
	if (inhalt) return runden(z.anzahl * inhalt);
	if (lose && z.packung && ist_stueck(einheit)) return null;
	return MASSE.has(einheit) ? null : z.anzahl;
}

/**
 * Was sich Styr merkt, wenn jemand sagt, dass diese Zeile zusammen `menge`
 * ergibt: beim nächsten Mal je Stück auf dem Bon, bei Gewogenem in Stück je
 * Kilo (6 Bananen auf 1,2 kg sind 5 je Kilo). Gewogenes in g oder kg sagt
 * jeder Bon selbst.
 *
 * „3 l“ bei zwei Packungen zu 1 l heißt nicht, dass in jeder 1,5 l sind: Die
 * Anzahl war falsch gelesen, oder es ist schon etwas davon getrunken. Das gilt
 * nur für diesen Bon. `bisher` ist, was bis dahin gemerkt war, je Stück und in
 * derselben Einheit.
 */
export function menge_merken(z: Pick<BonZeile, 'anzahl' | 'gewicht' | 'packung'>, menge: number, einheit: string, bisher: number | null = null): Gemerkt {
	if (z.gewicht !== null) {
		if (in_einheit(1, 'kg', einheit) !== null) return { menge: null, jeKilo: false };
		if (ist_stueck(einheit)) return { menge: menge / z.gewicht, jeKilo: true };
	}
	const je = menge / z.anzahl;
	const gedruckt = z.packung ? in_einheit(z.packung.menge, z.packung.einheit, einheit) : null;
	if (gedruckt && ganz(menge / gedruckt)) return { menge: gedruckt, jeKilo: false };
	const bekannt = gedruckt ?? bisher ?? (MASSE.has(einheit) ? null : 1);
	if (bekannt && ganz(menge / bekannt) && !ganz(je / bekannt)) return { menge: bekannt, jeKilo: false };
	return { menge: je, jeKilo: false };
}

/** Wie etwas, das noch nicht im Vorrat steht, dort stehen könnte. Mehl steht in Rezepten in g, deshalb nicht in kg. */
export function menge_vorschlagen(z: Pick<BonZeile, 'anzahl' | 'gewicht' | 'packung'>, standardEinheit: string | null): { menge: number; einheit: string } {
	const m = standardEinheit ? menge_deuten(z, standardEinheit) : null;
	if (standardEinheit && m !== null) return { menge: m, einheit: standardEinheit };
	const p = z.gewicht !== null ? { menge: z.gewicht, einheit: 'kg' } : z.packung && { menge: z.anzahl * z.packung.menge, einheit: z.packung.einheit };
	if (!p) return { menge: z.anzahl, einheit: 'Packung' };
	return p.einheit === 'kg' ? { menge: runden(p.menge * 1000), einheit: 'g' } : { menge: runden(p.menge), einheit: p.einheit };
}

/* ------------------------------------------------------------------ */
/* Nichts doppelt                                                      */
/* ------------------------------------------------------------------ */

/** Wann an der Kasse. Stand keine Uhrzeit auf dem Bon (`genau: false`), ist es Mitternacht, und es zählt der ganze Tag. */
export type Kasse = { kasseAm: Date; genau: boolean };
export const kasse_von = (b: { tag: string; uhrzeit: string | null }): Kasse => ({ kasseAm: new Date(`${b.tag}T${b.uhrzeit ?? '00:00'}:00`), genau: b.uhrzeit !== null });

const STUNDE = 3_600_000;
/**
 * Was zu einem Einkauf gehört, von der Kasse aus gerechnet:
 * - Abgehakt (`haken_…`) wird im Laden, also davor, oder später, wenn es jemand
 *   vergessen hat. Dann stand es aber schon vorher auf der Liste (`notiert_bis`).
 * - Eingeräumt (`ab`, `bis`) wird danach, manches erst am nächsten Vormittag:
 *   Das Wasser stand über Nacht im Auto. Wer nach dem Mittag dasselbe
 *   einräumt, war noch einmal einkaufen.
 * Etwas Luft davor, denn Kassenuhren gehen falsch, vor allem nach der
 * Zeitumstellung. Ohne Uhrzeit zählt der ganze Tag, beim Abgehakten auch der
 * nächste.
 */
export function zeiten({ kasseAm, genau }: Kasse) {
	const um = (stunden: number) => new Date(kasseAm.getTime() + stunden * STUNDE);
	const mittag = new Date(kasseAm);
	mittag.setHours(36, 0, 0, 0);
	return genau
		? { haken_ab: um(-4), haken_bis: um(36), notiert_bis: um(1.5), ab: um(-1.5), bis: mittag < um(24) ? mittag : um(24) }
		: { haken_ab: um(0), haken_bis: um(48), notiert_bis: um(24), ab: um(0), bis: mittag };
}

/** Wann gekauft wurde. Ohne Uhrzeit am Mittag, und an einem Bon von heute eben erst: Sonst hielte die Station für alt, was gerade ausgepackt wird. */
export function gekauft_am({ kasseAm, genau }: Kasse, jetzt: Date): Date {
	if (genau) return kasseAm;
	const seither = jetzt.getTime() - kasseAm.getTime();
	return seither < 24 * STUNDE ? jetzt : new Date(kasseAm.getTime() + 12 * STUNDE);
}

/** Eine Zeile, die eingeräumt ist oder werden soll. `anzahl`: wie viele Stück auf dem Bon, `am`: wann der Bon sie einräumt. */
export type Deckbar = Kasse & { lebensmittelId: string; menge: number; einheit: string; anzahl: number; am: Date };

/** Was jemand anders gebucht hat. */
export type Fremd = {
	id: string;
	lebensmittelId: string;
	quelle: string;
	menge: number;
	einheit: string;
	/** Wie viele Packungen das waren, wenn ein Gerät sie gezählt hat. */
	stueck: number | null;
	zeitpunkt: Date;
	/** Die Vorratszeile dazu gibt es noch. Mit einer gelöschten ist auch die Ware weg. */
	da: boolean;
	/** Die Käufe dazu, wenn man sie kennt. Sie sagen genauer als die Uhr, zu welchem Einkauf es gehört. */
	kaeufe: { gekauftAm: Date; notiertAm: Date | null; menge: number | null }[];
	/** Plus und gleich wieder Minus war ein Versehen. */
	versehen: { am: Date; menge: number }[];
};

/** So viel von `buchung` steht für diese Zeile. `menge` in der Einheit der Buchung, `zaehlt` in der der Zeile. */
export type Deckung<Z = Deckbar> = { zeile: Z; buchung: string; menge: number; zaehlt: number };

/** Womit etwas eingeräumt wird, das auch auf einem Bon steht. */
export const EINRAEUMT = ['liste', 'station', 'kamera'];
/** Zählt nur, was vor dem Bon kam: Wer danach auf + tippt oder wiegt, sieht den Bestand vor sich und meint ihn so. */
export const VORHER = ['hand', 'waage'];

/**
 * Was eine Einheit einer fremden Buchung in der Einheit der Zeile ausmacht.
 * Ein Scan ist ein Stück auf dem Bon, auch wenn er 250 g bucht und der Vorrat
 * Packungen führt. `null`: nicht zu vergleichen, 500 g von der Liste und
 * „1 Packung“ auf dem Bon.
 */
export function je_einheit(z: Pick<Deckbar, 'menge' | 'einheit' | 'anzahl'>, b: Pick<Fremd, 'menge' | 'einheit' | 'stueck'>): number | null {
	const direkt = in_einheit(1, b.einheit, z.einheit);
	if (direkt !== null) return direkt;
	const stueck = b.stueck ?? (MASSE.has(b.einheit) || ist_stueck(b.einheit) !== ist_stueck(z.einheit) ? null : b.menge);
	return stueck && b.menge > 0 ? ((stueck / b.menge) * z.menge) / z.anzahl : null;
}

/** Wie viel dieser Buchung zu diesem Einkauf gehört, in ihrer Einheit. */
export function dabei(f: Fremd, z: Deckbar): number {
	if (f.lebensmittelId !== z.lebensmittelId || !(f.menge > 0) || !f.da) return 0;
	const w = zeiten(z);
	if (VORHER.includes(f.quelle)) {
		// Erst ab der Kasse: Wer davor etwas berichtigt, zählt nach, was fehlt. Ohne Uhrzeit sagt der Bon nicht, was davor war.
		if (!z.genau || f.zeitpunkt < z.kasseAm || f.zeitpunkt > w.bis || f.zeitpunkt > z.am) return 0;
		return f.menge - f.versehen.reduce((s, v) => s + (v.am <= z.am ? v.menge : 0), 0);
	}
	if (!EINRAEUMT.includes(f.quelle)) return 0;
	const danach_notiert = (k: Fremd['kaeufe'][number]) => k.notiertAm !== null && k.notiertAm > w.notiert_bis;
	const diese = f.kaeufe.filter((k) => k.gekauftAm >= w.haken_ab && k.gekauftAm <= w.haken_bis && !danach_notiert(k));
	if (f.kaeufe.length > 0 && diese.length === f.kaeufe.length) return f.menge;
	if (f.quelle === 'liste' && f.kaeufe.length > 0) return diese.reduce((s, k) => s + (k.menge ?? 1), 0);
	// Ein Scan: Sonst sagt es die Uhr, denn die Station hängt ihn an den ältesten offenen Kauf, und der ist vielleicht von vorgestern und
	// nie eingeräumt worden. Nur was erst nach der Kasse notiert wurde, ist sicher ein anderer Einkauf.
	if (f.kaeufe.some(danach_notiert)) return 0;
	// Die Luft vor der Kasse ist für falsch gehende Uhren. Nennt der Scan einen anderen Kauf, war er wirklich davor.
	return f.zeitpunkt >= (f.kaeufe.length > 0 ? z.kasseAm : w.ab) && f.zeitpunkt <= w.bis ? f.menge : 0;
}

/** Vielleicht war es dieser Einkauf, aber es ist nicht zu sagen: Dann soll es jemand ansehen. */
export function fraglich(f: Fremd, z: Deckbar): boolean {
	if (dabei(f, z) > 0) return je_einheit(z, f) === null;
	return VORHER.includes(f.quelle) && !z.genau && f.da && f.menge > 0 && f.lebensmittelId === z.lebensmittelId && f.zeitpunkt >= z.kasseAm && f.zeitpunkt <= zeiten(z).bis && f.zeitpunkt <= z.am;
}

/** Drei Packungen zu 333,333 g sind ein Kilo. */
const fast_nichts = (rest: number, von: number) => rest <= Math.max(0.0005, von * 0.002);

/**
 * Verteilt, was andere eingeräumt haben, auf die Zeilen der Bons. Von jeder
 * Buchung zählt jede Menge nur einmal, und was schon zugeteilt ist, bleibt,
 * solange es stimmt. Danach ist nichts mehr frei, was eine Zeile brauchen
 * könnte: der früheste Einkauf zuerst, die früheste Buchung zuerst, aber was
 * noch vor der Kasse kam, zuletzt. Das gehörte vielleicht doch zu einem anderen.
 *
 * Dieselbe Rechnung sagt vorher, was geschähe, und stimmt nachher (server/bon_zeilen.ts).
 * `frei`: was von einer Buchung übrig ist, `rest`: was an einer Zeile der Bon selbst bucht.
 */
export function verteilen<Z extends Deckbar>(zeilen: Z[], fremde: Fremd[], schon: Deckung<Z>[]) {
	const je_id = new Map(fremde.map((f) => [f.id, f]));
	const frei = new Map(fremde.map((f) => [f.id, Math.max(0, f.menge)]));
	const fehlt = new Map(zeilen.map((z) => [z, z.menge]));
	const aus = new Map<Z, Map<string, Deckung<Z>>>(zeilen.map((z) => [z, new Map()]));
	const nehmen = (z: Z, f: Fremd, je: number, hoechstens: number) => {
		const offen = fehlt.get(z)!;
		if (fast_nichts(offen, z.menge)) return;
		const da = Math.min(frei.get(f.id)!, Math.max(0, hoechstens));
		const zaehlt = Math.min(offen, runden(da * je));
		const menge = Math.min(da, runden(zaehlt / je));
		if (menge <= 0 || zaehlt <= 0) return;
		const d = aus.get(z)!.get(f.id) ?? { zeile: z, buchung: f.id, menge: 0, zaehlt: 0 };
		aus.get(z)!.set(f.id, { ...d, menge: runden(d.menge + menge), zaehlt: runden(d.zaehlt + zaehlt) });
		frei.set(f.id, runden(frei.get(f.id)! - menge));
		fehlt.set(z, runden(offen - zaehlt));
	};
	for (const d of schon) {
		const f = je_id.get(d.buchung);
		if (f && fehlt.has(d.zeile)) nehmen(d.zeile, f, je_einheit(d.zeile, f) ?? d.zaehlt / d.menge, d.menge);
	}
	const reihe = [...fremde].sort((a, b) => a.zeitpunkt.getTime() - b.zeitpunkt.getTime());
	for (const z of [...zeilen].sort((a, b) => a.kasseAm.getTime() - b.kasseAm.getTime())) {
		for (const f of [...reihe.filter((f) => f.zeitpunkt >= z.kasseAm), ...reihe.filter((f) => f.zeitpunkt < z.kasseAm)]) {
			const je = je_einheit(z, f);
			// Eine Runde an der Liste enthält vielleicht zwei Einkäufe. Dann zählt für alle Zeilen dieses Einkaufs zusammen nur seiner.
			const hier = zeilen.reduce((s, x) => s + (x.kasseAm.getTime() === z.kasseAm.getTime() ? (aus.get(x)!.get(f.id)?.menge ?? 0) : 0), 0);
			if (je) nehmen(z, f, je, runden(dabei(f, z) - hier));
		}
	}
	return {
		deckungen: [...aus.values()].flatMap((m) => [...m.values()]),
		frei,
		rest: new Map(zeilen.map((z) => [z, fast_nichts(fehlt.get(z)!, z.menge) ? 0 : fehlt.get(z)!]))
	};
}
