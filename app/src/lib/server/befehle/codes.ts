/** Befehle für bekannte Strichcodes, Hauscodes und Produktfotos. */
import { menge, tabelle, anzahl } from './anzeige';
import { Bild, befehl } from './befehl';
import { bild, bild_auspacken, frei, id, text, zeilen } from './felder';
import { kennung, lebensmittel_id, ort_schluessel } from './kennung';
import { code_bearbeiten, code_entfernen, codes_lesen, codes_zuruecklegen, hauscode_erzeugen } from '../codes';
import { produkt } from '../db/schema';
import { Fachfehler } from '../fehler';
import { EIGEN_HOECHSTENS, eigenes_produktbild_setzen, produktbild_entfernen, produktbild_lesen } from '../produktbild';
import { zeilen_pruefen } from '../rueckgaengig';

const CODE = id('Code: „id“ aus codes.liste');

type Code = Awaited<ReturnType<typeof codes_lesen>>[number];
const SPALTEN = {
	Code: (c: Code) => c.code,
	Lebensmittel: (c: Code) => c.name,
	'Je Scan': (c: Code) => menge(c.menge, c.einheit),
	Produkt: (c: Code) => (c.haus ? 'Hauscode' : [c.marke, c.bezeichnung].filter(Boolean).join(' '))
};

export const befehle = [
	befehl({
		name: 'codes.liste',
		beschreibung: 'Alle bekannten Codes und wozu sie gehören. haus=true sind eigene Hauscodes zum Ausdrucken.',
		art: 'lesend',
		felder: { suche: frei(text('Nur Codes und Namen, die das enthalten')) },
		tun: async (e) => {
			const s = e.suche?.trim().toLowerCase();
			const alle = await codes_lesen();
			return { codes: s ? alle.filter((c) => `${c.code} ${c.name} ${c.bezeichnung ?? ''}`.toLowerCase().includes(s)) : alle };
		},
		anzeige: (r, e) => tabelle(r.codes, SPALTEN, e.suche ? `Kein Code mit „${e.suche}“.` : 'Styr kennt noch keine Codes.')
	}),
	befehl({
		name: 'codes.aendern',
		beschreibung: 'Ändert, was ein Scan dieses Codes bucht, und auf Wunsch, zu welchem Lebensmittel er gehört. Alte Buchungen bleiben.',
		art: 'schreibend',
		idempotent: true,
		felder: {
			code_id: CODE,
			je_scan: text('Menge je Scan, etwa „1 Dose“ oder „500 g“', { hoechstens: 60 }),
			name: frei(text('Gehört zu diesem Lebensmittel, wird bei Bedarf angelegt', { hoechstens: 80 }))
		},
		deckt: ['/vorrat?/code_aendern', '/vorrat/codes?/code_aendern'],
		tun: async (e) => {
			await code_bearbeiten(e.code_id, { je_scan: e.je_scan, name: e.name });
			return { code: (await codes_lesen()).find((c) => c.id === e.code_id) ?? null };
		},
		anzeige: (r) => r.code && tabelle([r.code], SPALTEN, null)
	}),
	befehl({
		name: 'codes.entfernen',
		beschreibung: 'Vergisst einen Code; beim nächsten Scan gilt er als unbekannt. Rückgängig mit codes.wiederherstellen (ohne Foto).',
		art: 'zerstoerend',
		felder: { code_id: CODE },
		deckt: ['/vorrat?/code_loeschen', '/vorrat/codes?/code_loeschen'],
		tun: async (e) => {
			const geloescht = await code_entfernen(e.code_id);
			if (geloescht.length === 0) throw new Fachfehler('Diesen Code gibt es nicht mehr.', 404);
			return { geloescht };
		},
		anzeige: () => 'Der Code ist vergessen. Mit --json gibt es, was zum Wiederherstellen nötig ist.'
	}),
	befehl({
		name: 'codes.wiederherstellen',
		beschreibung: 'Legt entfernte Codes wieder an.',
		art: 'schreibend',
		idempotent: true,
		felder: { zeilen: zeilen('„geloescht“ aus codes.entfernen, unverändert') },
		deckt: ['/vorrat?/code_wiederherstellen', '/vorrat/codes?/code_wiederherstellen'],
		tun: async (e) => {
			const n = await codes_zuruecklegen(zeilen_pruefen(produkt, e.zeilen));
			if (n === 0) throw new Fachfehler('Das sind keine Codes.');
			return { wiederhergestellt: n };
		},
		anzeige: (r) => `${anzahl(r.wiederhergestellt, 'Code ist', 'Codes sind')} wieder da.`
	}),
	befehl({
		name: 'codes.hauscode_anlegen',
		beschreibung: 'Legt einen Hauscode für Ware ohne Strichcode an. Gedruckt wird er in Styr unter Vorrat › Codes.',
		art: 'schreibend',
		felder: {
			lebensmittel: kennung('Lebensmittel'),
			je_scan: text('Menge je Scan, etwa „1 Brot“ oder „6 Stück“', { hoechstens: 60 }),
			ort: frei(text('Lagerort: Schlüssel oder Name', { hoechstens: 60 }))
		},
		deckt: ['/vorrat?/hauscode_neu', '/vorrat/codes?/hauscode_neu'],
		tun: async (e) => ({
			hauscode: await hauscode_erzeugen(
				await lebensmittel_id(e.lebensmittel),
				e.je_scan,
				e.ort === undefined ? null : await ort_schluessel(e.ort)
			)
		}),
		anzeige: (r) => `Der Hauscode ist ${r.hauscode}. Drucken lässt er sich in Styr unter Vorrat › Codes.`
	}),
	befehl({
		name: 'codes.foto_zeigen',
		beschreibung: 'Das Foto eines Produkts.',
		art: 'lesend',
		felder: { code_id: CODE },
		tun: async (e) => {
			const b = await produktbild_lesen(e.code_id);
			if (!b) throw new Fachfehler('Zu diesem Code gibt es kein Foto.', 404);
			return { quelle: b.quelle === 'eigen' ? 'eigen' : 'Open Food Facts (CC BY-SA)', bild: new Bild(b.typ, b.daten) };
		},
		anzeige: (r) => `Foto: ${r.quelle}. Mit --ausgabe foto.jpg landet es in einer Datei.`
	}),
	befehl({
		name: 'codes.foto_setzen',
		beschreibung: 'Setzt ein eigenes Foto für ein Produkt und ersetzt ein vorhandenes.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { code_id: CODE, bild: bild() },
		deckt: ['POST /produktbild/[id]'],
		tun: async (e) => {
			const { daten, typ } = bild_auspacken(e.bild, EIGEN_HOECHSTENS);
			return { foto: await eigenes_produktbild_setzen(e.code_id, daten, typ) };
		},
		anzeige: () => 'Das Foto ist gesetzt.'
	}),
	befehl({
		name: 'codes.foto_entfernen',
		beschreibung: 'Entfernt das Foto eines Produkts. Open Food Facts wird danach nicht noch einmal gefragt.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { code_id: CODE },
		deckt: ['DELETE /produktbild/[id]'],
		tun: async (e) => {
			await produktbild_entfernen(e.code_id);
			return { entfernt: true };
		},
		anzeige: () => 'Das Foto ist weg.'
	})
];
