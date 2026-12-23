/**
 * Befehle rund ums Lesen lassen (docs/ki.md): ein Rezept von Fotos oder aus
 * Text, klarere Sätze, eine Aufnahme aufschreiben. Es gibt sie nur, wo es
 * eingerichtet ist.
 */
import { anzahl, bloecke, tabelle, type Anzeige } from './anzeige';
import { befehl, person } from './befehl';
import { bild, bild_auspacken, frei, ja_nein, mehrere, text, ton } from './felder';
import { kennung, rezept_id } from './kennung';
import { rezept_text, zeigen } from './rezepte';
import { Fachfehler } from '../fehler';
import { saetze_glaetten } from '../saetze_glaetten';
import { ki_bremsen } from '../ki';
import { lesen_an, sprache_an } from '../ki_konfig';
import { FOTO_HOECHSTGROESSE, FOTOS_HOECHSTENS, TEXT_HOECHSTENS, rezept_aus_text, rezept_von_fotos } from '../ki_rezept';
import { VOR_DEM_GLAETTEN, dokument_lesen, fassung_behalten, rezept_anlegen } from '../rezept_dokument';
import { rezept_aendern } from '../rezept_handgriffe';
import { AUFNAHME_HOECHSTGROESSE, sprache_bremsen, verstehen } from '../sprache';
import { gelesenes_einsetzen, type Gelesen } from '#lib/gelesen';
import { vorschlaege_annehmen } from '#lib/saetze_glaetten';
import { name_aufraeumen } from '#lib/eingabe';
import { HOECHSTENS, alle_zutaten, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { menge_zeigen } from '#lib/menge';

const TITEL = frei(text('Name des Rezepts, wenn es anders heißen soll als in der Vorlage', { hoechstens: HOECHSTENS.titel }));
const FERTIG = frei(ja_nein('Gleich als fertiges Rezept anlegen. Standard: Entwurf, damit vorher jemand nachsieht'));

/** Was noch jemand nachsehen soll, in Worten. */
function fragliches(d: Rezeptdokument): { id: string; was: string }[] {
	return d.fraglich.map((id) => {
		if (id === 'titel') return { id, was: `Name: ${d.titel}` };
		if (id === 'portionen') return { id, was: `Portionen: ${d.portionen}` };
		const nr = d.schritte.findIndex((s) => s.id === id);
		if (nr >= 0) return { id, was: `Schritt ${nr + 1}: ${d.schritte[nr].text}` };
		const z = alle_zutaten(d).find((x) => x.id === id);
		return { id, was: `Zutat: ${[menge_zeigen(z?.menge ?? null, z?.einheit ?? null), z?.name].filter(Boolean).join(' ')}` };
	});
}

async function anlegen(gelesen: Gelesen, titel: string | undefined, fertig: boolean, wer: string) {
	const d = gelesenes_einsetzen({ ...neues_dokument(titel ? name_aufraeumen(titel) : '') }, gelesen);
	if (fertig && !d.titel) throw new Fachfehler('In der Vorlage steht kein Name. Bitte „titel“ angeben.');
	const id = await rezept_anlegen(d, { wer, entwurf: !fertig });
	const stand = await dokument_lesen(id);
	return { ...(await zeigen(id)), fraglich: stand ? fragliches(stand.dokument) : [] };
}
type Angelegt = Awaited<ReturnType<typeof anlegen>>;
const angelegt = (r: Angelegt): Anzeige => [
	r.rezept.entwurf ? 'Gelesen und als Entwurf angelegt.' : 'Gelesen und angelegt.',
	...bloecke(rezept_text(r.rezept)),
	tabelle(r.fraglich, { 'Bitte nachsehen': (f) => f.was }, null)
];

export const befehle = [
	befehl({
		name: 'rezepte.aus_fotos',
		beschreibung:
			'Liest ein Rezept von Fotos ab (Buchseite, Notiz, Handschrift) und legt es an. Mehrere Fotos sind Seiten desselben Rezepts. Was schlecht zu lesen war, steht unter „fraglich“ und ist im Editor markiert. Die Fotos gehen an den Dienst, den die Instanz eingerichtet hat; Styr behält sie nicht.',
		art: 'schreibend',
		aussenwelt: true,
		an: lesen_an,
		felder: { fotos: mehrere(`Bis zu ${FOTOS_HOECHSTENS} Fotos in der Reihenfolge der Seiten`, bild(), FOTOS_HOECHSTENS), titel: TITEL, fertig: FERTIG },
		deckt: ['POST /rezepte/lesen'],
		tun: async (e, z) => {
			const wer = person(z).id;
			const fotos = e.fotos.map((f) => bild_auspacken(f, FOTO_HOECHSTGROESSE));
			ki_bremsen(wer);
			return anlegen((await rezept_von_fotos(fotos)).rezept, e.titel, e.fertig === true, wer);
		},
		anzeige: (r) => angelegt(r)
	}),
	befehl({
		name: 'rezepte.aus_text',
		beschreibung:
			'Liest ein Rezept aus freiem Text (Mail, Chat, abgeschriebene Seite) und legt es an. Wer das Rezept schon verstanden hat, nimmt besser rezepte.anlegen, das kostet nichts. Was unsicher war, steht unter „fraglich“.',
		art: 'schreibend',
		aussenwelt: true,
		an: lesen_an,
		felder: { text: text('Der Text mit dem Rezept', { hoechstens: TEXT_HOECHSTENS }), titel: TITEL, fertig: FERTIG },
		deckt: ['POST /rezepte/lesen'],
		tun: async (e, z) => {
			const wer = person(z).id;
			ki_bremsen(wer);
			return anlegen((await rezept_aus_text(e.text)).rezept, e.titel, e.fertig === true, wer);
		},
		anzeige: (r) => angelegt(r)
	}),
	befehl({
		name: 'rezepte.glaetten',
		beschreibung:
			'Schlägt klarere Sätze für die Schritte eines Rezepts vor. Mengen, Zeiten, Hitze und Zutaten bleiben gleich, das prüft Styr und lässt andere Vorschläge weg. Gesichert wird nur mit „uebernehmen“; der Stand davor bleibt unter rezepte.fassungen.',
		art: 'schreibend',
		aussenwelt: true,
		an: lesen_an,
		felder: { rezept: kennung('Rezept'), uebernehmen: frei(ja_nein('Alle Vorschläge gleich einsetzen. Standard: nur zeigen')) },
		deckt: ['POST /rezepte/glaetten'],
		tun: async (e, z) => {
			const wer = person(z).id;
			const id = await rezept_id(e.rezept);
			const stand = await dokument_lesen(id);
			if (!stand) throw new Fachfehler('Dieses Rezept gibt es nicht mehr.', 404);
			ki_bremsen(wer);
			const { vorschlaege } = await saetze_glaetten(stand.dokument);
			const einsetzen = e.uebernehmen === true && vorschlaege.length > 0;
			// Auch wenn das Rezept eben erst entstand und sonst noch keine Fassung hat.
			if (einsetzen) await fassung_behalten(id, crypto.randomUUID(), stand.dokument, wer, VOR_DEM_GLAETTEN);
			if (einsetzen) await rezept_aendern(id, wer, (d) => void Object.assign(d, vorschlaege_annehmen(d, vorschlaege)));
			const nr = new Map(stand.dokument.schritte.map((s, i) => [s.id, i + 1]));
			return { uebernommen: einsetzen, vorschlaege: vorschlaege.map((v) => ({ schritt_id: v.id, nr: nr.get(v.id)!, alt: v.alt, neu: v.neu })) };
		},
		anzeige: (r) => [
			r.vorschlaege.length === 0
				? 'Die Sätze sind schon gut so.'
				: `${anzahl(r.vorschlaege.length, 'Satz', 'Sätze')} ${r.uebernommen ? 'geändert' : 'ließen sich klarer sagen. Einsetzen mit --uebernehmen'}.`,
			...r.vorschlaege.map((v) => ({ text: `${`${v.nr}.`.padEnd(4)}${v.alt}\n    → ${v.neu}`, id: v.schritt_id }))
		]
	}),
	befehl({
		name: 'sprache.verstehen',
		beschreibung: 'Schreibt eine kurze Tonaufnahme auf Deutsch auf und gibt den Text zurück. Damit dann rezepte.aus_text oder rezepte.schritt_hinzufuegen. Styr behält die Aufnahme nicht.',
		art: 'lesend',
		// Jeder Aufruf kostet beim Anbieter.
		idempotent: false,
		aussenwelt: true,
		an: sprache_an,
		felder: { aufnahme: ton(AUFNAHME_HOECHSTGROESSE) },
		deckt: ['POST /rezepte/sprache'],
		tun: async (e, z) => {
			sprache_bremsen(person(z).id);
			const { text } = await verstehen(new Uint8Array(Buffer.from(e.aufnahme.replace(/^data:[^,]*;base64,/, ''), 'base64')));
			return { text };
		},
		anzeige: (r) => r.text
	})
];
