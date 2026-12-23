/**
 * Befehle für Rezepte. Geändert wird nur über das Rezeptdokument: im
 * Ganzen (`dokument_sichern`) oder mit einem Handgriff
 * (../rezept_handgriffe.ts).
 */
import { bloecke, dauer, minuten, portionen, sache, tabelle, tag_text, zeitpunkt, zutatmenge, type Anzeige } from './anzeige';
import { Bild, befehl, person } from './befehl';
import { bild, bild_auspacken, frei, ganzzahl, gruppe, ja_nein, leerbar, mehrere, text, zahl } from './felder';
import { kennung, rezept_id } from './kennung';
import { DOKUMENT, MINUTEN, PORTIONEN, SATZ, SCHRITT, ZUTATENZEILE } from './rezept_felder';
import { Fachfehler } from '../fehler';
import {
	dokument_lesen,
	fassung_benennen,
	fassung_lesen,
	fassungen_lesen,
	rezept_loeschen,
	variante_anlegen
} from '../rezept_dokument';
import {
	dokument_uebernehmen,
	fassung_finden,
	fassung_wieder_nehmen,
	rezept_aendern,
	rezept_einsetzen,
	rezept_erzaehlen,
	schritt_aendern,
	schritt_entfernen,
	schritt_finden,
	schritt_hinzufuegen,
	schrittbild_abnehmen,
	schrittbild_setzen,
	schritte_ordnen,
	zutat_aendern,
	zutat_entfernen,
	zutat_hinzufuegen
} from '../rezept_handgriffe';
import { ist_adresse, rezept_uebernehmen } from '../rezept_import';
import { rezept_entfalten } from '../rezept_entfalten';
import {
	fassung_zeigen,
	REZEPTBILD_HOECHSTENS,
	rezept_lesen,
	rezeptbild_entfernen,
	rezeptbild_lesen,
	rezeptbild_setzen,
	rezepte_lesen,
	zeitplan_lesen
} from '../rezepte';
import { SCHRITTBILD_HOECHSTGROESSE, schrittbild_lesen } from '../schrittbilder';
import { HOECHSTENS } from '#lib/rezept_dokument';
import { eingabe_zerlegen, falten, name_aufraeumen } from '#lib/eingabe';
import { gleiche_einheit } from '#lib/menge';
import { faktor_nach_zutat } from '#lib/portionen';

const REZEPT = kennung('Rezept');
const NUMMER = text('Nummer des Schritts wie in rezepte.zeigen, oder seine ID', { hoechstens: 36 });
const VOR = frei(text('Vor diesem Schritt (Nummer oder ID); ohne Angabe ans Ende', { hoechstens: 36 }));
const ZUTAT = text('Name der Zutat im Rezept, oder ihre ID', { hoechstens: HOECHSTENS.name });
const FASSUNG = text('Nummer der Fassung aus rezepte.fassungen, oder ihre ID', { hoechstens: 36 });

/** Das Rezept, wie es ein Assistent braucht: Schritte mit Nummer, ohne den Text doppelt. */
async function zeigen(id: string, fuer?: number) {
	const { anleitung: _, bild_url: __, schritte, ...r } = await rezept_lesen(id, { portionen: fuer, entwuerfe: true });
	return { rezept: { ...r, schritte: schritte.map((s, i) => ({ nr: i + 1, ...s })) } };
}
type Gezeigt = Awaited<ReturnType<typeof zeigen>>['rezept'];

/** „Ich habe 730 g Mehl“: für wie viele Portionen das reicht. */
async function portionen_nach(id: string, vorhanden: string): Promise<number> {
	const da = eingabe_zerlegen(vorhanden);
	const r = await rezept_entfalten(id);
	const gleiche = r?.liste.filter((z) => falten(z.bezeichnung) === falten(da.name)) ?? [];
	if (!r || gleiche.length === 0) throw new Fachfehler(`„${da.name}“ steht nicht in diesem Rezept.`);
	const z = gleiche.find((x) => gleiche_einheit(x.einheit, da.einheit));
	const faktor = z && faktor_nach_zutat(da.menge ?? 0, z.menge);
	if (!faktor) throw new Fachfehler(`Danach lässt sich nicht umrechnen. Im Rezept steht: ${gleiche.map((x) => sache({ ...x, name: x.bezeichnung })).join(', ')}.`);
	return r.portionen * faktor;
}

/* --- Für Menschen ------------------------------------------------------- */

const STATUS: Record<string, string> = { knapp: 'reicht nicht', fehlt: 'fehlt', liste: 'steht auf der Liste', unklar: 'andere Einheit im Vorrat' };
const KOCHBAR: Record<string, string> = { alles_da: 'alles da', fast: 'fast alles da', fehlt: 'es fehlt einiges' };

type Zeigbarer = {
	nr: number;
	id?: string;
	abschnitt: string | null;
	text: string;
	dauer_sekunden: number | null;
	laeuft_allein: boolean;
	grad: number | null;
	hitze: string | null;
	zutaten: { name: string; menge: number | null; einheit: string | null }[];
};
/** Ein Schritt wie in einem Kochbuch: der Satz, darunter was hineinkommt und wie lange. */
function schritt_text(s: Zeigbarer): Anzeige {
	const vor = `${s.nr}.`.padEnd(4);
	const angaben = [
		s.zutaten.map((z) => sache(z)).join(', '),
		[
			s.dauer_sekunden && `${dauer(s.dauer_sekunden)}${s.laeuft_allein ? ', läuft allein' : ''}`,
			[s.grad !== null && `${s.grad} °C`, s.hitze].filter(Boolean).join(' ')
		]
			.filter(Boolean)
			.join(', ')
	].filter(Boolean);
	return [s.abschnitt, { text: [`${vor}${s.text || 'Foto'}`, ...angaben.map((a) => `    ${a}`)].join('\n'), id: s.id }];
}
const schritte_text = (schritte: Zeigbarer[]) => schritte.flatMap((s) => bloecke(schritt_text(s)));

function rezept_text(r: Gezeigt): Anzeige {
	const zeiten = r.schritte.reduce((summe, s) => summe + (s.dauer_sekunden ?? 0), 0);
	const kopf = [portionen(r.portionen), r.dauer_minuten ? minuten(r.dauer_minuten) : zeiten ? `etwa ${dauer(zeiten)}` : ''].filter(Boolean).join(', ');
	return [
		{ text: `${r.name}${r.entwurf ? ' (Entwurf)' : ''}\n${kopf}`, id: r.id },
		r.beschreibung,
		tabelle(r.zutaten, { Menge: zutatmenge, Zutat: (z) => z.name, Vorrat: (z) => STATUS[z.status ?? ''] }, null),
		...schritte_text(r.schritte),
		r.zutaten.length + r.schritte.length === 0 && 'Noch ohne Zutaten und Schritte.',
		r.quelle && `Quelle: ${r.quelle}`
	];
}
const nach_aenderung = (satz: string, r: Gezeigt): Anzeige => [satz, ...schritte_text(r.schritte)];
const ENTWURF_HINWEIS = 'Es ist noch ein Entwurf und lässt sich erst planen und kochen, wenn es fertig ist: styr rezepte fertig';

/* --- Befehle ------------------------------------------------------------- */

const lesen = [
	befehl({
		name: 'rezepte.liste',
		beschreibung: 'Alle Rezepte, mit Kochbarkeit aus dem Vorrat und wann sie zuletzt geplant waren. Entwürfe (entwurf=true) sind dabei, planen und kochen lassen sie sich noch nicht.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: { suche: frei(text('Nur Namen, die das enthalten')) },
		tun: async (e) => {
			const s = e.suche?.trim().toLowerCase();
			const alle = await rezepte_lesen({ entwuerfe: true });
			return { rezepte: s ? alle.filter((r) => r.name.toLowerCase().includes(s)) : alle };
		},
		anzeige: (r, e) =>
			tabelle(
				r.rezepte,
				{
					Rezept: (z) => z.name,
					Vorrat: (z) => (z.entwurf ? 'Entwurf' : KOCHBAR[z.kochbar]),
					'Zuletzt geplant': (z) => tag_text(z.zuletzt_geplant),
					'Wieder geplant': (z) => tag_text(z.demnaechst_geplant)
				},
				e.suche ? `Kein Rezept mit „${e.suche}“.` : 'Noch keine Rezepte.'
			)
	}),
	befehl({
		name: 'rezepte.zeigen',
		beschreibung:
			'Ein Rezept zum Lesen und Kochen: Zutaten mit ihrem Stand im Vorrat und die Schritte mit Nummer, eingesetzte Rezepte an ihrer Stelle. Mit „portionen“ oder „nach_zutat“ umgerechnet; gespeichert wird dabei nichts.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: {
			rezept: REZEPT,
			portionen: frei(PORTIONEN),
			nach_zutat: frei(text('So viel ist von einer Zutat da, danach richtet sich alles: „730 g Mehl“', { hoechstens: 200 }))
		},
		tun: async (e) => {
			if (e.portionen !== undefined && e.nach_zutat !== undefined) throw new Fachfehler('Bitte „portionen“ oder „nach_zutat“ angeben, nicht beides.');
			const id = await rezept_id(e.rezept);
			return zeigen(id, e.nach_zutat === undefined ? e.portionen : await portionen_nach(id, e.nach_zutat));
		},
		anzeige: (r) => rezept_text(r.rezept)
	}),
	befehl({
		name: 'rezepte.zeitplan',
		beschreibung:
			'Wann welcher Schritt beginnen muss, damit das Essen zu einer Uhrzeit fertig ist. Was allein läuft, überschneidet sich; Schritte ohne Zeit zählen fünf Minuten (geschaetzt=true).',
		art: 'lesend',
		felder: { rezept: REZEPT, essen_um: text('Uhrzeit, etwa 18:30', { hoechstens: 5 }) },
		tun: async (e) => zeitplan_lesen(await rezept_id(e.rezept), e.essen_um),
		anzeige: (r) => [
			`${r.rezept} um ${r.essen_um}: um ${r.beginn.um}${r.beginn.tage_vorher ? ` ${tage_vorher(r.beginn.tage_vorher)}` : ''} anfangen. Es dauert ${minuten(r.gesamt_minuten)}, davon ${minuten(r.selbst_minuten)} mit eigenen Händen.`,
			tabelle(
				r.schritte,
				{
					Um: (s) => s.um,
					Tag: (s) => (s.tage_vorher ? tage_vorher(s.tage_vorher) : ''),
					Schritt: (s) => `${s.nr}. ${s.text}`,
					Dauer: (s) => `${s.geschaetzt ? 'etwa ' : ''}${minuten(s.dauer_minuten)}`,
					Nebenbei: (s) => (s.laeuft_allein ? 'läuft allein' : '')
				},
				null
			)
		]
	})
];
const tage_vorher = (n: number) => (n === 1 ? 'am Tag vorher' : `${n} Tage vorher`);

const ganzes = [
	befehl({
		name: 'rezepte.anlegen',
		beschreibung:
			'Legt ein ganzes Rezept in einem Aufruf an, auch frei erzählt. Am besten „schritte“ mit je einer Handlung, so wie man sie sagt: „800 g Tomaten dazugeben, 45 Minuten köcheln“. Zutat, Menge, Zeit, Hitze und Platz liest Styr aus dem Satz und hängt sie an den Schritt. Stehen die Mengen in einer Liste, kommen sie in „zutaten“ und die Sätze nennen nur die Namen; Styr ordnet zu, nichts zählt doppelt. „wartet_auf“ nur, wenn etwas nebenher geht. Nur mit Titel entsteht ein leerer Entwurf. Die Antwort zeigt, was Styr verstanden hat: bitte prüfen und Einzelnes mit rezepte.schritt_aendern oder rezepte.zutat_aendern richten.',
		art: 'schreibend',
		felder: {
			titel: text('Name des Rezepts', { hoechstens: HOECHSTENS.titel }),
			portionen: frei(ganzzahl('Für so viele gelten die Mengen, Standard 4', { von: 1, bis: 99 })),
			schritte: frei(
				mehrere(
					'Die Schritte in ihrer Reihenfolge. Außer „text“ ist alles nur nötig, wenn es nicht im Satz steht',
					gruppe({
						text: SATZ,
						zutaten: frei(mehrere('Was hineinkommt, wenn der Satz keine Menge nennt', ZUTATENZEILE, 50)),
						...SCHRITT,
						wartet_auf: leerbar(
							mehrere(
								'Nummern der Schritte ab 1, die vorher fertig sein müssen. Ohne Angabe der vorige, leer: keiner',
								ganzzahl('Nummer', { von: 1, bis: HOECHSTENS.schritte }),
								50,
								0
							)
						)
					}),
					HOECHSTENS.schritte
				)
			),
			zutaten: frei(mehrere('Zutaten für das ganze Rezept, je eine Zeile', ZUTATENZEILE, HOECHSTENS.zutaten)),
			anleitung: frei(text('Statt „schritte“: die Zubereitung als Text, je Satz wird ein Schritt. Mengen dann in „zutaten“', { hoechstens: 50_000 })),
			beschreibung: frei(text('Ein paar Worte dazu', { hoechstens: HOECHSTENS.text })),
			quelle: frei(text('Woher es stammt: Adresse, Buch oder Person', { hoechstens: HOECHSTENS.text })),
			dauer_minuten: frei(ganzzahl('Gesamtdauer, nur wenn die Schritte keine Zeiten haben', { von: 1, bis: 43_200 })),
			entwurf: frei(ja_nein('Noch nicht fertig: lässt sich nicht planen und kochen, bis rezepte.fertig kommt. Standard nur ohne Zutaten und Schritte'))
		},
		deckt: ['/rezepte?/anlegen', 'POST /rezepte/neu'],
		tun: async ({ entwurf, ...e }, z) => {
			const leer = !e.schritte && !e.zutaten && !e.anleitung;
			return zeigen(await rezept_erzaehlen({ ...e, titel: name_aufraeumen(e.titel) }, person(z).id, entwurf ?? leer));
		},
		anzeige: (r) => [`Angelegt.${r.rezept.entwurf ? ` ${ENTWURF_HINWEIS} "${r.rezept.name}"` : ''}`, ...bloecke(rezept_text(r.rezept))]
	}),
	befehl({
		name: 'rezepte.uebernehmen',
		beschreibung: 'Übernimmt ein Rezept samt Fotos von einer Webseite. Gibt es dieselbe Adresse schon, kommt das vorhandene zurück (neu=false).',
		art: 'schreibend',
		idempotent: true,
		aussenwelt: true,
		felder: { adresse: text('Adresse der Seite mit dem Rezept', { hoechstens: 2000 }) },
		deckt: ['/rezepte?/anlegen'],
		tun: async (e, z) => {
			const url = ist_adresse(e.adresse.trim());
			if (!url) throw new Fachfehler('Das ist keine Adresse einer Webseite.');
			const r = await rezept_uebernehmen(url, person(z).id);
			return { neu: r.neu, ...(await zeigen(r.id)) };
		},
		anzeige: (r) => [r.neu ? 'Übernommen.' : 'Das Rezept war schon da.', ...bloecke(rezept_text(r.rezept))]
	}),
	befehl({
		name: 'rezepte.dokument_lesen',
		beschreibung:
			'Das Rezept zum Bearbeiten, mit Version und allen IDs. Eingesetzte Rezepte stehen als Verweis darin, nichts ist umgerechnet. Für einzelne Änderungen reichen die kleinen Befehle.',
		art: 'lesend',
		felder: { rezept: REZEPT },
		tun: async (e) => stand_zeigen(await dokument_lesen(await rezept_id(e.rezept))),
		anzeige: (r) => [`${r.dokument.titel || 'Ohne Titel'}, Version ${r.version}`, 'Das Dokument selbst gibt es mit --json.']
	}),
	befehl({
		name: 'rezepte.dokument_sichern',
		beschreibung:
			'Ersetzt das ganze Rezept durch ein geändertes Dokument aus rezepte.dokument_lesen, mit der dort gelesenen „version“. Hat inzwischen jemand anderes gesichert, ändert sich nichts und der Fehler nennt die neue Version. Den Stand davor hält Styr als Fassung fest. Gut für große Umbauten; ein neues Rezept geht einfacher mit rezepte.anlegen.',
		art: 'zerstoerend',
		felder: {
			rezept: REZEPT,
			version: ganzzahl('Aus rezepte.dokument_lesen', { von: 1 }),
			dokument: DOKUMENT,
			fertig: frei(ja_nein('Macht aus einem Entwurf ein fertiges Rezept'))
		},
		deckt: ['PUT /rezepte/[id]/dokument'],
		tun: async (e, z) => stand_zeigen(await dokument_uebernehmen(await rezept_id(e.rezept), e.dokument, e.version, person(z).id, e.fertig === true)),
		anzeige: (r) => `„${r.dokument.titel}“ ist gesichert, jetzt Version ${r.version}.`
	}),
	befehl({
		name: 'rezepte.bearbeiten',
		beschreibung: 'Ändert Name, Portionen, Beschreibung, Quelle oder Gesamtdauer. Was fehlt, bleibt. „portionen“ sagt nur, für wie viele die Mengen gelten; sie selbst bleiben.',
		art: 'schreibend',
		idempotent: true,
		felder: {
			rezept: REZEPT,
			titel: frei(text('Neuer Name', { hoechstens: HOECHSTENS.titel })),
			portionen: frei(PORTIONEN),
			beschreibung: leerbar(text('Ein paar Worte dazu', { hoechstens: HOECHSTENS.text })),
			quelle: leerbar(text('Adresse, Buch oder Person', { hoechstens: HOECHSTENS.text })),
			dauer_minuten: leerbar(ganzzahl('Gesamtdauer, nur wenn die Schritte keine Zeiten haben', { von: 1, bis: 43_200 }))
		},
		tun: async ({ rezept, ...a }, z) => {
			const neu = Object.fromEntries(Object.entries(a).filter(([, x]) => x !== undefined));
			if (Object.keys(neu).length === 0) throw new Fachfehler('Bitte angeben, was sich ändern soll.');
			const id = await rezept_id(rezept);
			await rezept_aendern(id, person(z).id, (d) => void Object.assign(d, neu));
			return zeigen(id);
		},
		anzeige: (r) => `Geändert: ${r.rezept.name}, ${portionen(r.rezept.portionen)}.`
	}),
	befehl({
		name: 'rezepte.fertig',
		beschreibung: 'Macht aus einem Entwurf ein fertiges Rezept, das sich planen und kochen lässt.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT },
		deckt: ['PUT /rezepte/[id]/dokument'],
		tun: async (e, z) => {
			const id = await rezept_id(e.rezept);
			await rezept_aendern(id, person(z).id, () => {}, { fertig: true });
			return zeigen(id);
		},
		anzeige: (r) => `„${r.rezept.name}“ ist fertig.`
	}),
	befehl({
		name: 'rezepte.loeschen',
		beschreibung: 'Löscht ein Rezept samt Fotos, Fassungen und Einträgen im Essensplan. Wo es in einem anderen steckt, bleibt sein Name stehen. Lässt sich nicht rückgängig machen.',
		art: 'zerstoerend',
		felder: { rezept: REZEPT },
		deckt: ['DELETE /rezepte/[id]/dokument'],
		tun: async (e) => {
			const stand = await dokument_lesen(await rezept_id(e.rezept));
			if (!stand) throw new Fachfehler('Dieses Rezept gibt es nicht mehr.', 404);
			await rezept_loeschen(stand.id);
			return { geloescht: true, id: stand.id, name: stand.dokument.titel || 'Ohne Titel' };
		},
		anzeige: (r) => `„${r.name}“ ist gelöscht.`
	})
];
function stand_zeigen(stand: Awaited<ReturnType<typeof dokument_lesen>>) {
	if (!stand) throw new Fachfehler('Dieses Rezept gibt es nicht mehr.', 404);
	return { id: stand.id, version: stand.version, entwurf: stand.entwurf, dokument: stand.dokument };
}

const schritte = [
	befehl({
		name: 'rezepte.schritt_hinzufuegen',
		beschreibung: 'Fügt einen Schritt aus einem Satz ein: „800 g Tomaten dazugeben, 45 Minuten köcheln“. Zutat, Menge, Zeit und Hitze liest Styr daraus. Nennt der Satz eine Zutat, die noch zu keinem Schritt gehört, kommt sie an diesen.',
		art: 'schreibend',
		felder: {
			rezept: REZEPT,
			satz: SATZ,
			vor: VOR,
			zutaten: frei(mehrere('Was hineinkommt, wenn der Satz keine Menge nennt', ZUTATENZEILE, 50)),
			...SCHRITT
		},
		tun: async ({ rezept, satz, vor, ...a }, z) => {
			const id = await rezept_id(rezept);
			const schritt_id = await schritt_hinzufuegen(id, { text: satz, ...a }, vor, person(z).id);
			return { schritt_id, ...(await zeigen(id)) };
		},
		anzeige: (r) => {
			const s = r.rezept.schritte.find((x) => x.id === r.schritt_id);
			return s && [`Dazugekommen in „${r.rezept.name}“:`, ...bloecke(schritt_text({ ...s, abschnitt: null }))];
		}
	}),
	befehl({
		name: 'rezepte.schritt_aendern',
		beschreibung: 'Ändert Text, Zeit, Hitze, Platz, Überschrift oder Abhängigkeit eines Schritts. Was fehlt, bleibt; null leert. Seine Zutaten ändert rezepte.zutat_aendern.',
		art: 'schreibend',
		idempotent: true,
		felder: {
			rezept: REZEPT,
			schritt: NUMMER,
			text: frei(text('Neuer Text, ohne Mengen', { hoechstens: HOECHSTENS.text })),
			...SCHRITT,
			wartet_auf: leerbar(mehrere('Nummern oder IDs der Schritte, die vorher fertig sein müssen. Leer: keiner, null: der vorige', NUMMER, 50, 0))
		},
		tun: async ({ rezept, schritt, ...a }, z) => {
			const id = await rezept_id(rezept);
			const nr = schritt_finden((await rezept_entfalten(id))!, schritt).id;
			await schritt_aendern(id, nr, a, person(z).id);
			return { schritt_id: nr, ...(await zeigen(id)) };
		},
		anzeige: (r) => {
			const s = r.rezept.schritte.find((x) => x.id === r.schritt_id);
			return s && ['Geändert:', ...bloecke(schritt_text(s))];
		}
	}),
	befehl({
		name: 'rezepte.schritt_entfernen',
		beschreibung: 'Entfernt einen Schritt mit seinen Zutaten. Für ein eingesetztes Rezept die ID des Schritts angeben, der es einsetzt. Der Stand davor bleibt unter rezepte.fassungen.',
		art: 'zerstoerend',
		felder: { rezept: REZEPT, schritt: NUMMER, zutaten_behalten: frei(ja_nein('Seine Zutaten bleiben im Rezept, ohne Schritt')) },
		tun: async (e, z) => {
			const id = await rezept_id(e.rezept);
			await schritt_entfernen(id, e.schritt, e.zutaten_behalten === true, person(z).id);
			return zeigen(id);
		},
		anzeige: (r) => nach_aenderung('Der Schritt ist weg. So geht es jetzt:', r.rezept)
	}),
	befehl({
		name: 'rezepte.schritte_ordnen',
		beschreibung: 'Bringt die Schritte in eine neue Reihenfolge. Alle nennen, mit Nummer oder ID; ein eingesetztes Rezept bleibt zusammen.',
		art: 'schreibend',
		felder: { rezept: REZEPT, reihe: mehrere('Die Schritte in neuer Reihenfolge', NUMMER, HOECHSTENS.schritte) },
		tun: async (e, z) => {
			const id = await rezept_id(e.rezept);
			await schritte_ordnen(id, e.reihe, person(z).id);
			return zeigen(id);
		},
		anzeige: (r) => nach_aenderung('Neue Reihenfolge:', r.rezept)
	}),
	befehl({
		name: 'rezepte.rezept_einfuegen',
		beschreibung: 'Setzt ein ganzes anderes Rezept als Schritt ein, etwa die Béchamel in die Lasagne. Ändert sich das andere, ändert es sich hier mit.',
		art: 'schreibend',
		felder: {
			rezept: REZEPT,
			anderes: kennung('Das Rezept, das hineinkommt'),
			portionen: frei(zahl('So viele Portionen davon', { von: 0.1, bis: 999 })),
			faktor: frei(zahl('Statt „portionen“: so oft das ganze Rezept, Standard 1', { von: 0.01, bis: 100 })),
			vor: VOR,
			abschnitt: frei(text('Überschrift davor, ohne Angabe der Name des Rezepts', { hoechstens: HOECHSTENS.titel }))
		},
		tun: async ({ rezept, anderes, ...o }, z) => {
			const id = await rezept_id(rezept);
			const schritt_id = await rezept_einsetzen(id, await rezept_id(anderes), o, person(z).id);
			return { schritt_id, ...(await zeigen(id)) };
		},
		anzeige: (r) => nach_aenderung('Eingesetzt. So geht es jetzt:', r.rezept)
	})
];

const zutaten = [
	befehl({
		name: 'rezepte.zutat_hinzufuegen',
		beschreibung: 'Fügt eine Zutat hinzu: „500 g Mehl“, an einen Schritt oder nur ans Rezept.',
		art: 'schreibend',
		felder: {
			rezept: REZEPT,
			eingabe: ZUTATENZEILE,
			schritt: frei(NUMMER),
			skaliert: frei(ja_nein('false: bleibt bei anderen Portionen gleich („1 Lorbeerblatt“)')),
			ersatz: frei(text('Was stattdessen geht', { hoechstens: HOECHSTENS.name }))
		},
		tun: async ({ rezept, eingabe, ...o }, z) => {
			const id = await rezept_id(rezept);
			return { zutat_id: await zutat_hinzufuegen(id, eingabe, o, person(z).id), ...(await zeigen(id)) };
		},
		anzeige: (r, e) => `${e.eingabe} ${e.schritt ? `gehört jetzt zu Schritt ${e.schritt}` : 'steht jetzt'} in „${r.rezept.name}“.`
	}),
	befehl({
		name: 'rezepte.zutat_aendern',
		beschreibung: 'Ändert Menge, Einheit, Name, Ersatz oder Schritt einer Zutat. Was fehlt, bleibt; null leert.',
		art: 'schreibend',
		idempotent: true,
		felder: {
			rezept: REZEPT,
			zutat: ZUTAT,
			menge: leerbar(zahl('Neue Menge', { von: 0, bis: 1_000_000 })),
			einheit: leerbar(text('Neue Einheit', { hoechstens: HOECHSTENS.kurz })),
			name: frei(text('Anderes Lebensmittel', { hoechstens: HOECHSTENS.name })),
			schritt: leerbar(text('Gehört zu diesem Schritt (Nummer oder ID); null: zu keinem', { hoechstens: 36 })),
			skaliert: frei(ja_nein('false: bleibt bei anderen Portionen gleich')),
			ersatz: leerbar(text('Was stattdessen geht', { hoechstens: HOECHSTENS.name }))
		},
		tun: async ({ rezept, zutat, ...a }, z) => {
			const id = await rezept_id(rezept);
			await zutat_aendern(id, zutat, a, person(z).id);
			return zeigen(id);
		},
		anzeige: (r) => [`Geändert. In „${r.rezept.name}“ kommt jetzt:`, tabelle(r.rezept.zutaten, { Menge: zutatmenge, Zutat: (z) => z.name }, null)]
	}),
	befehl({
		name: 'rezepte.zutat_entfernen',
		beschreibung: 'Entfernt eine Zutat. Der Text der Schritte bleibt, wie er ist.',
		art: 'zerstoerend',
		felder: { rezept: REZEPT, zutat: ZUTAT },
		tun: async (e, z) => {
			const id = await rezept_id(e.rezept);
			await zutat_entfernen(id, e.zutat, person(z).id);
			return zeigen(id);
		},
		anzeige: (r) => [`Die Zutat ist weg. In „${r.rezept.name}“ kommt jetzt:`, tabelle(r.rezept.zutaten, { Menge: zutatmenge, Zutat: (z) => z.name }, 'Nichts mehr.')]
	})
];

const FOTO = 'Mit --ausgabe foto.jpg landet das Foto in einer Datei.';
const fotos = [
	befehl({
		name: 'rezepte.bild_zeigen',
		beschreibung: 'Das Titelbild eines Rezepts.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: { rezept: REZEPT },
		tun: async (e) => {
			const b = await rezeptbild_lesen(await rezept_id(e.rezept));
			if (!b) throw new Fachfehler('Dieses Rezept hat kein Foto.', 404);
			return { bild: new Bild(b.typ, b.daten) };
		},
		anzeige: () => FOTO
	}),
	befehl({
		name: 'rezepte.bild_setzen',
		beschreibung: 'Setzt das Titelbild eines Rezepts und ersetzt ein vorhandenes.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { rezept: REZEPT, bild: bild() },
		deckt: ['POST /rezepte/[id]/bild'],
		tun: async (e) => {
			const { daten, typ } = bild_auspacken(e.bild, REZEPTBILD_HOECHSTENS);
			await rezeptbild_setzen(await rezept_id(e.rezept), daten, typ);
			return { gesetzt: true, groesse: daten.byteLength, typ };
		},
		anzeige: () => 'Das Titelbild ist gesetzt.'
	}),
	befehl({
		name: 'rezepte.bild_entfernen',
		beschreibung: 'Entfernt das Titelbild eines Rezepts.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { rezept: REZEPT },
		deckt: ['DELETE /rezepte/[id]/bild'],
		tun: async (e) => {
			await rezeptbild_entfernen(await rezept_id(e.rezept));
			return { entfernt: true };
		},
		anzeige: () => 'Das Titelbild ist weg.'
	}),
	befehl({
		name: 'rezepte.schrittbild_zeigen',
		beschreibung: 'Das Foto zu einem Schritt (hat_bild=true in rezepte.zeigen).',
		art: 'lesend',
		felder: { rezept: REZEPT, schritt: NUMMER },
		tun: async (e) => {
			const r = await rezept_entfalten(await rezept_id(e.rezept));
			if (!r) throw new Fachfehler('Dieses Rezept gibt es nicht mehr.', 404);
			const s = schritt_finden(r, e.schritt);
			const b = s.bildId ? await schrittbild_lesen(s.rezeptId, s.bildId) : null;
			if (!b) throw new Fachfehler('Dieser Schritt hat kein Foto.', 404);
			return { bild: new Bild(b.typ, b.daten) };
		},
		anzeige: () => FOTO
	}),
	befehl({
		name: 'rezepte.schrittbild_setzen',
		beschreibung: 'Setzt das Foto zu einem Schritt und ersetzt ein vorhandenes.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, schritt: NUMMER, bild: bild() },
		deckt: ['POST /rezepte/[id]/schrittbild'],
		tun: async (e, z) => {
			const { daten, typ } = bild_auspacken(e.bild, SCHRITTBILD_HOECHSTGROESSE);
			await schrittbild_setzen(await rezept_id(e.rezept), e.schritt, daten, typ, person(z).id);
			return { gesetzt: true, groesse: daten.byteLength, typ };
		},
		anzeige: () => 'Das Foto steht jetzt am Schritt.'
	}),
	befehl({
		name: 'rezepte.schrittbild_entfernen',
		beschreibung: 'Nimmt das Foto von einem Schritt.',
		art: 'schreibend',
		felder: { rezept: REZEPT, schritt: NUMMER },
		tun: async (e, z) => {
			await schrittbild_abnehmen(await rezept_id(e.rezept), e.schritt, person(z).id);
			return { entfernt: true };
		},
		anzeige: () => 'Der Schritt hat kein Foto mehr.'
	})
];

const ANLASS: Record<string, string> = { bearbeitet: 'bearbeitet', gekocht: 'beim Kochen', aufnahme: 'aufgenommen', zurueckgeholt: 'zurückgeholt' };
const fassungen = [
	befehl({
		name: 'rezepte.fassungen',
		beschreibung: 'Die früheren Stände eines Rezepts, der neueste zuerst. Styr hält je Bearbeitung einen fest.',
		art: 'lesend',
		felder: { rezept: REZEPT },
		tun: async (e) => ({
			fassungen: (await fassungen_lesen(await rezept_id(e.rezept))).map(({ angelegtAm, ...f }) => ({ ...f, stand_vom: angelegtAm.toISOString() }))
		}),
		anzeige: (r) =>
			tabelle(
				r.fassungen,
				{ Nummer: (f) => f.nr, 'Stand vom': (f) => zeitpunkt(f.stand_vom), Von: (f) => f.von, Anlass: (f) => f.name ?? ANLASS[f.anlass] ?? '' },
				'Es gibt noch keine früheren Fassungen.'
			)
	}),
	befehl({
		name: 'rezepte.fassung_zeigen',
		beschreibung: 'Ein früherer Stand zum Nachlesen. Zurück holt ihn rezepte.fassung_zurueckholen.',
		art: 'lesend',
		felder: { rezept: REZEPT, fassung: FASSUNG },
		tun: async (e) => {
			const id = await rezept_id(e.rezept);
			const f = await fassung_finden(id, e.fassung);
			const inhalt = await fassung_lesen(id, f.id);
			if (!inhalt) throw new Fachfehler('Diese Fassung gibt es nicht mehr.', 404);
			return { nr: f.nr, stand_vom: f.angelegtAm.toISOString(), rezept: fassung_zeigen(inhalt) };
		},
		anzeige: (r) => [
			`${r.rezept.name}, Fassung ${r.nr} von ${zeitpunkt(r.stand_vom)}\n${portionen(r.rezept.portionen)}`,
			tabelle(r.rezept.zutaten, { Menge: zutatmenge, Zutat: (z) => z.name }, null),
			...schritte_text(r.rezept.schritte.map((s) => ({ ...s, text: s.text || (s.unterrezept ? 'Eingesetztes Rezept' : '') })))
		]
	}),
	befehl({
		name: 'rezepte.fassung_zurueckholen',
		beschreibung: 'Ein früherer Stand gilt wieder. Der jetzige wird selbst eine Fassung, es geht nichts verloren.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, fassung: FASSUNG },
		deckt: ['POST /rezepte/[id]/fassungen/[fassung]'],
		tun: async (e, z) => {
			const id = await rezept_id(e.rezept);
			const f = await fassung_finden(id, e.fassung);
			await fassung_wieder_nehmen(id, f.id, person(z).id);
			return { nr: f.nr, ...(await zeigen(id)) };
		},
		anzeige: (r) => [`Fassung ${r.nr} gilt wieder.`, ...bloecke(rezept_text(r.rezept))]
	}),
	befehl({
		name: 'rezepte.fassung_benennen',
		beschreibung: 'Gibt einem früheren Stand einen Namen, damit man ihn wiederfindet („Weniger Salz“). Ohne „name“ verliert er ihn.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, fassung: FASSUNG, name: frei(text('Der Name', { hoechstens: HOECHSTENS.titel })) },
		deckt: ['PATCH /rezepte/[id]/fassungen/[fassung]'],
		tun: async (e) => {
			const id = await rezept_id(e.rezept);
			const f = await fassung_finden(id, e.fassung);
			await fassung_benennen(id, f.id, e.name ?? null);
			return { nr: f.nr, name: e.name?.trim() || null };
		},
		anzeige: (r) => (r.name ? `Fassung ${r.nr} heißt jetzt „${r.name}“.` : `Fassung ${r.nr} hat keinen Namen mehr.`)
	}),
	befehl({
		name: 'rezepte.variante_anlegen',
		beschreibung: 'Kopiert ein Rezept samt Fotos zum Abwandeln. Das Original bleibt, wie es ist.',
		art: 'schreibend',
		felder: { rezept: REZEPT, titel: frei(text('Name der Variante, ohne Angabe „… (Variante)“', { hoechstens: HOECHSTENS.titel })) },
		deckt: ['POST /rezepte/[id]/variante'],
		tun: async (e, z) => {
			const id = await variante_anlegen(await rezept_id(e.rezept), person(z).id, e.titel);
			if (!id) throw new Fachfehler('Dieses Rezept gibt es nicht mehr.', 404);
			return zeigen(id);
		},
		anzeige: (r) => ({ text: `„${r.rezept.name}“ ist angelegt.`, id: r.rezept.id })
	})
];

export const befehle = [...lesen, ...ganzes, ...schritte, ...zutaten, ...fotos, ...fassungen];
