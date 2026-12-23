/**
 * Die Eingabefelder rund um das Rezeptdokument (lib/rezept_dokument.ts).
 * Sie beschreiben es Assistenten vollständig; geprüft wird es danach von
 * `dokument_pruefen()`, dort stehen auch die Grenzen. Ein Test sichert,
 * dass beide dieselben Felder kennen und das Beispiel durchgeht.
 */
import { HOECHSTENS } from '#lib/rezept_dokument';
import { frei, ganzzahl, gruppe, id, ja_nein, leerbar, mehrere, text, zahl } from './felder';

export const PORTIONEN = ganzzahl('Portionen', { von: 1, bis: 99 });
export const MINUTEN = zahl('Dauer in Minuten', { von: 0.1, bis: 43_200 });
const EIGENE_ID = (was: string) => frei(id(`Bleibt gleich, solange es derselbe Eintrag ist. ${was} ohne ID bekommt von Styr eine.`));

const PLATZ = text('Wo es geschieht: haende, herd, ofen, kühlschrank oder ein eigener Name', { hoechstens: HOECHSTENS.kurz });
const HITZE = text('Hitze in Worten: „mittlere Hitze“, beim Ofen „Umluft“', { hoechstens: HOECHSTENS.kurz });
const GRAD = ganzzahl('Temperatur in °C', { von: -30, bis: 500 });
const ABSCHNITT = text('Überschrift, die mit diesem Schritt beginnt, etwa „Für die Soße“', { hoechstens: HOECHSTENS.titel });
const ALLEIN = ja_nein('Läuft ohne einen weiter (köcheln, backen, ruhen). Solange plant Styr anderes daneben');

/** Was man zu einem Schritt sagen kann, wenn der Satz es nicht schon sagt. */
export const SCHRITT = {
	abschnitt: leerbar(ABSCHNITT),
	dauer_minuten: leerbar(MINUTEN),
	laeuft_allein: frei(ALLEIN),
	platz: leerbar(PLATZ),
	grad: leerbar(GRAD),
	hitze: leerbar(HITZE)
};
export const SATZ = text('Was zu tun ist, in einem Satz: „800 g Tomaten dazugeben, 45 Minuten köcheln“', { hoechstens: HOECHSTENS.text });
export const ZUTATENZEILE = text('Menge, Einheit und Name: „500 g Mehl“, „2 Zwiebeln“ oder „Salz“', { hoechstens: HOECHSTENS.name });

const zutat = gruppe(
	{
		id: EIGENE_ID('Eine neue Zutat'),
		lebensmittelId: leerbar(id('Das Lebensmittel dahinter. Fehlt es, sucht oder legt Styr es nach dem Namen an')),
		name: text('Name', { hoechstens: HOECHSTENS.name, mindestens: 0 }),
		menge: leerbar(zahl('Menge', { von: 0, bis: 1_000_000 })),
		einheit: leerbar(text('Einheit in der Einzahl: g, ml, EL, Dose', { hoechstens: HOECHSTENS.kurz })),
		skaliert: frei(ja_nein('false: bleibt bei anderen Portionen gleich („1 Lorbeerblatt“). Standard true')),
		ersatz: leerbar(text('Was stattdessen geht', { hoechstens: HOECHSTENS.name })),
		gemessen: leerbar(zahl('Nur aus einer Aufnahme mit der Waage: gemessenes Gewicht', { von: 0, bis: 1_000_000 }))
	},
	{ description: 'Eine Zutat' }
);

const schritt = gruppe(
	{
		id: EIGENE_ID('Ein neuer Schritt'),
		abschnitt: leerbar(ABSCHNITT),
		text: text('Eine Handlung als Satz, ohne Mengen: Die stehen an den Zutaten und rechnen dort mit den Portionen mit', {
			hoechstens: HOECHSTENS.text,
			mindestens: 0
		}),
		dauer_s: leerbar(ganzzahl('Dauer in Sekunden', { von: 1, bis: 2_592_000 })),
		laeuft_allein: frei(ALLEIN),
		platz: leerbar(PLATZ),
		grad: leerbar(GRAD),
		hitze: leerbar(HITZE),
		nach: leerbar(
			mehrere(
				'Worauf der Schritt wartet: IDs von Schritten oder ihre Nummern in diesem Dokument ab 1. null oder weggelassen: auf den vorigen. Leer: auf nichts, er kann gleich beginnen',
				text('ID oder Nummer', { hoechstens: 36 }),
				HOECHSTENS.schritte,
				0
			)
		),
		bildId: leerbar(id('Foto, von rezepte.schrittbild_setzen')),
		unterrezept: leerbar(
			gruppe(
				{ id: id('Das andere Rezept'), faktor: frei(zahl('So oft genommen, Standard 1', { von: 0.01, bis: 100 })) },
				{ description: 'Der Schritt steht für ein ganzes anderes Rezept; der eigene Text darf dann leer sein' }
			)
		),
		dauer_gemessen_s: leerbar(ganzzahl('Nur aus einer Aufnahme: gemessene Dauer', { von: 0, bis: 2_592_000 })),
		zutaten: frei(mehrere('Was in diesem Schritt dazukommt', zutat, HOECHSTENS.zutaten, 0))
	},
	{ description: 'Ein Schritt ist eine Seite im Kochmodus' }
);

export const DOKUMENT_BEISPIEL = {
	titel: 'Nudeln mit Tomatensoße',
	portionen: 4,
	beschreibung: null,
	dauer_minuten: null,
	quelle: null,
	schritte: [
		{
			abschnitt: 'Soße',
			text: 'Zwiebeln würfeln und in Olivenöl glasig dünsten.',
			dauer_s: 300,
			platz: 'herd',
			hitze: 'mittlere Hitze',
			zutaten: [
				{ name: 'Zwiebeln', menge: 2, einheit: null },
				{ name: 'Olivenöl', menge: 2, einheit: 'EL' }
			]
		},
		{
			text: 'Tomaten dazugeben und köcheln lassen.',
			dauer_s: 1200,
			laeuft_allein: true,
			platz: 'herd',
			zutaten: [
				{ name: 'Gehackte Tomaten', menge: 800, einheit: 'g' },
				{ name: 'Lorbeerblatt', menge: 1, einheit: null, skaliert: false }
			]
		},
		{
			abschnitt: 'Nudeln',
			text: 'Nudeln in Salzwasser bissfest kochen.',
			dauer_s: 600,
			laeuft_allein: true,
			platz: 'herd',
			nach: ['1'],
			zutaten: [{ name: 'Spaghetti', menge: 500, einheit: 'g', ersatz: 'Penne' }]
		},
		{ text: 'Abschmecken und mit den Nudeln anrichten.', nach: ['2', '3'], zutaten: [{ name: 'Salz' }] }
	],
	zutaten: [{ name: 'Parmesan', menge: 50, einheit: 'g' }]
};

export const DOKUMENT = gruppe(
	{
		titel: text('Name des Rezepts', { hoechstens: HOECHSTENS.titel, mindestens: 0 }),
		beschreibung: leerbar(text('Ein paar Worte dazu', { hoechstens: HOECHSTENS.text })),
		portionen: frei(PORTIONEN),
		dauer_minuten: leerbar(ganzzahl('Gesamtdauer, nur wenn die Schritte keine Zeiten haben', { von: 1, bis: 43_200 })),
		quelle: leerbar(text('Adresse oder Buch', { hoechstens: HOECHSTENS.text })),
		bildId: leerbar(id('Titelbild, eins der Fotos dieses Rezepts. Weggelassen: bleibt, wie es ist. null: keins')),
		schritte: mehrere('Die Schritte in ihrer Reihenfolge', schritt, HOECHSTENS.schritte, 0),
		zutaten: frei(mehrere('Zutaten, die zu keinem Schritt gehören', zutat, HOECHSTENS.zutaten, 0)),
		fraglich: frei(
			mehrere(
				'Was beim Lesen eines Fotos oder Textes unsicher war und noch jemand nachsehen soll: IDs von Schritten und Zutaten, dazu titel und portionen. Weggelassen: bleibt, wie es ist. Nachgesehenes herausnehmen',
				text('ID, titel oder portionen', { hoechstens: 36 }),
				2 + HOECHSTENS.schritte + HOECHSTENS.zutaten,
				0
			)
		)
	},
	{
		description: 'Das ganze Rezept. Was hier fehlt, ist danach weg; also das gelesene Dokument ändern und ganz zurückgeben.',
		examples: [DOKUMENT_BEISPIEL]
	}
);
