/** Befehle für Rezepte, ihre Zutaten und Fotos. */
import { Bild, befehl, person } from './befehl';
import { bild, bild_auspacken, frei, ganzzahl, id, text } from './felder';
import { kennung, rezept_id } from './kennung';
import { Fachfehler } from '../fehler';
import { melden } from '../live';
import { ist_adresse, rezept_uebernehmen } from '../rezept_import';
import {
	REZEPTBILD_HOECHSTENS,
	rezept_anlegen,
	rezept_bearbeiten,
	rezept_lesen,
	rezept_loeschen,
	rezept_vorhanden,
	rezeptbild_entfernen,
	rezeptbild_lesen,
	rezeptbild_setzen,
	rezepte_lesen,
	zutat_entfernen,
	zutat_hinzufuegen
} from '../rezepte';
import {
	SCHRITTBILD_HOECHSTGROESSE,
	schrittbild_entfernen,
	schrittbild_lesen,
	schrittbild_speichern,
	schrittbilder_von
} from '../schrittbilder';
import { kochschritte } from '#lib/kochschritte';

const REZEPT = kennung('Rezept');
const zeigen = async (rezept: string) => ({ rezept: await rezept_lesen(rezept) });

export const befehle = [
	befehl({
		name: 'rezepte.liste',
		beschreibung: 'Alle Rezepte, mit Kochbarkeit aus dem Vorrat und wann sie zuletzt geplant waren.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: { suche: frei(text('Nur Namen, die das enthalten')) },
		spalten: ['name', 'kochbar', 'portionen', 'zuletzt_geplant', 'id'],
		tun: async (e) => {
			const s = e.suche?.trim().toLowerCase();
			const alle = await rezepte_lesen();
			return { rezepte: s ? alle.filter((r) => r.name.toLowerCase().includes(s)) : alle };
		}
	}),
	befehl({
		name: 'rezepte.zeigen',
		beschreibung: 'Ein Rezept mit Zutaten, ihrem Stand im Vorrat und der Zubereitung.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: { rezept: REZEPT },
		spalten: ['name', 'menge', 'einheit', 'status', 'id'],
		tun: async (e) => zeigen(await rezept_id(e.rezept))
	}),
	befehl({
		name: 'rezepte.anlegen',
		beschreibung: 'Legt ein leeres Rezept an. Zutaten kommen mit rezepte.zutat_hinzufuegen, die Zubereitung mit rezepte.bearbeiten.',
		art: 'schreibend',
		felder: { titel: text('Name des Rezepts', { hoechstens: 120 }) },
		deckt: ['/rezepte?/anlegen'],
		tun: async (e, z) => zeigen(await rezept_anlegen(e.titel, person(z).id))
	}),
	befehl({
		name: 'rezepte.uebernehmen',
		beschreibung: 'Übernimmt ein Rezept samt Foto von einer Webseite. Gibt es dieselbe Adresse schon, kommt das vorhandene zurück (neu=false).',
		art: 'schreibend',
		idempotent: true,
		aussenwelt: true,
		felder: { adresse: text('Adresse der Seite mit dem Rezept', { hoechstens: 2000 }) },
		deckt: ['/rezepte?/anlegen'],
		tun: async (e, z) => {
			const url = ist_adresse(e.adresse.trim());
			if (!url) throw new Fachfehler('Das ist keine Adresse einer Webseite.');
			const r = await rezept_uebernehmen(url, person(z).id);
			if (r.neu) melden('rezepte');
			return { neu: r.neu, ...(await zeigen(r.id)) };
		}
	}),
	befehl({
		name: 'rezepte.bearbeiten',
		beschreibung:
			'Ändert Name, Portionen oder Zubereitung. Was fehlt, bleibt. In der Zubereitung ist jeder Absatz ein Schritt; Schrittfotos folgen ihrem Schritt.',
		art: 'schreibend',
		idempotent: true,
		felder: {
			rezept: REZEPT,
			titel: frei(text('Neuer Name', { hoechstens: 120 })),
			portionen: frei(ganzzahl('Portionen', { von: 1, bis: 99 })),
			anleitung: frei(text('Die ganze Zubereitung; leer löscht sie', { hoechstens: 50_000, mindestens: 0 }))
		},
		deckt: ['/rezepte/[id]?/bearbeiten', '/rezepte/[id]?/zubereitung_sichern'],
		tun: async ({ rezept, ...a }) => {
			const r = await rezept_id(rezept);
			await rezept_bearbeiten(r, a);
			return zeigen(r);
		}
	}),
	befehl({
		name: 'rezepte.loeschen',
		beschreibung: 'Löscht ein Rezept samt Zutaten, Fotos und Einträgen im Essensplan. Lässt sich nicht rückgängig machen.',
		art: 'zerstoerend',
		felder: { rezept: REZEPT },
		deckt: ['/rezepte/[id]?/loeschen'],
		tun: async (e) => {
			const r = await rezept_id(e.rezept);
			await rezept_vorhanden(r);
			await rezept_loeschen(r);
			return { geloescht: true, id: r };
		}
	}),
	befehl({
		name: 'rezepte.zutat_hinzufuegen',
		beschreibung: 'Hängt eine Zutat ans Ende: „500 g Mehl“.',
		art: 'schreibend',
		felder: { rezept: REZEPT, eingabe: text('Menge, Einheit und Name') },
		spalten: ['name', 'menge', 'einheit', 'status', 'id'],
		deckt: ['/rezepte/[id]?/zutat_hinzufuegen'],
		tun: async (e) => {
			const r = await rezept_id(e.rezept);
			return { zutat_id: await zutat_hinzufuegen(r, e.eingabe), ...(await zeigen(r)) };
		}
	}),
	befehl({
		name: 'rezepte.zutat_entfernen',
		beschreibung: 'Entfernt eine Zutat (ID aus rezepte.zeigen).',
		art: 'zerstoerend',
		felder: { zutat_id: id('Zutat') },
		deckt: ['/rezepte/[id]?/zutat_entfernen'],
		tun: async (e) => {
			if (!(await zutat_entfernen(e.zutat_id))) throw new Fachfehler('Diese Zutat gibt es nicht.', 404);
			return { entfernt: true };
		}
	}),
	befehl({
		name: 'rezepte.bild_zeigen',
		beschreibung: 'Das Foto eines Rezepts.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: { rezept: REZEPT },
		tun: async (e) => {
			const b = await rezeptbild_lesen(await rezept_id(e.rezept));
			if (!b) throw new Fachfehler('Dieses Rezept hat kein Foto.', 404);
			return { bild: new Bild(b.typ, b.daten) };
		}
	}),
	befehl({
		name: 'rezepte.bild_setzen',
		beschreibung: 'Setzt das Foto eines Rezepts und ersetzt ein vorhandenes.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { rezept: REZEPT, bild: bild() },
		deckt: ['POST /rezepte/[id]/bild'],
		tun: async (e) => {
			const { daten, typ } = bild_auspacken(e.bild, REZEPTBILD_HOECHSTENS);
			await rezeptbild_setzen(await rezept_id(e.rezept), daten, typ);
			return { gesetzt: true, groesse: daten.byteLength, typ };
		}
	}),
	befehl({
		name: 'rezepte.bild_entfernen',
		beschreibung: 'Entfernt das Foto eines Rezepts.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { rezept: REZEPT },
		deckt: ['DELETE /rezepte/[id]/bild'],
		tun: async (e) => {
			await rezeptbild_entfernen(await rezept_id(e.rezept));
			return { entfernt: true };
		}
	}),
	befehl({
		name: 'rezepte.schritte',
		beschreibung: 'Die Schritte der Zubereitung mit ihrer Nummer (ab 0) und der ID des Fotos, wenn es eins gibt.',
		art: 'lesend',
		felder: { rezept: REZEPT },
		spalten: ['nr', 'text', 'bild_id'],
		tun: async (e) => {
			const { rezept } = await zeigen(await rezept_id(e.rezept));
			const bilder = new Map((await schrittbilder_von(rezept.id)).map((b) => [b.nr, b.id]));
			return { schritte: kochschritte(rezept.anleitung).map((s, nr) => ({ nr, ...s, bild_id: bilder.get(nr) ?? null })) };
		}
	}),
	befehl({
		name: 'rezepte.schrittbild_zeigen',
		beschreibung: 'Das Foto zu einem Schritt.',
		art: 'lesend',
		felder: { rezept: REZEPT, bild_id: id('Foto aus rezepte.schritte') },
		tun: async (e) => {
			const b = await schrittbild_lesen(await rezept_id(e.rezept), e.bild_id);
			if (!b) throw new Fachfehler('Dieses Foto gibt es nicht.', 404);
			return { bild: new Bild(b.typ, b.daten) };
		}
	}),
	befehl({
		name: 'rezepte.schrittbild_setzen',
		beschreibung: 'Setzt das Foto zu einem Schritt und ersetzt ein vorhandenes.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { rezept: REZEPT, nr: ganzzahl('Nummer des Schritts aus rezepte.schritte, ab 0', { von: 0, bis: 199 }), bild: bild() },
		deckt: ['POST /rezepte/[id]/schrittbild'],
		tun: async (e) => {
			const { daten, typ } = bild_auspacken(e.bild, SCHRITTBILD_HOECHSTGROESSE);
			const neu = await schrittbild_speichern(await rezept_id(e.rezept), e.nr, daten, typ);
			if (!neu) throw new Fachfehler('Diesen Schritt gibt es nicht.', 404);
			return { bild_id: neu };
		}
	}),
	befehl({
		name: 'rezepte.schrittbild_entfernen',
		beschreibung: 'Entfernt das Foto zu einem Schritt.',
		art: 'zerstoerend',
		felder: { rezept: REZEPT, bild_id: id('Foto aus rezepte.schritte') },
		deckt: ['DELETE /rezepte/[id]/schrittbild/[bild]'],
		tun: async (e) => {
			if (!(await schrittbild_entfernen(await rezept_id(e.rezept), e.bild_id))) throw new Fachfehler('Dieses Foto gibt es nicht.', 404);
			return { entfernt: true };
		}
	})
];
