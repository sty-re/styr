/**
 * Zerlegt eine Eingabe wie "2 Liter Milch", "ein Karton Milch" oder
 * "500g Mehl" in Menge, Einheit und Namen.
 *
 * entering-data.md: "offers choices over typing" und "validates
 * dynamically" – Styr nimmt entgegen, was Menschen tippen, statt drei
 * getrennte Felder zu verlangen. Passt nichts, ist alles der Name;
 * eine Fehlermeldung fuer eine Schreibweise gibt es nicht.
 *
 * Zahlwoerter kamen am 2026-11-16 dazu, nachdem "ein karton milch" als
 * ganzer Name in der Datenbank landete.
 */

/** Gesprochene Zahlen bis zwoelf. Darueber tippt niemand mehr aus. */
const zahlwoerter: Record<string, number> = {
	ein: 1,
	eine: 1,
	einen: 1,
	eins: 1,
	zwei: 2,
	drei: 3,
	vier: 4,
	fuenf: 5,
	fünf: 5,
	sechs: 6,
	sieben: 7,
	acht: 8,
	neun: 9,
	zehn: 10,
	elf: 11,
	zwoelf: 12,
	zwölf: 12,
	dutzend: 12
};

/**
 * Einheiten und Gebinde. Der Schluessel ist kleingeschrieben, der Wert
 * die Schreibweise, in der Styr speichert – seit 2026-12-06 immer die
 * Einzahl (styr-intern #12). Die Anzeige passt sie der Zahl an (`#lib/menge`).
 */
const einheiten: Record<string, string> = {
	// Gewicht und Volumen
	g: 'g',
	gr: 'g',
	'gr.': 'g',
	gramm: 'g',
	kg: 'kg',
	kilo: 'kg',
	kilogramm: 'kg',
	ml: 'ml',
	l: 'l',
	liter: 'l',
	// Stueck
	stk: 'Stück',
	st: 'Stück',
	stueck: 'Stück',
	stück: 'Stück',
	// Gebinde
	pck: 'Packung',
	pkg: 'Packung',
	packung: 'Packung',
	packungen: 'Packung',
	karton: 'Karton',
	kartons: 'Karton',
	kasten: 'Kasten',
	kästen: 'Kasten',
	kaesten: 'Kasten',
	kiste: 'Kiste',
	kisten: 'Kiste',
	dose: 'Dose',
	dosen: 'Dose',
	glas: 'Glas',
	glaeser: 'Glas',
	gläser: 'Glas',
	becher: 'Becher',
	flasche: 'Flasche',
	flaschen: 'Flasche',
	tuete: 'Tüte',
	tüte: 'Tüte',
	tueten: 'Tüte',
	tüten: 'Tüte',
	beutel: 'Beutel',
	netz: 'Netz',
	netze: 'Netz',
	schale: 'Schale',
	schalen: 'Schale',
	bund: 'Bund',
	kopf: 'Kopf',
	köpfe: 'Kopf',
	koepfe: 'Kopf',
	tafel: 'Tafel',
	tafeln: 'Tafel',
	rolle: 'Rolle',
	rollen: 'Rolle',
	scheibe: 'Scheibe',
	scheiben: 'Scheibe',
	// Kochloeffel und Co. – in Rezepten allgegenwaertig. Ohne sie wurde
	// aus "1 EL Zucker" ein Lebensmittel namens "EL Zucker" (Test vom
	// 2026-11-17).
	el: 'EL',
	essloeffel: 'EL',
	esslöffel: 'EL',
	eßlöffel: 'EL',
	tl: 'TL',
	teeloeffel: 'TL',
	teelöffel: 'TL',
	prise: 'Prise',
	'pr.': 'Prise',
	prisen: 'Prise',
	zehe: 'Zehe',
	zehen: 'Zehe',
	// Aus Rezepten im Netz (2026-12-04, Rezeptimport): Abkürzungen mit
	// Punkt und Maße, die beim Übernehmen sonst im Namen landeten
	// ("Msp. Backpulver").
	msp: 'Msp.',
	'msp.': 'Msp.',
	messerspitze: 'Msp.',
	'pck.': 'Packung',
	'pkg.': 'Packung',
	päckchen: 'Packung',
	paeckchen: 'Packung',
	'stk.': 'Stück',
	'el.': 'EL',
	'tl.': 'TL',
	tasse: 'Tasse',
	tassen: 'Tasse',
	stange: 'Stange',
	stangen: 'Stange',
	zweig: 'Zweig',
	zweige: 'Zweig',
	// Gebinde aus Rezepten (2026-12-27): Aus „1 Würfel Hefe“ in einem Satz wurde die Zutat „Würfel“.
	würfel: 'Würfel',
	blatt: 'Blatt',
	blätter: 'Blatt',
	stängel: 'Stängel',
	stengel: 'Stängel',
	stiel: 'Stiel',
	stiele: 'Stiel',
	knolle: 'Knolle',
	knollen: 'Knolle',
	handvoll: 'Handvoll',
	schuss: 'Schuss',
	spritzer: 'Spritzer',
	tropfen: 'Tropfen',
	pkt: 'Packung',
	'pkt.': 'Packung',
	cl: 'cl',
	dl: 'dl'
};

/** „Prisen“ → „Prise“, „Gramm“ → „g“; null, wenn das Wort keine Einheit ist. */
export const einheit_lesen = (wort: string): string | null =>
	Object.hasOwn(einheiten, wort.toLowerCase()) ? einheiten[wort.toLowerCase()] : null;

/** Alle Wörter für diese Einheit, kleingeschrieben: „Blatt“ steht auch als „blätter“ da. */
export const schreibweisen = (einheit: string): string[] => [...new Set([einheit.toLowerCase(), ...Object.keys(einheiten).filter((w) => einheiten[w] === einheit)])];

const BRUCHZEICHEN: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
/** Drittel auf zwei Stellen, „1/8 l“ genau: Das sind 125 ml und nicht 130. */
const bruch_runden = (x: number) => {
	const genau = Math.round(x * 1000) / 1000;
	return Math.abs(genau - x) < 1e-9 ? genau : Math.round(x * 100) / 100;
};

/**
 * "ein", "1", "1,5" – oder nichts. Seit 2026-12-06 (styr-intern #2) auch
 * "1.000" (Tausenderpunkt, also tausend), "1/2", "½" und "1½".
 */
export function menge_lesen(wort: string): number | null {
	const k = wort.toLowerCase();
	if (Object.hasOwn(zahlwoerter, k)) return zahlwoerter[k];
	// Punkt und genau drei Ziffern danach: in Deutschland ein Tausenderpunkt. Nach einer Null vorn („0.500 kg“) nicht, das ist ein Komma.
	if (/^[1-9]\d{0,2}(?:\.\d{3})+$/.test(wort)) return Number(wort.replace(/\./g, ''));
	if (/^\d+(?:[.,]\d+)?$/.test(wort)) return Number(wort.replace(',', '.'));
	const bruch = wort.match(/^(\d+)\/(\d+)$/);
	if (bruch && Number(bruch[2]) > 0) return bruch_runden(Number(bruch[1]) / Number(bruch[2]));
	const zeichen = wort.match(/^(\d*)([½¼¾⅓⅔⅛])$/);
	if (zeichen) return bruch_runden(Number(zeichen[1] || 0) + BRUCHZEICHEN[zeichen[2]]);
	return null;
}

/** "1 1/2" und "1 ½": ganze Zahl, dann ein Bruch – zusammen eine Menge. */
function gemischte_zahl(ganz: string, bruch: string | undefined): number | null {
	if (!bruch || !/^\d+$/.test(ganz) || !/^(?:\d+\/\d+|[½¼¾⅓⅔⅛])$/.test(bruch)) return null;
	const teil = menge_lesen(bruch);
	return teil !== null && teil < 1 ? bruch_runden(Number(ganz) + teil) : null;
}

/** Eine Zahl mitten im Text, als Muster: „2“, „1,5“, „1/2“, „1½“, „1 1/2“. Gelesen mit `zahl_lesen()`. */
export const ZAHL_IM_TEXT = String.raw`\d+\s+\d+/\d+|\d+(?:[.,/]\d+)?(?:\s?[½¼¾⅓⅔⅛])?|[½¼¾⅓⅔⅛]`;

export function zahl_lesen(text: string): number | null {
	const teile = text.trim().match(/^(\d+)\s*(?:\s(\d+\/\d+)|([½¼¾⅓⅔⅛]))$/);
	return teile ? gemischte_zahl(teile[1], teile[2] ?? teile[3]) : menge_lesen(text.trim());
}

/** „2 gehäufte EL“, „1 knapper TL“: Das Wort gehört zum Maß, nicht zur Ware. Nur, wo danach eine Einheit steht. */
export const ZUM_MASS = /^(?:gehäuft|geh|gestrichen|gestr|knapp|reichlich|leicht)(?:e[nrs]?)?\.?$/iu;

const ZAHL_VORN = String.raw`${ZAHL_IM_TEXT}|(?:${Object.keys(zahlwoerter).join('|')})(?!\p{L})`;
const SPANNE = new RegExp(String.raw`^(${ZAHL_VORN})\s*(?:[-–—]|bis|oder)\s*(${ZAHL_VORN})(?![\d.,/–—-])`, 'iu');

/** „3–4 Tomaten“, „1 bis 2 EL“, „ein oder zwei“: Es gilt die größere Zahl, lieber eine zu viel im Haus. */
const spanne_aufloesen = (text: string): string =>
	text.replace(SPANNE, (ganz, von: string, bis: string) => {
		const [a, b] = [zahl_lesen(von), zahl_lesen(bis)];
		return a === null || b === null ? ganz : a > b ? von : bis;
	});

/** Eine Menge, wie jemand sie in ein Zahlenfeld tippt: „1 1/2“, „3-4“. null: keine Zahl. */
export const zahl_tippen = (text: string): number | null => zahl_lesen(spanne_aufloesen(text.trim()));

export function eingabe_zerlegen(text: string): {
	menge: number | null;
	einheit: string | null;
	name: string;
} {
	const roh = spanne_aufloesen(text.trim().replace(/\s+/g, ' '))
		// "2 x Sahne", "2x Hefe", "3 × Joghurt": das Mal-Zeichen fällt weg.
		.replace(/^(\d[\d.,/]*|\d*[½¼¾⅓⅔⅛])\s*[x×](?= )/i, '$1');
	if (!roh) return { menge: null, einheit: null, name: '' };

	// "500g Mehl" – Zahl und Einheit ohne Leerzeichen dazwischen.
	const zusammen = roh.match(/^(\d[\d.,/]*|\d*[½¼¾⅓⅔⅛])([a-zA-ZäöüÄÖÜ]+)\s+(.+)$/);
	if (zusammen) {
		const [, zahl, wort, rest] = zusammen;
		const einheit = einheit_lesen(wort);
		const menge = menge_lesen(zahl);
		if (einheit && menge !== null) {
			return { menge, einheit, name: rest.trim() };
		}
	}

	let teile = roh.split(' ');
	let menge = gemischte_zahl(teile[0], teile[1]);
	if (menge !== null) teile = teile.slice(1);
	else menge = menge_lesen(teile[0]);
	if (menge === null || teile.length < 2) {
		return { menge: null, einheit: null, name: roh };
	}
	const nach_mass = teile.findIndex((t, i) => i > 0 && !ZUM_MASS.test(t));
	if (nach_mass > 1 && einheit_lesen(teile[nach_mass])) teile = [teile[0], ...teile.slice(nach_mass)];

	// "2 Liter Milch" – Einheit steht an zweiter Stelle.
	const einheit = einheit_lesen(teile[1]);
	if (einheit && teile.length >= 3) {
		return { menge, einheit, name: teile.slice(2).join(' ') };
	}

	// "3 Zitronen" – Zahl ohne Einheit.
	return { menge, einheit: null, name: teile.slice(1).join(' ') };
}

/**
 * Nur Menge und Einheit, ohne Namen: "500 g", "2", "1,5 kg", "3 Kisten"
 * (2026-12-04, für "Menge ändern" im Kontextmenü der Liste). Eine
 * bekannte Einheit wird vereinheitlicht ("Liter" → "l"), eine fremde
 * bleibt, wie sie getippt wurde. Leer heißt: keine Menge.
 */
export function menge_zerlegen(text: string): { menge: number | null; einheit: string | null } {
	const roh = spanne_aufloesen(text.trim().replace(/\s+/g, ' '));
	if (!roh) return { menge: null, einheit: null };
	// "1 1/2 l"
	const [w1, w2, ...weiter] = roh.split(' ');
	const gemischt = gemischte_zahl(w1, w2);
	if (gemischt !== null) {
		const wort = weiter.join(' ');
		return { menge: gemischt, einheit: wort ? (einheit_lesen(wort) ?? wort) : null };
	}
	// "500g" ohne Leerzeichen, sonst das erste Wort ("ein Glas").
	const zahl = roh.match(/^(\d[\d.,/]*|\d*[½¼¾⅓⅔⅛])\s*(.*)$/);
	const [erstes, rest] = zahl
		? [zahl[1], zahl[2]]
		: [roh.split(' ')[0], roh.split(' ').slice(1).join(' ')];
	const menge = menge_lesen(erstes);
	if (menge === null) return { menge: null, einheit: einheit_lesen(roh) ?? roh };
	const wort = rest.trim();
	return { menge, einheit: wort ? (einheit_lesen(wort) ?? wort) : null };
}

/**
 * Macht aus "milch" ein "Milch". Nur der erste Buchstabe, damit
 * "Rote Bete" nicht zu "Rote bete" wird und Eigennamen bleiben, wie
 * sie getippt wurden.
 */
export function name_aufraeumen(name: string): string {
	const n = name.trim();
	if (!n) return n;
	return n.charAt(0).toUpperCase() + n.slice(1);
}

/* ---------------------------------------------------------------- *
 * Vorschlaege beim Tippen
 * ---------------------------------------------------------------- */

/** Ein Lebensmittel, wie Styr es schon kennt. */
export type Bekanntes = { name: string; einheit: string | null };

/**
 * Faltet einen Namen auf eine Form, in der sich vergleichen laesst,
 * ohne auf Gross- und Kleinschreibung oder Umlaute zu achten:
 * "Müsli" und "muesli" landen beide auf "musli".
 *
 * Auch termine.ts vergleicht damit – "naechste" und "nächste" sollen
 * beide als Termin durchkommen.
 *
 * Beide Seiten des Vergleichs laufen durch dieselbe Faltung. Dadurch
 * kann sie nie einen Treffer verschlucken, nur im seltenen Fall einen
 * zusaetzlichen zulassen – die Richtung, in die man sich bei einer
 * Suche irren moechte.
 */
export function falten(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/ß/g, 'ss')
		.replace(/ae/g, 'a')
		.replace(/oe/g, 'o')
		.replace(/ue/g, 'u');
}

/**
 * Sucht zu einem angefangenen Namen die passenden bekannten
 * Lebensmittel. Treffer am Wortanfang stehen vor Treffern in der
 * Mitte: wer "mil" tippt, meint eher Milch als Buttermilch.
 *
 * entering-data.md: "offers choices over typing". Am iPhone ist jeder
 * nicht getippte Buchstabe ein Gewinn.
 *
 * Ab zwei Buchstaben, sonst stehen bei "M" acht Vorschlaege im Weg.
 * Der wortwoertlich gleiche Name wird weggelassen – da ist er schon
 * fertig getippt und die Zeile nur noch Verdeckung. "muesli" bleibt
 * aber ein Treffer auf "Müsli": sonst entstuende beim Eintragen ein
 * zweites Lebensmittel mit derselben Bedeutung.
 */
export function treffer_finden(
	suchbegriff: string,
	bekannte: readonly Bekanntes[],
	anzahl = 5
): Bekanntes[] {
	const wortwoertlich = suchbegriff.trim().toLowerCase();
	const suche = falten(suchbegriff.trim());
	if (suche.length < 2) return [];

	const anfang: Bekanntes[] = [];
	const mitte: Bekanntes[] = [];

	for (const l of bekannte) {
		const name = falten(l.name);
		if (l.name.toLowerCase() === wortwoertlich) continue;
		if (name.startsWith(suche)) anfang.push(l);
		else if (name.includes(suche)) mitte.push(l);
		if (anfang.length >= anzahl) break;
	}

	return [...anfang, ...mitte].slice(0, anzahl);
}

/** Maßeinheiten, die eine bloße Zahl erben darf ("2 Milch" ist "2 l"). */
const MASSEINHEITEN = new Set(['g', 'kg', 'ml', 'l']);

/**
 * Welche Einheit ein neuer Posten bekommt (2026-12-04, Entscheidung).
 *
 * Getippt schlägt alles. Fehlt die Einheit, erbt der Posten die
 * Standardeinheit des Lebensmittels – bei einer Zahl aber nur, wenn das
 * eine Maßeinheit ist. Sonst ist die Zahl ein Zählwert: "4 Tomaten"
 * sind vier Stück, nicht vier Dosen, nur weil jemand zuerst "2 Dosen
 * Tomaten" in den Vorrat getippt hat. Ohne Zahl ("Salz") bleibt die
 * Standardeinheit, dann vergleicht der Vorrat in derselben Einheit.
 */
export function einheit_waehlen(
	menge: number | null,
	einheit: string | null,
	standard: string | null
): string | null {
	if (einheit) return einheit;
	if (menge === null) return standard;
	return standard && MASSEINHEITEN.has(standard) ? standard : 'Stück';
}
