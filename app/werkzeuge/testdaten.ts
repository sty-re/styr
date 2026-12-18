/**
 * Ausgedachte Testdaten für `npm run dev` (2026-12-04, nach dem
 * Muster der Torterei). Ein glaubwürdiger Haushalt: Liste, Vorrat,
 * Rezepte, Essensplan dieser Woche.
 *
 * Läuft nur gegen eine Datenbank auf 127.0.0.1/localhost und leert sie
 * vorher. Nie gegen eine Datenbank in Betrieb.
 */
import postgres from 'postgres';

const url = process.env.DATABASE_URL ?? '';
const host = (() => {
	try {
		return new URL(url).hostname;
	} catch {
		return '';
	}
})();
if (!['127.0.0.1', 'localhost'].includes(host)) {
	console.error(`Testdaten nur gegen localhost, nicht gegen "${host || url}".`);
	process.exit(1);
}

const sql = postgres(url, { max: 1 });

/** Tag als JJJJ-MM-TT in Berlin, `abstand` Tage ab heute. */
function tag(abstand: number) {
	const d = new Date();
	d.setDate(d.getDate() + abstand);
	return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);
}

/** Fälligkeit wie in Styr: Mitternacht UTC des Kalendertags. */
const faellig = (abstand: number) => new Date(`${tag(abstand)}T00:00:00Z`);

await sql`truncate table benutzer, lebensmittel, rezept, essensplan, push_anmeldung, produkt, vorrat_buchung, scan_eingang, station, produkt_bild restart identity cascade`;

const [ben] = await sql`insert into benutzer (oidc_sub, benutzername, anzeigename, farbe)
	values ('schein:ben', 'ben', 'Ben', '#d13438') returning id`;
const [anna] = await sql`insert into benutzer (oidc_sub, benutzername, anzeigename, farbe)
	values ('schein:anna', 'anna', 'Anna', '#2f9e44') returning id`;

// Name, Kategorie, Standardeinheit
const LEBENSMITTEL: [string, string, string][] = [
	['Äpfel', 'obst-gemuese', 'kg'],
	['Zwiebeln', 'obst-gemuese', 'Stück'],
	['Kartoffeln', 'obst-gemuese', 'kg'],
	['Brot', 'backwaren', 'Stück'],
	['Milch', 'molkerei', 'l'],
	['Butter', 'molkerei', 'g'],
	['Joghurt', 'molkerei', 'Stück'],
	['Schmand', 'molkerei', 'g'],
	['Eier', 'molkerei', 'Stück'],
	['Hackfleisch', 'fleisch-fisch', 'g'],
	['Mehl', 'vorratsschrank', 'g'],
	['Spaghetti', 'vorratsschrank', 'g'],
	['Rote Linsen', 'vorratsschrank', 'g'],
	['Kokosmilch', 'vorratsschrank', 'ml'],
	['Tomaten', 'vorratsschrank', 'Dose'],
	['Knoblauch', 'obst-gemuese', 'Zehe'],
	['Möhren', 'obst-gemuese', 'Stück'],
	['Käse', 'molkerei', 'g'],
	['Lasagneplatten', 'vorratsschrank', 'g'],
	['Olivenöl', 'vorratsschrank', 'EL'],
	['Mineralwasser', 'getraenke', 'Kiste'],
	['Spülmittel', 'haushalt', 'Stück'],
	['Erbsen', 'tiefkuehl', 'g'],
	['Batterien AA', 'sonstiges', 'Stück']
];
const lm: Record<string, string> = {};
for (const [name, kategorie, einheit] of LEBENSMITTEL) {
	const [z] = await sql`insert into lebensmittel (name, kategorie, standard_einheit)
		values (${name}, ${kategorie}, ${einheit}) returning id`;
	lm[name] = z.id;
}

// Einkaufsliste: Name, Menge, Einheit, von, erledigt
const LISTE: [string, number | null, string | null, string, boolean][] = [
	['Äpfel', 1, 'kg', anna.id, false],
	['Zwiebeln', 3, null, ben.id, false],
	['Brot', null, null, anna.id, false],
	['Butter', 250, 'g', ben.id, false],
	['Schmand', 200, 'g', anna.id, false],
	['Mineralwasser', 1, 'Kiste', ben.id, false],
	['Spülmittel', null, null, anna.id, false],
	['Batterien AA', 4, null, ben.id, false],
	['Joghurt', 4, null, anna.id, true]
];
for (const [name, menge, einheit, von, erledigt] of LISTE) {
	await sql`insert into einkaufsposten (lebensmittel_id, menge, einheit, hinzugefuegt_von, erledigt, erledigt_am)
		values (${lm[name]}, ${menge}, ${einheit}, ${von}, ${erledigt}, ${erledigt ? new Date() : null})`;
}
await sql`insert into einkaufsposten (freitext, hinzugefuegt_von) values ('Geschenkpapier', ${anna.id})`;

// Kaufgeschichte für „Bald wieder dran“ (2026-12-04): Milch alle 5 Tage,
// Eier alle 7, Kokosmilch alle 12 – alle drei sind dran. Butter steht
// offen auf der Liste und wird deshalb nicht vorgeschlagen, Mehl hat
// zu wenig Einkaufstage für einen Rhythmus.
const TAG = 86_400_000;
const KAEUFE: [string, number[], number, string][] = [
	['Milch', [20, 15, 10, 5], 2, 'l'],
	['Eier', [23, 16, 9], 10, 'Stück'],
	['Kokosmilch', [36, 24, 12], 400, 'ml'],
	['Butter', [21, 14, 7], 250, 'g'],
	['Mehl', [30, 10], 1000, 'g']
];
for (const [name, tage, menge, einheit] of KAEUFE) {
	for (const t of tage) {
		await sql`insert into kauf (lebensmittel_id, menge, einheit, gekauft_am, gekauft_von)
			values (${lm[name]}, ${menge}, ${einheit}, ${new Date(Date.now() - t * TAG)}, ${ben.id})`;
	}
}

// Vorrat: Name, Menge, Einheit, Mindestmenge, haltbar in Tagen, Ort
const VORRAT: [string, number, string, number | null, number | null, string][] = [
	['Milch', 1, 'l', 2, 6, 'kueche'],
	['Eier', 6, 'Stück', 4, 12, 'kueche'],
	['Mehl', 500, 'g', 500, null, 'hwr'],
	['Spaghetti', 250, 'g', 500, null, 'hwr'],
	['Rote Linsen', 500, 'g', null, null, 'hwr'],
	['Tomaten', 2, 'Dose', 2, null, 'hwr'],
	['Kartoffeln', 0, 'kg', 1, null, 'hwr'],
	['Hackfleisch', 500, 'g', null, 40, 'tiefkuehler'],
	['Erbsen', 300, 'g', null, 120, 'tiefkuehler'],
	['Knoblauch', 6, 'Zehe', null, null, 'kueche'],
	['Möhren', 3, 'Stück', null, 9, 'kueche']
];
for (const [name, menge, einheit, mindest, haltbar, ort] of VORRAT) {
	await sql`insert into vorrat (lebensmittel_id, menge, einheit, mindestmenge, haltbar_bis, ort, geaendert_von)
		values (${lm[name]}, ${menge}, ${einheit}, ${mindest}, ${haltbar === null ? null : faellig(haltbar)}, ${ort}, ${ben.id})`;
}

// Codes für die Scanstation (2026-12-06): GTINs aus dem Beispielbereich
// von GS1 (952), dieselben wie auf dem Prüfbogen (/vorrat/station/karte).
// 9520123459990 bleibt absichtlich unbekannt.
const PRODUKTE: [string, string, string, number, string][] = [
	['09520123456788', 'Tomaten', 'Tomaten gehackt', 1, 'Dose'],
	['09520123456801', 'Spaghetti', 'Spaghetti n.5', 500, 'g'],
	// Ware mit variablem Maß (styr-intern #83): Jeder Scan bucht das Gewicht aus dem Code.
	['99520123456781', 'Hackfleisch', 'Hackfleisch von der Theke', 500, 'g']
];
for (const [code, name, bezeichnung, menge, einheit] of PRODUKTE) {
	await sql`insert into produkt (code, lebensmittel_id, bezeichnung, menge, einheit, nachschlag)
		values (${code}, ${lm[name]}, ${bezeichnung}, ${menge}, ${einheit}, 'unbekannt')`;
}
// Hauscode für Ware ohne Strichcode: das Hack vom Metzger, eingefroren.
await sql`insert into produkt (code, lebensmittel_id, bezeichnung, menge, einheit, ort, nachschlag, bild_nachschlag)
	values ('STRH0001', ${lm['Hackfleisch']}, 'Hackfleisch', 500, 'g', 'tiefkuehler', 'unbekannt', 'keins')`;

// Rezepte mit Zutaten
const REZEPTE: [string, string, [string, number, string][]][] = [
	[
		'Linsen-Dal',
		'Zwiebeln anschwitzen, Linsen und Kokosmilch dazu, 20 Minuten köcheln.',
		[
			['Rote Linsen', 250, 'g'],
			['Kokosmilch', 400, 'ml'],
			['Zwiebeln', 2, 'Stück']
		]
	],
	[
		'Spaghetti Bolognese',
		'Zwiebeln und Hack anbraten, Tomaten dazu, 20 Minuten köcheln.',
		[
			['Spaghetti', 400, 'g'],
			['Hackfleisch', 500, 'g'],
			['Tomaten', 2, 'Dose'],
			['Zwiebeln', 2, 'Stück']
		]
	],
	[
		'Pfannkuchen',
		'Teig rühren, 15 Minuten ruhen lassen, portionsweise ausbacken.',
		[
			['Mehl', 250, 'g'],
			['Milch', 0.5, 'l'],
			['Eier', 3, 'Stück']
		]
	]
];
const rz: Record<string, string> = {};
for (const [titel, anleitung, zutaten] of REZEPTE) {
	const [r] = await sql`insert into rezept (titel, anleitung, angelegt_von) values (${titel}, ${anleitung}, ${anna.id}) returning id`;
	rz[titel] = r.id;
	let position = 0;
	for (const [name, menge, einheit] of zutaten) {
		await sql`insert into rezept_zutat (rezept_id, lebensmittel_id, menge, einheit, position)
			values (${r.id}, ${lm[name]}, ${menge}, ${einheit}, ${position++})`;
	}
}

// Lasagne (2026-12-07): ein Rezept, an dem man alles sieht, was Styr mit
// einem Rezept kann. Abschnitte („Soße:“), Zutaten im Schritt auch in
// anderer Form (Zwiebel, Knoblauchzehen), mehrere Sätze je Schritt
// (Kochmodus: eine Seite je Satz), Zeiten als Zahl, Wort, Spanne und zwei
// in einem Satz, „ca.“ ohne Trennung, Hitzestufe und Ofen, eine Zutat als
// Freitext, Titelbild und Fotos zu drei Schritten. Heute geplant, damit
// Heute und Essen sie zeigen; Lasagneplatten, Käse und Olivenöl fehlen im
// Vorrat, Zwiebeln und Butter stehen schon auf der Liste.
const LASAGNE = [
	'Soße:',
	'Zwiebel und Knoblauchzehen fein würfeln, Möhren grob raspeln.',
	'Alles in Olivenöl bei mittlerer Hitze 5 Minuten anschwitzen.',
	'Hackfleisch dazugeben und 8 Minuten krümelig anbraten. Tomaten dazu, salzen und zwanzig Minuten köcheln lassen.',
	'Béchamel:',
	'Butter schmelzen und das Mehl einrühren. Nach und nach die Milch dazugießen und ca. 3–4 Minuten rühren, bis die Soße dick wird. Mit Muskat abschmecken.',
	'Schichten und backen:',
	'Den Ofen auf 180 °C Umluft vorheizen.',
	'Den Boden der Form mit etwas Soße bedecken. Lasagneplatten, Soße und Béchamel abwechselnd schichten, mit Käse abschließen.',
	'45 Minuten backen, danach 10 Minuten ruhen lassen.'
];
const [lasagne] = await sql`insert into rezept (titel, beschreibung, portionen, dauer_minuten, anleitung, quelle, angelegt_von)
	values ('Lasagne', 'Mit Hackfleischsoße und Béchamel.', 4, 100,
		${LASAGNE.map((z) => (z.endsWith(':') ? z : z + '\n')).join('\n')}, 'Familienrezept', ${anna.id})
	returning id`;
rz['Lasagne'] = lasagne.id;
const LASAGNE_ZUTATEN: [string | null, number | null, string | null, string?][] = [
	['Lasagneplatten', 250, 'g'],
	['Hackfleisch', 500, 'g'],
	['Tomaten', 2, 'Dose'],
	['Zwiebeln', 1, 'Stück'],
	['Knoblauch', 2, 'Zehe'],
	['Möhren', 2, 'Stück'],
	['Olivenöl', 2, 'EL'],
	['Butter', 50, 'g'],
	['Mehl', 40, 'g'],
	['Milch', 0.75, 'l'],
	['Käse', 150, 'g'],
	[null, null, null, 'Salz, Pfeffer, Muskat']
];
for (const [i, [name, menge, einheit, freitext]] of LASAGNE_ZUTATEN.entries()) {
	await sql`insert into rezept_zutat (rezept_id, lebensmittel_id, freitext, menge, einheit, position)
		values (${lasagne.id}, ${name ? lm[name] : null}, ${freitext ?? null}, ${menge}, ${einheit}, ${i})`;
}

// Fotos aus Wikimedia Commons, Urheber und Lizenzen in docs/testdaten.md.
// Ohne Netz bleibt die Lasagne ohne Fotos, sonst ist alles gleich.
// TESTDATEN_FOTOS=aus (Oberflächentests, werkzeuge/e2e-server.sh) lädt
// gar keine, damit jeder Lauf gleich und ohne Netz ist.
const COMMONS = 'https://thumb.wikimedia.org/wikipedia/commons/thumb';
const LASAGNE_FOTOS: [number | null, string][] = process.env.TESTDATEN_FOTOS === 'aus' ? [] : [
	[null, `${COMMONS}/2/26/Lasagna_bolognese.jpg/1280px-Lasagna_bolognese.jpg`],
	[0, `${COMMONS}/1/16/Chopped_Onions.JPG/1280px-Chopped_Onions.JPG`],
	[2, `${COMMONS}/b/ba/Cooking_oturtma.jpg/1280px-Cooking_oturtma.jpg`],
	[5, `${COMMONS}/3/3b/Lasagne_in_roaster.jpg/1280px-Lasagne_in_roaster.jpg`]
];
const schritte = LASAGNE.filter((z) => !z.endsWith(':'));
let fotos = 0;
for (const [nr, adresse] of LASAGNE_FOTOS) {
	try {
		const a = await fetch(adresse, { headers: { 'user-agent': 'styr-testdaten/1.0 (Testdaten für die Entwicklung)' } });
		if (!a.ok || !(a.headers.get('content-type') ?? '').startsWith('image/jpeg')) throw new Error(String(a.status));
		const daten = new Uint8Array(await a.arrayBuffer());
		if (nr === null) {
			await sql`insert into rezept_bild (rezept_id, daten, typ, groesse) values (${lasagne.id}, ${daten}, 'image/jpeg', ${daten.byteLength})`;
		} else {
			await sql`insert into rezept_schritt_bild (rezept_id, nr, schritt_text, daten, typ, groesse)
				values (${lasagne.id}, ${nr}, ${schritte[nr]}, ${daten}, 'image/jpeg', ${daten.byteLength})`;
		}
		fotos++;
	} catch (e) {
		console.warn(`Foto ${adresse.split('/').pop()} nicht geladen: ${(e as Error).message}`);
	}
}

// Früher Geplantes – das Gedächtnis („Lange nicht gegessen“)
await sql`insert into essensplan (datum, rezept_id, angelegt_von) values (${tag(-35)}, ${rz['Lasagne']}, ${anna.id})`;
await sql`insert into essensplan (datum, rezept_id, angelegt_von) values (${tag(-48)}, ${rz['Pfannkuchen']}, ${anna.id})`;
await sql`insert into essensplan (datum, rezept_id, angelegt_von) values (${tag(-26)}, ${rz['Pfannkuchen']}, ${anna.id})`;
await sql`insert into essensplan (datum, rezept_id, angelegt_von) values (${tag(-30)}, ${rz['Spaghetti Bolognese']}, ${ben.id})`;

// Essensplan: heute die Lasagne, danach der Rest der Woche
await sql`insert into essensplan (datum, rezept_id, angelegt_von) values (${tag(0)}, ${rz['Lasagne']}, ${anna.id})`;
await sql`insert into essensplan (datum, rezept_id, angelegt_von) values (${tag(1)}, ${rz['Spaghetti Bolognese']}, ${ben.id})`;
await sql`insert into essensplan (datum, rezept_id, angelegt_von) values (${tag(3)}, ${rz['Linsen-Dal']}, ${anna.id})`;
await sql`insert into essensplan (datum, freitext, angelegt_von) values (${tag(5)}, 'Essen gehen', ${anna.id})`;

await sql.end();
console.log(`Testdaten eingespielt: Ben und Anna, Liste, Vorrat, vier Rezepte (Lasagne mit ${fotos} von 4 Fotos), Essensplan.`);
