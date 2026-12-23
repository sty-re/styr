/** Befehle fürs Scannen und den Eingang. Ein Scan hier zählt wie einer mit der Kamera im Vorrat. */
import { bloecke, menge, tabelle, anzahl, zeitpunkt, type Anzeige } from './anzeige';
import { befehl, person, type Zugriff } from './befehl';
import { auswahl, frei, ganzzahl, id, ja_nein, text, zeilen } from './felder';
import { kennung, lebensmittel_id, ort_schluessel } from './kennung';
import { scanEingang } from '../db/schema';
import { Fachfehler } from '../fehler';
import { zeilen_pruefen } from '../rueckgaengig';
import {
	eingang_verwerfen,
	eingang_zuruecklegen,
	falsches_produkt,
	produkt_lesen,
	scan_anzahl_setzen,
	scan_zuruecknehmen,
	scannen,
	schluessel_lesen,
	spaeter_zuordnen,
	zuordnen_und_buchen,
	type Scanner
} from '../scannen';
import { eingang_lesen, eingang_zuordnen, je_scan_lesen, type BuchungAnzeige, type ProduktAnzeige, type ScanErgebnis, type Zuordnung } from '../station';

const PRODUKT = id('Code: „id“ des Produkts aus scan.buchen, scan.eingang oder codes.liste');
const RICHTUNG = auswahl('ein: einräumen, aus: entnehmen, auto: ein, wenn es frisch gekauft ist, sonst aus', ['auto', 'ein', 'aus']);
const FAKTOR = ganzzahl('Wie oft der Scan zählt', { von: 1, bis: 99 });
const SCHLUESSEL = text('Eigene Kennung gegen doppeltes Buchen, 8 bis 64 Buchstaben, Ziffern, - oder _', { hoechstens: 64 });
const GS1 = text('Voller GS1-Text mit Datum, Los oder Gewicht, wenn der Code einer ist', { hoechstens: 500 });
const ZUORDNUNG = {
	produkt_id: PRODUKT,
	je_scan: text('Was ein Scan bucht, etwa „1 Dose“ oder „500 g“', { hoechstens: 60 }),
	lebensmittel: frei(kennung('Vorhandenes Lebensmittel')),
	neuer_name: frei(text('Statt eines vorhandenen: neues Lebensmittel mit diesem Namen', { hoechstens: 80 })),
	ort: frei(text('Lagerort: Schlüssel oder Name', { hoechstens: 60 }))
};

const kamera = (z: Zugriff): Scanner => ({ benutzerId: person(z).id, geraet: 'kamera' });
function schluessel(roh: string | undefined): string {
	if (roh === undefined) return crypto.randomUUID();
	const s = schluessel_lesen(roh);
	if (!s) throw new Fachfehler('„schluessel“ braucht 8 bis 64 Buchstaben, Ziffern, - oder _.');
	return s;
}
const zuordnung = async (e: {
	produkt_id: string;
	je_scan: string;
	lebensmittel?: string;
	neuer_name?: string;
	ort?: string;
}): Promise<Zuordnung> => ({
	produktId: e.produkt_id,
	lebensmittelId: e.lebensmittel === undefined ? null : await lebensmittel_id(e.lebensmittel),
	neuerName: e.neuer_name ?? '',
	...je_scan_lesen(e.je_scan),
	ort: e.ort === undefined ? null : await ort_schluessel(e.ort)
});

const buchung_text = (b: BuchungAnzeige) => ({
	text: `${b.richtung === 'ein' ? 'Eingeräumt' : 'Entnommen'}: ${menge(Math.abs(b.menge), b.einheit)} ${b.name}. ${b.jetzt > 0 ? `Jetzt sind ${menge(b.jetzt, b.einheit)} da.` : 'Jetzt ist nichts mehr da.'}`,
	id: b.id
});
const produkt_text = (p: ProduktAnzeige): Anzeige => [
	{ text: `Code ${p.code}: ${[p.marke, p.bezeichnung].filter(Boolean).join(' ') || 'noch ohne Namen'}`, id: p.id },
	`Vorschlag: je Scan ${menge(p.menge, p.einheit)}${p.neuerName ? `, neues Lebensmittel „${p.neuerName}“` : ''}.`,
	p.vorschlaege.length > 0 && `Oder eins davon: ${p.vorschlaege.map((v) => v.name).join(', ')}.`
];
function scan_text(r: ScanErgebnis): Anzeige {
	if (r.art === 'gebucht') return [buchung_text(r.buchung), r.aufDieListe && 'Es wird knapp und steht jetzt auf der Einkaufsliste.'];
	if (r.art === 'leer') return `Von ${r.name} ist laut Styr nichts mehr da.`;
	if (r.art === 'schon_eingeraeumt') return `${r.name} ist schon eingeräumt.`;
	if (r.art === 'schon_da') return `Diese Packung ${r.name} liegt schon im Vorrat.`;
	if (r.art === 'eingang') return `Der Code ${r.code} wartet im Eingang.`;
	return ['Diesen Code kennt Styr noch nicht. Zuordnen mit: styr scan zuordnen', ...bloecke(produkt_text(r.produkt))];
}

export const befehle = [
	befehl({
		name: 'scan.buchen',
		beschreibung:
			'Verarbeitet einen Strichcode wie die Kamera im Vorrat: bucht ein oder aus. Ist der Code unbekannt (art=unbekannt), ordnet scan.zuordnen ihn zu.',
		art: 'schreibend',
		// Unbekannte Codes schlägt Styr bei Open Food Facts nach, wenn das eingeschaltet ist.
		aussenwelt: true,
		felder: {
			code: text('EAN/GTIN oder Hauscode (STRH0001)', { hoechstens: 100 }),
			richtung: frei(RICHTUNG),
			faktor: frei(FAKTOR),
			gs1: frei(GS1),
			schluessel: frei(SCHLUESSEL)
		},
		deckt: ['/vorrat/station?/scan'],
		tun: async (e, z) => ({
			ergebnis: await scannen(e.code, { schluessel: schluessel(e.schluessel), richtung: e.richtung, faktor: e.faktor, gs1: e.gs1 }, kamera(z))
		}),
		anzeige: (r) => scan_text(r.ergebnis)
	}),
	befehl({
		name: 'scan.zuordnen',
		beschreibung: 'Merkt sich, was ein Code ist, und bucht auf Wunsch gleich den Scan dazu.',
		art: 'schreibend',
		felder: {
			...ZUORDNUNG,
			buchen: frei(ja_nein('Den Scan danach auch buchen')),
			richtung: frei(RICHTUNG),
			faktor: frei(FAKTOR),
			gs1: frei(GS1),
			schluessel: frei(SCHLUESSEL)
		},
		deckt: ['/vorrat/station?/zuordnen'],
		tun: async (e, z) => ({
			zugeordnet: true,
			ergebnis: await zuordnen_und_buchen(
				await zuordnung(e),
				e.buchen ? { schluessel: schluessel(e.schluessel), richtung: e.richtung, faktor: e.faktor, gs1: e.gs1 } : null,
				kamera(z)
			)
		}),
		anzeige: (r) => ['Der Code ist zugeordnet.', ...bloecke(r.ergebnis && scan_text(r.ergebnis))]
	}),
	befehl({
		name: 'scan.spaeter',
		beschreibung: 'Legt einen unbekannten Scan in den Eingang, um ihn später zuzuordnen.',
		art: 'schreibend',
		felder: { produkt_id: PRODUKT, richtung: frei(RICHTUNG), faktor: frei(FAKTOR), schluessel: frei(SCHLUESSEL) },
		deckt: ['/vorrat/station?/spaeter'],
		tun: async (e, z) => {
			await produkt_lesen(e.produkt_id);
			await spaeter_zuordnen(e.produkt_id, { schluessel: schluessel(e.schluessel), richtung: e.richtung, faktor: e.faktor }, kamera(z));
			return { im_eingang: true };
		},
		anzeige: () => 'Der Code wartet jetzt im Eingang.'
	}),
	befehl({
		name: 'scan.anzahl',
		beschreibung: 'Korrigiert, wie oft ein gebuchter Scan zählt.',
		art: 'schreibend',
		idempotent: true,
		felder: { buchung_id: id('Buchung aus scan.buchen oder vorrat.verlauf'), anzahl: ganzzahl('Scans', { von: 1, bis: 999 }) },
		deckt: ['/vorrat/station?/anzahl'],
		tun: async (e) => ({ buchung: await scan_anzahl_setzen(e.buchung_id, e.anzahl) }),
		anzeige: (r) => buchung_text(r.buchung)
	}),
	befehl({
		name: 'scan.rueckgaengig',
		beschreibung: 'Nimmt einen Scan zurück, ohne Angabe den letzten einer Scanstation aus den letzten zehn Minuten.',
		art: 'schreibend',
		felder: { buchung_id: frei(id('Buchung')) },
		deckt: ['/vorrat/station?/rueckgaengig'],
		tun: async (e) => ({ buchung: await scan_zuruecknehmen(e.buchung_id ?? null) }),
		anzeige: (r) => `Zurückgenommen: ${menge(Math.abs(r.buchung.menge), r.buchung.einheit)} ${r.buchung.name}.`
	}),
	befehl({
		name: 'scan.falsches_produkt',
		beschreibung: 'Nimmt die Buchung zurück und liefert den Code, um ihn mit scan.zuordnen neu zuzuordnen.',
		art: 'schreibend',
		felder: { buchung_id: id('Buchung') },
		deckt: ['/vorrat/station?/falsch'],
		tun: (e) => falsches_produkt(e.buchung_id),
		anzeige: (r) => [{ text: `Die Buchung ist zurück. Der Code ${r.produkt.code} lässt sich neu zuordnen mit: styr scan zuordnen`, id: r.produkt.id }]
	}),
	befehl({
		name: 'scan.eingang',
		beschreibung: 'Codes, die auf das Zuordnen warten.',
		art: 'lesend',
		felder: {},
		tun: async () => ({ eingang: await eingang_lesen() }),
		anzeige: (r) => tabelle(r.eingang, { Code: (e) => e.code, Produkt: (e) => [e.marke, e.bezeichnung].filter(Boolean).join(' '), Scans: (e) => e.scans, Zuletzt: (e) => zeitpunkt(e.zuletzt) }, 'Es wartet kein Code auf das Zuordnen.', (e) => e.produktId)
	}),
	befehl({
		name: 'scan.eingang_zeigen',
		beschreibung: 'Ein wartender Code mit Vorschlägen zum Zuordnen. Fehlt der Name, fragt Styr Open Food Facts, wenn das eingeschaltet ist.',
		// Speichert, was Open Food Facts antwortet, deshalb nicht `lesend`.
		art: 'schreibend',
		idempotent: true,
		aussenwelt: true,
		felder: { produkt_id: PRODUKT },
		deckt: ['/vorrat?/eingang_oeffnen'],
		tun: async (e) => ({ produkt: await produkt_lesen(e.produkt_id, true) }),
		anzeige: (r) => produkt_text(r.produkt)
	}),
	befehl({
		name: 'scan.eingang_zuordnen',
		beschreibung: 'Ordnet einen wartenden Code zu und bucht nach, was beim Einräumen gescannt wurde.',
		art: 'schreibend',
		felder: ZUORDNUNG,
		deckt: ['/vorrat?/eingang_zuordnen'],
		tun: async (e, z) => ({ gebucht: await eingang_zuordnen(await zuordnung(e), person(z).id) }),
		anzeige: (r) => `Der Code ist zugeordnet${r.gebucht > 0 ? `, ${anzahl(r.gebucht, 'Scan ist', 'Scans sind')} nachgebucht` : ''}.`
	}),
	befehl({
		name: 'scan.eingang_verwerfen',
		beschreibung: 'Verwirft die wartenden Scans eines Codes. Rückgängig mit scan.eingang_wiederherstellen.',
		art: 'zerstoerend',
		felder: { produkt_id: PRODUKT },
		deckt: ['/vorrat?/eingang_verwerfen'],
		tun: async (e) => ({ geloescht: await eingang_verwerfen(e.produkt_id) }),
		anzeige: (r) => `${anzahl(r.geloescht.length, 'Scan ist', 'Scans sind')} verworfen. Mit --json gibt es, was zum Wiederherstellen nötig ist.`
	}),
	befehl({
		name: 'scan.eingang_wiederherstellen',
		beschreibung: 'Legt verworfene Scans wieder in den Eingang.',
		art: 'schreibend',
		idempotent: true,
		felder: { zeilen: zeilen('„geloescht“ aus scan.eingang_verwerfen, unverändert') },
		deckt: ['/vorrat?/eingang_wiederherstellen'],
		tun: async (e) => {
			const n = await eingang_zuruecklegen(zeilen_pruefen(scanEingang, e.zeilen));
			if (n === 0) throw new Fachfehler('Das sind keine Scans.');
			return { wiederhergestellt: n };
		},
		anzeige: (r) => `${anzahl(r.wiederhergestellt, 'Scan liegt', 'Scans liegen')} wieder im Eingang.`
	})
];
