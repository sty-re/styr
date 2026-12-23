/** Befehle für die Einkaufsliste. */
import { befehl, person, schmale_fassung } from './befehl';
import { auswahl, frei, ja_nein, leerbar, text, zahl, zeilen } from './felder';
import { kennung, posten_id } from './kennung';
import { einkaufsposten } from '../db/schema';
import { buchungen_pruefen, einraeumen_planen, einraeumen_und_melden, einraeumen_zuruecknehmen } from '../einraeumen';
import { Fachfehler } from '../fehler';
import {
	aufzaehlung_eintragen,
	liste_aufraeumen,
	liste_kurz,
	liste_lesen,
	posten_aendern,
	posten_eintragen_daten,
	posten_loeschen,
	posten_umschalten
} from '../liste';
import { listenposten_lesen } from '../api_v1';
import { liste_geaendert } from '../live';
import { zeilen_anlegen, zeilen_pruefen } from '../rueckgaengig';
import { laeden } from '#lib/laeden';

const LADEN = frei(auswahl('Nur, was es in diesem Laden gibt', laeden.map((l) => l.schluessel)));
const FEHLT = 'Diesen Posten gibt es nicht.';
const SPALTEN = ['name', 'menge_text', 'notiz', 'laden', 'erledigt', 'id'];

export const befehle = [
	befehl({
		name: 'liste.zeigen',
		beschreibung: 'Zeigt die Einkaufsliste: offene Posten in der Reihenfolge des Ladens und abgehakte.',
		geltungsbereich: 'liste',
		art: 'lesend',
		felder: { laden: LADEN },
		spalten: SPALTEN,
		schmal: schmale_fassung({
			beschreibung: 'Zeigt, was noch einzukaufen ist, in der Reihenfolge des Ladens.',
			felder: { laden: LADEN },
			spalten: ['name', 'menge', 'laden'],
			tun: (e) => liste_kurz(e.laden)
		}),
		tun: (e) => liste_lesen(e.laden)
	}),
	befehl({
		name: 'liste.eintragen',
		beschreibung:
			'Trägt einen Posten ein, mit Menge und Laden im Text: „2 l Milch von ALDI“. Steht das Lebensmittel schon offen auf der Liste, kommt es nur mit doppelt=true noch einmal dazu.',
		geltungsbereich: 'liste',
		art: 'schreibend',
		felder: {
			eingabe: text('Was fehlt, etwa „2 l Milch“'),
			notiz: frei(text('Notiz zum Posten')),
			doppelt: frei(ja_nein('Auch eintragen, wenn es schon offen auf der Liste steht'))
		},
		spalten: SPALTEN,
		schmal: schmale_fassung({
			beschreibung: 'Trägt ein, auch mehreres auf einmal: „Milch, Butter und 2 l Sahne“. Was schon offen auf der Liste steht, kommt nicht doppelt dazu.',
			felder: { eingabe: text('Was fehlt, etwa „2 l Milch“', { hoechstens: 500 }) },
			tun: (e, z) => aufzaehlung_eintragen(e.eingabe, z.benutzer?.id)
		}),
		deckt: ['/liste?/hinzufuegen', 'POST /api/liste', 'POST /api/v1/liste'],
		tun: (e, z) => posten_eintragen_daten({ ...e, doppelt: e.doppelt === true }, z.benutzer?.id)
	}),
	befehl({
		name: 'liste.aendern',
		beschreibung: 'Ändert Name, Menge oder Notiz eines Postens. Was fehlt, bleibt.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		idempotent: true,
		felder: {
			posten: kennung('Posten'),
			menge_text: frei(text('Menge mit Einheit, etwa „500 g“; leer entfernt sie', { hoechstens: 40, mindestens: 0 })),
			menge: leerbar(zahl('Nur die Zahl', { von: 0 })),
			einheit: leerbar(text('Nur die Einheit', { hoechstens: 30 })),
			name: frei(text('Anderes Lebensmittel', { hoechstens: 120 })),
			notiz: leerbar(text('Notiz'))
		},
		spalten: SPALTEN,
		deckt: ['/liste?/menge', 'PATCH /api/v1/liste/[id]'],
		tun: async ({ posten, ...rest }, z) => posten_aendern(await posten_id(posten), rest, z.benutzer?.id)
	}),
	befehl({
		name: 'liste.abhaken',
		beschreibung: 'Hakt einen Posten ab (gekauft) oder nimmt den Haken mit erledigt=false zurück.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		idempotent: true,
		felder: { posten: kennung('Posten'), erledigt: frei(ja_nein('Standard true')) },
		spalten: SPALTEN,
		deckt: ['/liste?/umschalten', 'POST /api/v1/liste/[id]/umschalten'],
		tun: async (e, z) => {
			const id = await posten_id(e.posten);
			if (!(await posten_umschalten(id, z.benutzer?.id, e.erledigt ?? true))) throw new Fachfehler(FEHLT, 404);
			return { posten: await listenposten_lesen(id) };
		}
	}),
	befehl({
		name: 'liste.entfernen',
		beschreibung: 'Löscht einen Posten. Die Antwort enthält die Zeile unter „geloescht“ für liste.wiederherstellen.',
		geltungsbereich: 'haushalt',
		art: 'zerstoerend',
		felder: { posten: kennung('Posten') },
		deckt: ['/liste?/entfernen', 'DELETE /api/v1/liste/[id]'],
		tun: async (e) => {
			const geloescht = await posten_loeschen(await posten_id(e.posten));
			if (geloescht.length === 0) throw new Fachfehler(FEHLT, 404);
			return { geloescht };
		}
	}),
	befehl({
		name: 'liste.aufraeumen',
		beschreibung:
			'Entfernt alle abgehakten Posten, ohne sie in den Vorrat zu buchen. Mit Buchung: liste.einraeumen. Rückgängig mit liste.wiederherstellen.',
		geltungsbereich: 'haushalt',
		art: 'zerstoerend',
		idempotent: true,
		felder: {},
		deckt: ['/liste?/aufraeumen', 'POST /api/v1/liste/aufraeumen'],
		tun: async () => ({ geloescht: await liste_aufraeumen() })
	}),
	befehl({
		name: 'liste.wiederherstellen',
		beschreibung: 'Legt gelöschte Posten wieder an, mit den Zeilen aus „geloescht“ von liste.entfernen oder liste.aufraeumen.',
		art: 'schreibend',
		idempotent: true,
		felder: { zeilen: zeilen('Die Zeilen aus „geloescht“, unverändert') },
		deckt: ['/liste?/wiederherstellen'],
		tun: async (e) => {
			const n = await zeilen_anlegen(einkaufsposten, zeilen_pruefen(einkaufsposten, e.zeilen));
			if (n === 0) throw new Fachfehler('Das sind keine Zeilen der Einkaufsliste.');
			liste_geaendert();
			return { wiederhergestellt: n };
		}
	}),
	befehl({
		name: 'liste.einraeumen_vorschau',
		beschreibung: 'Zeigt, was liste.einraeumen jetzt auf den Vorrat buchen würde. Ändert nichts.',
		art: 'lesend',
		felder: {},
		tun: () => einraeumen_planen()
	}),
	befehl({
		name: 'liste.einraeumen',
		beschreibung:
			'Bucht alles Abgehakte auf den Vorrat und räumt es von der Liste. Was der Vorrat nicht führt, geht nur von der Liste. Rückgängig mit liste.einraeumen_zuruecknehmen.',
		art: 'zerstoerend',
		felder: {},
		deckt: ['/liste?/einraeumen'],
		tun: (_e, z) => einraeumen_und_melden(person(z).id)
	}),
	befehl({
		name: 'liste.einraeumen_zuruecknehmen',
		beschreibung: 'Macht liste.einraeumen rückgängig, mit „geloescht“ und „buchungen“ aus dessen Antwort.',
		art: 'schreibend',
		felder: {
			geloescht: zeilen('„geloescht“ aus der Antwort, unverändert'),
			buchungen: frei(zeilen('„buchungen“ aus der Antwort, unverändert', { mindestens: 0 }))
		},
		deckt: ['/liste?/einraeumen_zurueck'],
		tun: async (e) => {
			const posten = zeilen_pruefen(einkaufsposten, e.geloescht);
			if (posten.length === 0) throw new Fachfehler('Das sind keine Zeilen der Einkaufsliste.');
			return { wiederhergestellt: await einraeumen_zuruecknehmen(buchungen_pruefen(e.buchungen ?? []), posten) };
		}
	})
];
