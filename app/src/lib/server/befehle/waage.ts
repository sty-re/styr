/**
 * Befehle für die Küchenwaage (../waage.ts, docs/waage.md), nur mit
 * WAAGEN=an. Was unter `/waage/v1/` liegt, gehört dem Gerät selbst.
 */
import { menge, tabelle, zeitpunkt } from './anzeige';
import { befehl, person, type Zugriff } from './befehl';
import { auswahl, datei, frei, text, zahl } from './felder';
import { kennung, vorrat_id, waage_id } from './kennung';
import { Fachfehler } from '../fehler';
import { koppelcode_zeigen } from '../station_geraet';
import {
	angebot_verwerfen,
	auftrag_anlegen,
	auftrag_beenden,
	firmware_geaendert,
	gewogenes_uebernehmen,
	leergewicht_setzen,
	waage_sicht,
	waagen_zeigen
} from '../waage';
import {
	FIRMWARE_HOECHSTENS,
	firmware_alle,
	firmware_loeschen,
	firmware_speichern,
	PLATINEN,
	waage_anlegen,
	waage_entfernen,
	waage_koppelcode,
	waagen_an
} from '../waage_geraet';

const an = waagen_an;
const AUFTRAG_FEHLT = 'Es läuft kein Auftrag an der Waage. Mit waage.auftrag anfangen.';
const auftrag = () => {
	const { auftrag: a } = waage_sicht();
	if (!a) throw new Fachfehler(AUFTRAG_FEHLT, 409);
	return a;
};

/**
 * Ein loses Angebot (jemand hat an der Waage „anbieten“ gedrückt) zählt nur
 * mit seiner Id. Sonst übernähme ein Auftrag das Gewicht von etwas anderem,
 * das vorhin auf der Waage stand.
 */
async function uebernehmen(e: { vorrat?: string; g?: number; angebot_id?: string; leergewicht_g?: number }, z: Zugriff) {
	const s = waage_sicht();
	const a = s.auftrag;
	if (e.g !== undefined && e.angebot_id !== undefined) throw new Fachfehler('Bitte „g“ oder „angebot_id“ angeben, nicht beides.');
	if (e.angebot_id !== undefined && s.angebot?.id !== e.angebot_id) throw new Fachfehler('Dieses Angebot gilt nicht mehr.', 409);
	if (e.vorrat === undefined && !a) throw new Fachfehler(`${AUFTRAG_FEHLT} Oder „vorrat“ angeben.`, 409);
	const vorratId = e.vorrat === undefined ? a!.vorratId : await vorrat_id(e.vorrat);
	let g = e.angebot_id === undefined ? e.g : s.angebot!.g;
	if (g === undefined) {
		if (!s.gewicht) throw new Fachfehler('Gerade wiegt keine Waage. Bitte „g“ angeben.', 409);
		if (s.gewicht.ueberlast || !s.gewicht.stabil) throw new Fachfehler('Die Waage steht noch nicht still oder ist überladen.', 409);
		g = s.gewicht.g;
	}
	const passt = a?.vorratId === vorratId;
	return gewogenes_uebernehmen({
		vorratId,
		brutto_g: g,
		leergewicht_g: e.leergewicht_g ?? (passt ? a.leergewicht_g : 0),
		benutzerId: person(z).id,
		auftrag: passt ? a.id : null,
		angebot: e.angebot_id ?? null
	});
}

export const befehle = [
	befehl({
		name: 'waage.zeigen',
		an,
		beschreibung: 'Was die Küchenwaage gerade wiegt, ob ein Auftrag läuft und ob jemand an ihr ein Gewicht anbietet.',
		art: 'lesend',
		felder: {},
		tun: async () => waage_sicht(),
		anzeige: (r) => [
			r.verbunden === 0
				? 'Gerade ist keine Waage verbunden.'
				: !r.gewicht
					? 'Die Waage ist verbunden und wiegt gerade nichts.'
					: r.gewicht.ueberlast
						? `${r.gewicht.waage} ist überladen.`
						: `Auf ${r.gewicht.waage} liegen ${menge(r.gewicht.g, 'g')}${r.gewicht.stabil ? '' : ', sie steht noch nicht still'}.`,
			r.auftrag && { text: `Zu wiegen ist ${r.auftrag.name}, bisher ${menge(r.auftrag.bisher_g, 'g')}${r.auftrag.leergewicht_g ? `, Leergewicht ${menge(r.auftrag.leergewicht_g, 'g')}` : ''}.`, id: r.auftrag.id },
			r.angebot && { text: `${r.angebot.waage} bietet ${menge(r.angebot.g, 'g')} an.`, id: r.angebot.id }
		]
	}),
	befehl({
		name: 'waage.liste',
		an,
		beschreibung: 'Die Küchenwaagen mit Akku und Fassung, dazu die Firmware, die für sie bereitliegt.',
		art: 'lesend',
		felder: {},
		tun: async () => ({ waagen: await waagen_zeigen(), firmware: await firmware_alle() }),
		anzeige: (r) => [
			tabelle(
				r.waagen,
				{
					Waage: (w) => w.name,
					Stand: (w) => (w.verbunden ? 'verbunden' : w.gekoppelt ? 'nicht erreichbar' : 'nicht gekoppelt'),
					Zuletzt: (w) => (w.verbunden ? '' : zeitpunkt(w.zuletztGesehen)),
					Akku: (w) => (w.akku === null ? '' : `${w.akku} %${w.laedt ? ', lädt' : ''}`),
					Firmware: (w) => w.fassung
				},
				'Es gibt noch keine Waage.'
			),
			tabelle(r.firmware, { Bereit: (f) => f.fassung, Platine: (f) => PLATINEN[f.platine] ?? f.platine }, null)
		]
	}),
	befehl({
		name: 'waage.anlegen',
		an,
		beschreibung: 'Legt eine Küchenwaage an. Gekoppelt wird sie mit waage.koppeln.',
		art: 'schreibend',
		felder: { name: text('Name, etwa „Küche“', { hoechstens: 40 }) },
		deckt: ['/einstellungen/waagen?/anlegen'],
		tun: async (e, z) => {
			const w = await waage_anlegen(e.name, person(z).id);
			return { waage: { id: w.id, name: w.name } };
		},
		anzeige: (r) => ({ text: `„${r.waage.name}“ ist angelegt. Als Nächstes: styr waage koppeln "${r.waage.name}"`, id: r.waage.id })
	}),
	befehl({
		name: 'waage.koppeln',
		an,
		beschreibung: 'Erzeugt einen Koppelcode zum Eingeben an der Waage, zehn Minuten und einmal gültig.',
		art: 'schreibend',
		felder: { waage: kennung('Waage') },
		deckt: ['/einstellungen/waagen?/koppeln'],
		tun: async (e) => {
			const { code, bis } = await waage_koppelcode(await waage_id(e.waage));
			return { code: koppelcode_zeigen(code), bis: bis.toISOString() };
		},
		anzeige: (r) => `Code für die Waage: ${r.code} (gilt bis ${zeitpunkt(r.bis)})`
	}),
	befehl({
		name: 'waage.entfernen',
		an,
		beschreibung: 'Entfernt eine Küchenwaage; ihr Schlüssel gilt sofort nicht mehr.',
		art: 'zerstoerend',
		felder: { waage: kennung('Waage') },
		deckt: ['/einstellungen/waagen?/entfernen'],
		tun: async (e) => {
			if (!(await waage_entfernen(await waage_id(e.waage)))) throw new Fachfehler('Diese Waage gibt es nicht.', 404);
			return { entfernt: true };
		},
		anzeige: () => 'Die Waage ist entfernt.'
	}),
	befehl({
		name: 'waage.firmware_hochladen',
		an,
		beschreibung: 'Legt eine Firmware für die Waagen bereit und ersetzt die alte derselben Platine. Platine und Fassung liest Styr aus dem Abbild.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { abbild: datei('Die .bin-Datei als base64, höchstens 4 MB. Über „styr mcp --dateien <ordner>“ geht auch eine Adresse file:///… in diesem Ordner.', FIRMWARE_HOECHSTENS) },
		deckt: ['/einstellungen/waagen?/firmware'],
		tun: async (e, z) => {
			const f = await firmware_speichern(new Uint8Array(Buffer.from(e.abbild, 'base64')), person(z).id);
			await firmware_geaendert();
			return { firmware: { platine: f.platine, fassung: f.fassung, groesse: f.groesse, sha256: f.sha256 } };
		},
		anzeige: (r) => `Firmware ${r.firmware.fassung} für ${PLATINEN[r.firmware.platine] ?? r.firmware.platine} liegt bereit.`
	}),
	befehl({
		name: 'waage.firmware_zurueckziehen',
		an,
		beschreibung: 'Zieht die Firmware einer Platine zurück; die Waagen sehen danach keine neue mehr.',
		art: 'zerstoerend',
		felder: { platine: auswahl('Platine', Object.keys(PLATINEN)) },
		deckt: ['/einstellungen/waagen?/zurueckziehen'],
		tun: async (e) => {
			if (!(await firmware_loeschen(e.platine))) throw new Fachfehler('Für diese Platine liegt keine Firmware bereit.', 404);
			await firmware_geaendert();
			return { zurueckgezogen: true };
		},
		anzeige: () => 'Die Firmware ist zurückgezogen.'
	}),
	befehl({
		name: 'waage.auftrag',
		an,
		beschreibung: 'Lässt eine Vorratszeile in g oder kg an der Waage wiegen. Ersetzt einen laufenden Auftrag.',
		art: 'schreibend',
		felder: { vorrat: kennung('Vorratszeile') },
		deckt: ['/vorrat?/waage_auftrag'],
		tun: async (e, z) => {
			const auftrag_id = await auftrag_anlegen(await vorrat_id(e.vorrat), person(z).id);
			return { auftrag_id, ...waage_sicht() };
		},
		anzeige: (r) => ({ text: `${r.auftrag?.name ?? 'Die Vorratszeile'} jetzt auf die Waage stellen, danach: styr waage uebernehmen`, id: r.auftrag_id })
	}),
	befehl({
		name: 'waage.leergewicht',
		an,
		beschreibung: 'Setzt das Leergewicht (Dose, Glas), das der laufende Auftrag vor dem Übernehmen abzieht.',
		art: 'schreibend',
		idempotent: true,
		felder: { g: zahl('Gramm', { von: 0, bis: 100_000 }) },
		deckt: ['/vorrat?/waage_leergewicht'],
		tun: async (e) => {
			if (!leergewicht_setzen(auftrag().id, e.g)) throw new Fachfehler(AUFTRAG_FEHLT, 409);
			return { leergewicht_g: Math.round(e.g) };
		},
		anzeige: (r) => `Das Leergewicht ist ${menge(r.leergewicht_g, 'g')}.`
	}),
	befehl({
		name: 'waage.uebernehmen',
		an,
		beschreibung:
			'Macht das Gewicht ohne Leergewicht zum neuen Bestand einer Vorratszeile; gebucht wird der Unterschied. Ohne Angaben: laufender Auftrag und das Gewicht, das gerade auf der Waage steht. Rückgängig mit vorrat.rueckgaengig.',
		art: 'schreibend',
		felder: {
			vorrat: frei(kennung('Vorratszeile')),
			g: frei(zahl('Gewicht in Gramm mit Gefäß, statt des Gewichts auf der Waage', { von: 0, bis: 100_000 })),
			angebot_id: frei(text('Statt „g“: ein an der Waage angebotenes Gewicht, „angebot.id“ aus waage.zeigen', { hoechstens: 100 })),
			leergewicht_g: frei(zahl('Leergewicht in Gramm', { von: 0, bis: 100_000 }))
		},
		deckt: ['/vorrat?/waage_uebernehmen'],
		tun: async (e, z) => {
			const { buchung, nachher } = await uebernehmen(e, z);
			return { buchung_id: buchung, nachher };
		},
		anzeige: (r) => ({ text: r.buchung_id ? 'Der Bestand ist auf das neue Gewicht gesetzt.' : 'Der Bestand stimmte schon.', id: r.buchung_id ?? undefined })
	}),
	befehl({
		name: 'waage.abbrechen',
		an,
		beschreibung: 'Bricht den laufenden Auftrag ab, ohne zu buchen.',
		art: 'schreibend',
		idempotent: true,
		felder: {},
		deckt: ['/vorrat?/waage_abbrechen'],
		tun: async () => ({ abgebrochen: auftrag_beenden() }),
		anzeige: (r) => (r.abgebrochen ? 'Der Auftrag ist abgebrochen.' : 'Es lief kein Auftrag.')
	}),
	befehl({
		name: 'waage.angebot_verwerfen',
		an,
		beschreibung: 'Verwirft das Gewicht, das jemand an der Waage angeboten hat.',
		art: 'schreibend',
		idempotent: true,
		felder: { angebot_id: frei(text('Nur dieses Angebot, „angebot.id“ aus waage.zeigen', { hoechstens: 100 })) },
		deckt: ['/vorrat?/waage_angebot_verwerfen'],
		tun: async (e) => ({ verworfen: angebot_verwerfen(e.angebot_id) }),
		anzeige: (r) => (r.verworfen ? 'Das Gewicht ist verworfen.' : 'Es gab nichts zu verwerfen.')
	})
];
