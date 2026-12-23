/** Befehle für Lebensmittel: die gemeinsame Mitte von Liste, Vorrat und Rezepten. */
import { tabelle, anzahl } from './anzeige';
import { befehl, person } from './befehl';
import { auswahl, frei, gruppe, leerbar, mehrere, text } from './felder';
import { kennung, lebensmittel_id } from './kennung';
import { Fachfehler } from '../fehler';
import { kategorie_setzen, laeden_setzen, lebensmittel_lesen } from '../lebensmittel';
import { bald_dran, vorschlag_pausieren } from '../rhythmus';
import { lebensmittel_umbenennen, lebensmittel_zusammenfuehren } from '../zusammenfuehren';
import { kategorie_name, kategorien } from '#lib/kategorien';
import { laden_von, laeden } from '#lib/laeden';

const LAEDEN = laeden.map((l) => l.schluessel);

type Lebensmittel = Awaited<ReturnType<typeof lebensmittel_lesen>>[number];
const SPALTEN = {
	Lebensmittel: (l: Lebensmittel) => l.name,
	Kategorie: (l: Lebensmittel) => kategorie_name(l.kategorie),
	Einheit: (l: Lebensmittel) => l.einheit,
	'Nur bei': (l: Lebensmittel) => laden_von(l.laden)?.name
};

export const befehle = [
	befehl({
		name: 'lebensmittel.liste',
		beschreibung: 'Alle Lebensmittel, die Styr kennt, mit Kategorie, üblicher Einheit und Laden.',
		art: 'lesend',
		felder: { suche: frei(text('Nur Namen, die das enthalten')) },
		tun: async (e) => {
			const s = e.suche?.trim().toLowerCase();
			const alle = await lebensmittel_lesen();
			return { lebensmittel: s ? alle.filter((l) => l.name.toLowerCase().includes(s)) : alle };
		},
		anzeige: (r, e) => tabelle(r.lebensmittel, SPALTEN, e.suche ? `Kein Lebensmittel mit „${e.suche}“.` : 'Styr kennt noch keine Lebensmittel.')
	}),
	befehl({
		name: 'lebensmittel.aendern',
		beschreibung: 'Setzt Kategorie oder Laden eines Lebensmittels. Gilt überall, wo es vorkommt.',
		art: 'schreibend',
		idempotent: true,
		felder: {
			lebensmittel: kennung('Lebensmittel'),
			kategorie: frei(auswahl('Kategorie, ordnet Liste und Vorrat', kategorien.map((k) => k.schluessel))),
			laden: leerbar(auswahl('Gibt es nur in diesem Laden; null heißt überall', LAEDEN))
		},
		deckt: ['/liste?/kategorie', '/liste?/laden'],
		tun: async (e) => {
			if (e.kategorie === undefined && e.laden === undefined) throw new Fachfehler('Bitte „kategorie“ oder „laden“ angeben.');
			const id = await lebensmittel_id(e.lebensmittel);
			if (!(await lebensmittel_lesen()).some((l) => l.id === id)) throw new Fachfehler('Dieses Lebensmittel gibt es nicht.', 404);
			if (e.kategorie !== undefined) await kategorie_setzen(id, e.kategorie);
			if (e.laden !== undefined) await laeden_setzen({ [id]: e.laden ?? '' });
			return { lebensmittel: (await lebensmittel_lesen()).filter((l) => l.id === id) };
		},
		anzeige: (r) => tabelle(r.lebensmittel, SPALTEN, null)
	}),
	befehl({
		name: 'lebensmittel.laeden_zuordnen',
		beschreibung: 'Ordnet mehreren Lebensmitteln auf einmal ihren Laden zu.',
		art: 'schreibend',
		idempotent: true,
		felder: {
			zuordnung: mehrere(
				'Je Lebensmittel ein Laden',
				gruppe({ lebensmittel: kennung('Lebensmittel'), laden: leerbar(auswahl('Laden; null heißt überall', LAEDEN)) }),
				500
			)
		},
		deckt: ['/liste?/laeden'],
		tun: async (e) => {
			const paare: [string, string][] = [];
			for (const z of e.zuordnung) paare.push([await lebensmittel_id(z.lebensmittel), z.laden ?? '']);
			return { geaendert: await laeden_setzen(Object.fromEntries(paare)) };
		},
		anzeige: (r) => (r.geaendert === 0 ? 'Es hat sich nichts geändert.' : `${anzahl(r.geaendert, 'Lebensmittel hat', 'Lebensmittel haben')} einen anderen Laden.`)
	}),
	befehl({
		name: 'lebensmittel.umbenennen',
		beschreibung:
			'Neuer Name, überall. Heißt schon ein anderes so, ändert sich nichts und die Antwort nennt es; dann passt lebensmittel.zusammenfuehren.',
		art: 'schreibend',
		idempotent: true,
		felder: { lebensmittel: kennung('Lebensmittel'), name: text('Neuer Name', { hoechstens: 80 }) },
		deckt: ['/vorrat?/umbenennen'],
		tun: async (e) => ({ ergebnis: await lebensmittel_umbenennen(await lebensmittel_id(e.lebensmittel), e.name) }),
		anzeige: ({ ergebnis: r }) =>
			r.art === 'umbenannt'
				? { text: `Heißt jetzt überall „${r.name}“.`, id: r.id }
				: { text: `„${r.ziel.name}“ gibt es schon, geändert ist nichts. Beide werden eins mit: styr lebensmittel zusammenfuehren`, id: r.ziel.id }
	}),
	befehl({
		name: 'lebensmittel.zusammenfuehren',
		beschreibung:
			'Hängt Vorrat, Liste, Käufe, Codes und Rezeptzutaten von „quelle“ an „ziel“ und löscht „quelle“. Lässt sich nicht rückgängig machen.',
		art: 'zerstoerend',
		felder: { quelle: kennung('Geht weg'), ziel: kennung('Bleibt') },
		deckt: ['/vorrat?/zusammenfuehren'],
		tun: async (e, z) => ({
			ergebnis: await lebensmittel_zusammenfuehren(await lebensmittel_id(e.quelle), await lebensmittel_id(e.ziel), person(z).id)
		}),
		anzeige: (r) => `Zusammengeführt, alles steht jetzt unter „${r.ergebnis.name}“.`
	}),
	befehl({
		name: 'lebensmittel.bald_dran',
		beschreibung: 'Was im festen Takt gekauft wird und bald wieder dran ist. „eingabe“ passt für liste.eintragen.',
		art: 'lesend',
		felder: {},
		tun: async () => ({ bald_dran: await bald_dran() }),
		anzeige: (r) =>
			tabelle(
				r.bald_dran,
				{ Lebensmittel: (d) => d.name, Gekauft: (d) => `vor ${anzahl(d.seit, 'Tag', 'Tagen')}`, Sonst: (d) => `alle ${anzahl(d.rhythmus, 'Tag', 'Tage')}`, 'Zuletzt so viel': (d) => d.eingabe },
				'Gerade ist nichts wieder dran.',
				(d) => d.lebensmittelId
			)
	}),
	befehl({
		name: 'lebensmittel.diesmal_nicht',
		beschreibung: 'Schlägt ein Lebensmittel für einen Takt nicht mehr unter „Bald wieder dran“ vor.',
		art: 'schreibend',
		idempotent: true,
		felder: { lebensmittel: kennung('Lebensmittel') },
		deckt: ['/liste?/pausieren'],
		tun: async (e) => {
			await vorschlag_pausieren(await lebensmittel_id(e.lebensmittel));
			return { pausiert: true };
		},
		anzeige: () => 'Styr schlägt es diesmal nicht vor.'
	})
];
