/** Befehle für den Vorrat. Jede Menge geht über das Journal (`buchen()`). */
import { menge, sache, tabelle, anzahl, zeitpunkt } from './anzeige';
import { befehl, person } from './befehl';
import { auswahl, frei, id, ja_nein, leerbar, mehrere, tag, text, zahl, zeilen } from './felder';
import { kennung, ort_schluessel, vorrat_id } from './kennung';
import {
	bestand_buchen,
	bestand_lesen,
	buchung_zuruecknehmen,
	type charge_zeigen,
	mehrere_nachkaufen,
	packung_aendern,
	packung_loeschen,
	packungen_je_zeile,
	vorrat_eintragen,
	zeile_bearbeiten,
	zeile_loeschen,
	zeilen_wiederherstellen
} from '../bestand';
import { Fachfehler } from '../fehler';
import { zuletzt_gebucht } from '../vorrat';
import { datum_kurz, datum_zeigen } from '#lib/haltbarkeit';
import { kategorien } from '#lib/kategorien';

const ORT = text('Lagerort: Schlüssel oder Name (lagerorte.liste)', { hoechstens: 60 });
const datum = (t: string | null | undefined) => (t === undefined ? undefined : t === null ? null : new Date(t));

type Zeile = Awaited<ReturnType<typeof bestand_lesen>>['bestand'][number];
const SPALTEN = {
	Vorrat: (b: Zeile) => b.name,
	Menge: (b: Zeile) => menge(b.menge, b.einheit),
	Ort: (b: Zeile) => b.ort_name,
	'Haltbar bis': (b: Zeile) => (b.haltbar_bis && b.menge > 0 ? datum_zeigen({ bis: b.haltbar_bis, art: null, nurMonat: false }) : ''),
	Nachschub: (b: Zeile) => (b.steht_auf_der_liste ? 'steht auf der Liste' : b.zustand === 'leer' ? 'alle' : b.zustand === 'knapp' ? 'wird knapp' : '')
};
type Packung = ReturnType<typeof charge_zeigen>;
const PACKUNG = {
	Menge: (p: Packung) => p.menge,
	Haltbar: (p: Packung) => (p.haltbarBis ? datum_kurz({ bis: p.haltbarBis, art: p.datumArt, nurMonat: p.nurMonat }) : 'ohne Datum'),
	Los: (p: Packung) => p.los
};
const WOMIT: Record<string, string> = { hand: 'von Hand', station: 'Scanstation', kamera: 'Kamera', liste: 'Einkauf', kochen: 'beim Kochen', waage: 'Waage', bon: 'Kassenbon', umzug: 'zusammengeführt' };

export const befehle = [
	befehl({
		name: 'vorrat.zeigen',
		beschreibung: 'Alles im Vorrat mit Menge, Ort, frühestem Datum und Zustand, oder nur, was Nachschub braucht.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: { nur_nachschub: frei(ja_nein('Nur, was knapp, leer oder bald abgelaufen ist')) },
		tun: (e) => bestand_lesen(e),
		anzeige: (r, e) => tabelle(r.bestand, SPALTEN, e.nur_nachschub ? 'Es braucht nichts Nachschub.' : 'Im Vorrat steht noch nichts.')
	}),
	befehl({
		name: 'vorrat.packungen',
		beschreibung: 'Die einzelnen Packungen einer Vorratszeile mit Datum, in der Reihenfolge, in der entnommen wird.',
		art: 'lesend',
		felder: { vorrat: kennung('Vorratszeile') },
		tun: async (e) => {
			const zeile = await vorrat_id(e.vorrat);
			return { vorrat_id: zeile, packungen: (await packungen_je_zeile([zeile])).get(zeile) ?? [] };
		},
		anzeige: (r) => tabelle(r.packungen, PACKUNG, 'Davon sind keine einzelnen Packungen erfasst.')
	}),
	befehl({
		name: 'vorrat.verlauf',
		beschreibung: 'Die letzten Buchungen. Mit „id“ nimmt vorrat.rueckgaengig eine davon zurück.',
		art: 'lesend',
		felder: { anzahl: frei(zahl('Wie viele, Standard 20', { von: 1, bis: 200 })) },
		tun: async (e) => ({ buchungen: await zuletzt_gebucht(Math.floor(e.anzahl ?? 20)) }),
		anzeige: (r) =>
			tabelle(
				r.buchungen,
				{ Wann: (b) => zeitpunkt(b.zeitpunkt), Was: (b) => b.name, Menge: (b) => `${b.menge > 0 ? '+' : ''}${menge(b.menge, b.einheit)}`, Womit: (b) => WOMIT[b.quelle] },
				'Es ist noch nichts gebucht.'
			)
	}),
	befehl({
		name: 'vorrat.eintragen',
		beschreibung: 'Legt etwas in den Vorrat: „500 g Mehl“. Steht es am Ort schon in derselben Einheit, wird aufaddiert.',
		art: 'schreibend',
		felder: {
			eingabe: text('Menge, Einheit und Name, etwa „6 Eier“'),
			ort: frei(ORT),
			hauscode: frei(ja_nein('Dazu einen Hauscode zum Ausdrucken anlegen, für Ware ohne Strichcode'))
		},
		deckt: ['/vorrat?/hinzufuegen'],
		tun: async (e, z) => {
			const { abschnitt: _, ...r } = await vorrat_eintragen(
				{ eingabe: e.eingabe, ort: e.ort === undefined ? null : await ort_schluessel(e.ort), mit_hauscode: e.hauscode },
				person(z).id
			);
			return r;
		},
		anzeige: (r) => ({ text: `${sache(r)} ${r.menge === 1 ? 'liegt' : 'liegen'} jetzt im Vorrat.${r.hauscode ? ` Hauscode: ${r.hauscode}` : ''}`, id: r.vorrat_id ?? undefined })
	}),
	befehl({
		name: 'vorrat.buchen',
		beschreibung:
			'Räumt ein (menge > 0) oder entnimmt (menge < 0), auf eine Vorratszeile oder nach Lebensmittel. Unter null geht es nicht. Derselbe „schluessel“ zweimal bucht einmal.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		felder: {
			menge: zahl('Mit Vorzeichen: 2 räumt ein, -1 entnimmt'),
			vorrat: frei(kennung('Vorratszeile')),
			name: frei(text('Statt der Zeile: Name des Lebensmittels, wird bei Bedarf angelegt', { hoechstens: 120 })),
			einheit: frei(text('Einheit, Standard die übliche des Lebensmittels', { hoechstens: 30 })),
			ort: frei(ORT),
			haltbar_bis: frei(tag('Haltbar bis, für die eingeräumte Packung')),
			schluessel: frei(text('Eigene Kennung gegen doppeltes Buchen', { hoechstens: 120 }))
		},
		deckt: ['/vorrat?/aendern', 'POST /api/v1/vorrat/buchen'],
		tun: async (e, z) => {
			const { vorrat, ort, ...rest } = e;
			return bestand_buchen(
				{
					...rest,
					...(vorrat === undefined ? {} : { vorrat_id: await vorrat_id(vorrat) }),
					...(ort === undefined ? {} : { ort: await ort_schluessel(ort) })
				},
				z.benutzer?.id
			);
		},
		anzeige: (r) => ({
			text: `${r.menge_gebucht > 0 ? 'Eingeräumt' : 'Entnommen'}: ${menge(Math.abs(r.menge_gebucht), r.einheit)}. ${r.nachher > 0 ? `Jetzt sind ${menge(r.nachher, r.einheit)} da.` : 'Jetzt ist nichts mehr da.'}`,
			id: r.buchung_id
		})
	}),
	befehl({
		name: 'vorrat.rueckgaengig',
		beschreibung: 'Nimmt eine Buchung zurück, ohne Angabe die jüngste der letzten zehn Minuten.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		felder: { buchung_id: frei(id('Buchung aus vorrat.verlauf oder der Antwort von vorrat.buchen')) },
		deckt: ['/vorrat?/charge_zurueck', 'POST /api/v1/vorrat/rueckgaengig'],
		tun: (e) => buchung_zuruecknehmen(e.buchung_id ?? null),
		anzeige: (r) => `Zurückgenommen: ${r.menge > 0 ? 'Einräumen' : 'Entnehmen'} von ${menge(Math.abs(r.menge), r.einheit)}.`
	}),
	befehl({
		name: 'vorrat.bearbeiten',
		beschreibung: 'Ändert Mindestmenge, Ort oder Kategorie einer Vorratszeile. Was fehlt, bleibt.',
		art: 'schreibend',
		idempotent: true,
		felder: {
			vorrat: kennung('Vorratszeile'),
			mindestmenge: leerbar(zahl('Darunter schlägt Styr Nachschub vor; null heißt keine', { von: 0 })),
			ort: frei(ORT),
			kategorie: frei(auswahl('Kategorie des Lebensmittels', kategorien.map((k) => k.schluessel)))
		},
		deckt: ['/vorrat?/bearbeiten'],
		tun: async (e, z) => {
			const zeile = await vorrat_id(e.vorrat);
			await zeile_bearbeiten(
				zeile,
				{ mindestmenge: e.mindestmenge, ort: e.ort === undefined ? undefined : await ort_schluessel(e.ort), kategorie: e.kategorie },
				person(z).id
			);
			return { zeile: (await bestand_lesen()).bestand.find((b) => b.id === zeile) ?? null };
		},
		anzeige: (r) => r.zeile && tabelle([r.zeile], { ...SPALTEN, Mindestens: (b) => menge(b.mindestmenge, b.einheit) }, null)
	}),
	befehl({
		name: 'vorrat.packung_aendern',
		beschreibung: 'Ändert Menge, Datum oder Art des Datums einer Packung (vorrat.packungen). Was fehlt, bleibt.',
		art: 'schreibend',
		idempotent: true,
		felder: {
			vorrat: kennung('Vorratszeile'),
			packung_id: id('Packung aus vorrat.packungen'),
			menge: frei(zahl('Neue Menge dieser Packung; 0 entfernt sie', { von: 0 })),
			menge_vorher: frei(zahl('Die Menge, von der du ausgehst; stimmt sie nicht mehr, ändert sich nichts', { von: 0 })),
			haltbar_bis: leerbar(tag('Datum; null heißt ohne')),
			datum_art: leerbar(auswahl('mhd: mindestens haltbar bis; verbrauch: zu verbrauchen bis', ['mhd', 'verbrauch'])),
			nur_monat: frei(ja_nein('Auf der Packung steht nur der Monat'))
		},
		deckt: ['/vorrat?/charge_sichern'],
		tun: async (e, z) => {
			const zeile = await vorrat_id(e.vorrat);
			await packung_aendern(
				zeile,
				e.packung_id,
				{ menge: e.menge, menge_vorher: e.menge_vorher, haltbarBis: datum(e.haltbar_bis), datumArt: e.datum_art, nurMonat: e.nur_monat },
				person(z).id
			);
			return { vorrat_id: zeile, packungen: (await packungen_je_zeile([zeile])).get(zeile) ?? [] };
		},
		anzeige: (r) => tabelle(r.packungen, PACKUNG, 'Davon sind keine einzelnen Packungen erfasst.')
	}),
	befehl({
		name: 'vorrat.packung_entfernen',
		beschreibung: 'Entnimmt eine Packung ganz. Rückgängig mit vorrat.rueckgaengig und der „buchung_id“ aus der Antwort.',
		art: 'zerstoerend',
		felder: { vorrat: kennung('Vorratszeile'), packung_id: id('Packung aus vorrat.packungen') },
		deckt: ['/vorrat?/charge_loeschen'],
		tun: async (e, z) => ({ buchung_id: await packung_loeschen(await vorrat_id(e.vorrat), e.packung_id, person(z).id) }),
		anzeige: (r) => ({ text: 'Die Packung ist aus dem Vorrat. Zurück geht es mit: styr vorrat rueckgaengig', id: r.buchung_id ?? undefined })
	}),
	befehl({
		name: 'vorrat.entfernen',
		beschreibung: 'Löscht eine Vorratszeile samt Packungen. Rückgängig mit vorrat.wiederherstellen und „geloescht“ aus der Antwort.',
		art: 'zerstoerend',
		felder: { vorrat: kennung('Vorratszeile') },
		deckt: ['/vorrat?/entfernen'],
		tun: async (e) => {
			const geloescht = await zeile_loeschen(await vorrat_id(e.vorrat));
			if (geloescht.length === 0) throw new Fachfehler('Diese Vorratszeile gibt es nicht.', 404);
			return { geloescht };
		},
		anzeige: () => 'Aus dem Vorrat gelöscht. Mit --json gibt es, was zum Wiederherstellen nötig ist.'
	}),
	befehl({
		name: 'vorrat.wiederherstellen',
		beschreibung: 'Legt gelöschte Vorratszeilen samt Packungen wieder an.',
		art: 'schreibend',
		idempotent: true,
		felder: { zeilen: zeilen('„geloescht“ aus vorrat.entfernen, unverändert') },
		deckt: ['/vorrat?/wiederherstellen'],
		tun: async (e) => {
			const n = await zeilen_wiederherstellen(e.zeilen);
			if (n === 0) throw new Fachfehler('Das sind keine Vorratszeilen.');
			return { wiederhergestellt: n };
		},
		anzeige: (r) => `${anzahl(r.wiederhergestellt, 'Sache steht', 'Sachen stehen')} wieder im Vorrat.`
	}),
	befehl({
		name: 'vorrat.nachkaufen',
		beschreibung: 'Setzt Vorratszeilen auf die Einkaufsliste, mit der Menge bis zur doppelten Mindestmenge. Was schon draufsteht, zählt nicht.',
		art: 'schreibend',
		idempotent: true,
		felder: { vorrat: mehrere('Eine oder mehrere Vorratszeilen', kennung('Vorratszeile')) },
		deckt: ['/vorrat?/auf_die_liste', '/vorrat?/alle_auf_die_liste'],
		tun: async (e, z) => {
			const ids: string[] = [];
			for (const k of e.vorrat) ids.push(await vorrat_id(k));
			return { eingetragen: await mehrere_nachkaufen(ids, person(z).id) };
		},
		anzeige: (r) => (r.eingetragen > 0 ? `${anzahl(r.eingetragen, 'Sache steht', 'Sachen stehen')} jetzt auf der Einkaufsliste.` : 'Es steht schon alles auf der Einkaufsliste.')
	})
];
