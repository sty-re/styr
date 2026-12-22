/** Befehle für den Essensplan. */
import { befehl } from './befehl';
import { frei, ganzzahl, id, ja_nein, tag, text } from './felder';
import { kennung, rezept_id } from './kennung';
import { Fachfehler } from '../fehler';
import { essen_aendern, essen_entfernen, essen_planen, essen_verschieben, plan_lesen, rezept_einkaufen, zeitraum_einkaufen } from '../plan';

const EINTRAG = id('Eintrag aus essensplan.zeigen');
const SPALTEN = ['datum', 'name', 'rezept_id', 'id'];

export const befehle = [
	befehl({
		name: 'essensplan.zeigen',
		beschreibung:
			'Was an welchem Tag geplant ist, und was dafür im Vorrat fehlt. Standard heute und sechs weitere Tage, höchstens 90.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: { von: frei(tag('Erster Tag')), bis: frei(tag('Letzter Tag')) },
		spalten: SPALTEN,
		tun: (e) => plan_lesen(e.von, e.bis)
	}),
	befehl({
		name: 'essensplan.planen',
		beschreibung: 'Plant ein Rezept oder freien Text („Reste“) für einen Tag, auf Wunsch mit den fehlenden Zutaten auf der Einkaufsliste.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		felder: {
			datum: tag('Tag'),
			rezept: frei(kennung('Rezept')),
			freitext: frei(text('Statt eines Rezepts', { hoechstens: 120 })),
			fehlendes_auf_die_liste: frei(ja_nein('Fehlende Zutaten gleich auf die Einkaufsliste setzen'))
		},
		spalten: SPALTEN,
		deckt: ['/essen?/planen', '/rezepte/[id]?/planen', 'POST /api/v1/essensplan'],
		tun: async (e, z) => {
			const rezept = e.rezept === undefined ? null : await rezept_id(e.rezept);
			const eintrag = await essen_planen({ datum: e.datum, rezept_id: rezept, freitext: e.freitext }, z.benutzer?.id);
			const eingetragen = rezept && e.fehlendes_auf_die_liste ? await rezept_einkaufen(rezept, z.benutzer?.id) : 0;
			return { eintrag, eingetragen };
		}
	}),
	befehl({
		name: 'essensplan.aendern',
		beschreibung: 'Legt ein geplantes Essen auf einen anderen Tag oder tauscht Rezept und Text.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		idempotent: true,
		felder: {
			id: EINTRAG,
			datum: frei(tag('Neuer Tag')),
			rezept: frei(kennung('Neues Rezept')),
			freitext: frei(text('Neuer Text statt eines Rezepts', { hoechstens: 120 }))
		},
		spalten: SPALTEN,
		deckt: ['PATCH /api/v1/essensplan/[id]'],
		tun: async (e) => ({
			eintrag: await essen_aendern(e.id, {
				...(e.datum === undefined ? {} : { datum: e.datum }),
				...(e.rezept === undefined ? {} : { rezept_id: await rezept_id(e.rezept) }),
				...(e.freitext === undefined ? {} : { freitext: e.freitext })
			})
		})
	}),
	befehl({
		name: 'essensplan.verschieben',
		beschreibung: 'Verschiebt ein geplantes Essen um Tage: 1 später, -1 früher.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		felder: { id: EINTRAG, um: ganzzahl('Tage', { von: -90, bis: 90 }) },
		deckt: ['/essen?/verschieben'],
		tun: async (e) => {
			await essen_verschieben(e.id, e.um);
			return { verschoben: true };
		}
	}),
	befehl({
		name: 'essensplan.entfernen',
		beschreibung: 'Nimmt ein Essen aus dem Plan. Das Rezept bleibt.',
		geltungsbereich: 'haushalt',
		art: 'zerstoerend',
		felder: { id: EINTRAG },
		deckt: ['/essen?/entfernen', 'DELETE /api/v1/essensplan/[id]'],
		tun: async (e) => {
			if (!(await essen_entfernen(e.id))) throw new Fachfehler('Diesen Eintrag gibt es nicht.', 404);
			return { entfernt: true };
		}
	}),
	befehl({
		name: 'essensplan.auf_die_liste',
		beschreibung:
			'Setzt auf die Einkaufsliste, was für die geplanten Tage fehlt, oder für ein einzelnes Rezept. Was schon draufsteht, kommt nicht doppelt.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		idempotent: true,
		felder: {
			von: frei(tag('Erster Tag, Standard heute')),
			bis: frei(tag('Letzter Tag, Standard sechs Tage danach')),
			rezept: frei(kennung('Nur für dieses Rezept, ohne Plan'))
		},
		deckt: ['/essen?/auf_die_liste', '/rezepte/[id]?/einkaufen', 'POST /api/v1/essensplan/auf-die-liste'],
		tun: async (e, z) => ({
			eingetragen:
				e.rezept === undefined
					? await zeitraum_einkaufen(e.von ?? null, e.bis ?? null, z.benutzer?.id)
					: await rezept_einkaufen(await rezept_id(e.rezept), z.benutzer?.id)
		})
	})
];
