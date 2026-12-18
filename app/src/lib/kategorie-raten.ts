/**
 * Ordnet ein Lebensmittel einer Kategorie zu, damit die Einkaufsliste
 * nach dem Weg durch den Laden sortiert ist statt alles unter
 * "Sonstiges" zu sammeln.
 *
 * Bewusst eine schlichte Wortliste, kein Wörterbuchdienst: Sie deckt
 * ab, was in diesem Haushalt tatsächlich auf der Liste steht, ist
 * nachvollziehbar und braucht kein Netz. Was sie nicht kennt, landet
 * in "Sonstiges" – das ist kein Fehler, sondern die Rückfallebene.
 * Die Kategorie lässt sich später an der Zeile ändern.
 *
 * Getroffen wird in fünf Stufen, von der eindeutigsten Aussage zur
 * vagsten. Die Reihenfolge ist der eigentliche Inhalt dieser Datei,
 * nicht die Wortlisten.
 */

/**
 * Stufe 1: Tiefkühl schlägt alles andere, unabhängig von der
 * Trefferlänge. "Kartoffelkroketten" sind Tiefkühlkost und kein
 * Gemüse, obwohl "kartoffel" der längere Treffer wäre – die
 * Zubereitungsform sagt mehr über den Lagerort als der Rohstoff.
 * Deshalb steht diese Liste vor dem Längenvergleich und nicht darin.
 */
const tiefkuehl_begriffe = [
	'tiefkühl',
	'tiefkuehl',
	'gefroren',
	'gefrorene',
	// Was typischerweise aus der Truhe kommt (2026-11-16).
	'pizza',
	'pommes',
	'krokette',
	'rösti',
	'roesti',
	'wedges',
	'kartoffelwedges',
	'nugget',
	'chicken wings',
	'fischstäbchen',
	'fischstaebchen',
	'backfisch',
	'frühlingsrolle',
	'fruehlingsrolle',
	'cordon bleu',
	'flammkuchen',
	'rahmspinat',
	'blattspinat',
	'beerenmischung',
	'eiscreme',
	'speiseeis',
	'softeis',
	'wassereis',
	'eiswürfel',
	'eiswuerfel',
	'eiskonfekt',
	'sorbet'
];

/**
 * Stufe 2: Begriffe, die nur als ganzes Wort zählen. "tk" wäre als
 * Teilstring in zu vielen Wörtern enthalten, als ganzes Wort ist es
 * eindeutig – und es steht vor dem Längenvergleich, damit "TK Erbsen"
 * nicht wegen "erbse" im Gemüseregal landet.
 */
const ganze_woerter: Array<[string, string]> = [
	['tk', 'tiefkuehl'],
	['tk-ware', 'tiefkuehl']
];

/**
 * Stufe 3: Wortendungen. Ein Wort auf "-eis" ist Speiseeis, egal
 * welche Sorte – damit die Liste nicht jede Geschmacksrichtung
 * aufzählen muss. Die Ausnahmen sind die Wörter, bei denen die
 * Endung zufällig gleich lautet.
 */
const endungen: Array<{ endung: string; kategorie: string; ausser: string[] }> = [
	{
		endung: 'eis',
		kategorie: 'tiefkuehl',
		ausser: ['reis', 'preis', 'kreis', 'gleis', 'beweis', 'anteils']
	}
];

/**
 * Stufe 4: der Vergleich der Treffer. Bei zusammengesetzten Wörtern
 * bestimmt der hintere Teil, was es ist: "Orangensaft" ist ein Saft,
 * "Butterkekse" sind Kekse. Es gewinnt deshalb der Treffer, der am
 * weitesten hinten endet, und erst bei gleichem Ende der längere
 * (seit 2026-12-06, styr-intern #3; vorher nur der längere).
 */
const woerter: Record<string, string[]> = {
	'obst-gemuese': [
		'apfel', 'äpfel', 'banane', 'birne', 'orange', 'zitrone', 'limette',
		'traube', 'erdbeer', 'himbeer', 'blaubeer', 'heidelbeer', 'kirsche',
		'pfirsich', 'nektarine', 'pflaume', 'melone', 'ananas', 'mango', 'kiwi',
		'avocado', 'tomate', 'gurke', 'paprika', 'zwiebel', 'knoblauch',
		'kartoffel', 'möhre', 'moehre', 'karotte', 'salat', 'spinat', 'brokkoli',
		'blumenkohl', 'zucchini', 'aubergine', 'lauch', 'porree', 'sellerie',
		'kürbis', 'kuerbis', 'pilz', 'champignon', 'radieschen', 'rettich',
		'kohlrabi', 'kohl', 'bohne', 'erbse', 'mais', 'ingwer', 'petersilie',
		'schnittlauch', 'basilikum', 'kräuter', 'kraeuter', 'rote bete'
	],
	backwaren: [
		'brot', 'brötchen', 'broetchen', 'semmel', 'baguette', 'toast',
		'croissant', 'brezel', 'kuchen', 'knäckebrot', 'knaeckebrot', 'zwieback'
	],
	molkerei: [
		'milch', 'butter', 'käse', 'kaese', 'joghurt', 'jogurt', 'quark',
		'sahne', 'schmand', 'crème', 'creme fraiche', 'frischkäse',
		'frischkaese', 'mozzarella', 'feta', 'parmesan', 'gouda', 'eier',
		'margarine', 'buttermilch', 'kefir', 'pudding'
	],
	'fleisch-fisch': [
		'hähnchen', 'haehnchen', 'hühnchen', 'huhn', 'pute', 'rind', 'hack',
		'fleisch', 'schwein', 'kotelett', 'schnitzel', 'steak', 'wurst', 'salami',
		'schinken', 'speck', 'bacon', 'lachs', 'fisch', 'thunfisch', 'forelle',
		'garnele', 'frikadelle', 'gyros'
	],
	vorratsschrank: [
		'mehl', 'zucker', 'salz', 'pfeffer', 'öl', 'oel', 'olivenöl', 'essig',
		'reis', 'nudel', 'spaghetti', 'pasta', 'linse', 'haferflocken', 'müsli',
		'muesli', 'cornflakes', 'marmelade', 'honig', 'nutella', 'erdnussbutter',
		'ketchup', 'senf', 'mayo', 'mayonnaise', 'brühe', 'bruehe', 'gewürz',
		'gewuerz', 'backpulver', 'hefe', 'vanille', 'zimt',
		'trinkschokolade', 'chips', 'nuss', 'mandel', 'rosine', 'tomatenmark', 'passierte',
		'kokosmilch', 'couscous', 'bulgur', 'polenta', 'grieß', 'griess'
	],
	suessigkeiten: [
		'schoko', 'schokolade', 'keks', 'praline', 'bonbon', 'lakri', 'lolli',
		'gummibär', 'gummibaer', 'fruchtgummi', 'weingummi', 'kaugummi', 'haribo',
		'marshmallow', 'riegel', 'süßigkeit', 'suessigkeit'
	],
	getraenke: [
		'wasser', 'sprudel', 'saft', 'cola', 'limo', 'limonade', 'bier', 'wein',
		'sekt', 'kaffee', 'tee', 'kakao', 'smoothie', 'schorle', 'tonic'
	],
	haushalt: [
		'spülmittel', 'spuelmittel', 'spülmaschine', 'spuelmaschine', 'waschmittel',
		'weichspüler', 'weichspueler', 'putzmittel', 'reiniger', 'schwamm',
		'lappen', 'müllbeutel', 'muellbeutel', 'klopapier', 'toilettenpapier',
		'küchenrolle', 'kuechenrolle', 'taschentuch', 'alufolie', 'frischhalte',
		'backpapier', 'seife', 'shampoo', 'duschgel', 'zahnpasta', 'zahnbürste',
		'zahnbuerste', 'deo', 'windel', 'batterie', 'glühbirne', 'gluehbirne',
		'kohle', 'anzünder', 'anzuender', 'teelicht', 'kerze'
	]
};

/**
 * Stufe 5: die Rückfallebene für sehr kurze Wörter. "ei" als
 * Teilstring steckt in "Fleisch", "Reis" und "Teig" – als ganzes Wort
 * und erst nach dem Längenvergleich ist es gefahrlos.
 */
const kurze_woerter: Array<[string, string]> = [['ei', 'molkerei']];

/** Zerlegt in Wörter, damit ganze Wörter geprüft werden können. */
const zu_woertern = (n: string) => n.split(/[^a-zäöüß0-9]+/).filter(Boolean);

export function kategorie_raten(name: string): string {
	const n = name.toLowerCase().trim();
	if (!n) return 'sonstiges';
	const teile = zu_woertern(n);

	for (const begriff of tiefkuehl_begriffe) {
		if (n.includes(begriff)) return 'tiefkuehl';
	}

	for (const [wort, kategorie] of ganze_woerter) {
		if (teile.includes(wort)) return kategorie;
	}

	for (const { endung, kategorie, ausser } of endungen) {
		const passt = teile.some(
			(w) => w.endsWith(endung) && !ausser.some((a) => w.endsWith(a))
		);
		if (passt) return kategorie;
	}

	// Der hinterste Treffer zuerst ("Apfelsaft" ist ein Saft), bei
	// gleichem Ende der längere, damit "erdnussbutter" nicht als "butter"
	// im Kühlregal landet.
	let treffer: { kategorie: string; ende: number; laenge: number } | null = null;
	for (const [kategorie, liste] of Object.entries(woerter)) {
		for (const begriff of liste) {
			const stelle = n.lastIndexOf(begriff);
			if (stelle < 0) continue;
			const ende = stelle + begriff.length;
			if (
				!treffer ||
				ende > treffer.ende ||
				(ende === treffer.ende && begriff.length > treffer.laenge)
			) {
				treffer = { kategorie, ende, laenge: begriff.length };
			}
		}
	}
	if (treffer) return treffer.kategorie;

	for (const [wort, kategorie] of kurze_woerter) {
		if (teile.includes(wort)) return kategorie;
	}

	return 'sonstiges';
}
