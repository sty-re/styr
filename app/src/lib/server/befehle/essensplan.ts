/** Befehle für den Essensplan. */
import { portionen, tabelle, tag_text, anzahl } from './anzeige';
import { befehl } from './befehl';
import { frei, ganzzahl, id, ja_nein, leerbar, tag, text, zeilen } from './felder';
import { kennung, rezept_id } from './kennung';
import { Fachfehler } from '../fehler';
import { essensplan } from '../db/schema';
import { essen_aendern, essen_entfernen, essen_planen, essen_verschieben, essen_zuruecklegen, plan_lesen, rezept_einkaufen, zeitraum_einkaufen } from '../plan';
import { zeilen_pruefen } from '../rueckgaengig';

const EINTRAG = id('Eintrag aus essensplan.zeigen');
const PORTIONEN = ganzzahl('Für so viele, ohne Angabe wie im Rezept', { von: 1, bis: 99 });

const fuer = (n: number | null) => (n === null ? '' : `, ${portionen(n)}`);
const auf_der_liste = (n: number) => `${anzahl(n, 'fehlende Zutat steht', 'fehlende Zutaten stehen')} jetzt auf der Einkaufsliste.`;

export const befehle = [
	befehl({
		name: 'essensplan.zeigen',
		beschreibung:
			'Was an welchem Tag geplant ist, und was dafür im Vorrat fehlt. Standard heute und sechs weitere Tage, höchstens 90.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: { von: frei(tag('Erster Tag')), bis: frei(tag('Letzter Tag')) },
		tun: (e) => plan_lesen(e.von, e.bis),
		anzeige: (r) => {
			const fehlt = r.bedarf.filter((b) => (b.zustand === 'fehlt' || b.zustand === 'knapp') && !b.steht_auf_der_liste);
			return [
				tabelle(r.eintraege, { Tag: (x) => tag_text(x.datum), Essen: (x) => x.name, Für: (x) => x.portionen && portionen(x.portionen) }, 'In diesen Tagen ist nichts geplant.'),
				fehlt.length > 0 && `Dafür fehlt noch: ${fehlt.map((b) => b.name).join(', ')}.`
			];
		}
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
			portionen: frei(PORTIONEN),
			fehlendes_auf_die_liste: frei(ja_nein('Fehlende Zutaten gleich auf die Einkaufsliste setzen'))
		},
		deckt: ['/essen?/planen', '/rezepte/[id]?/planen', 'POST /api/v1/essensplan'],
		tun: async (e, z) => {
			const rezept = e.rezept === undefined ? null : await rezept_id(e.rezept);
			const eintrag = await essen_planen({ datum: e.datum, rezept_id: rezept, freitext: e.freitext, portionen: e.portionen }, z.benutzer?.id);
			const eingetragen = rezept && e.fehlendes_auf_die_liste ? await rezept_einkaufen(rezept, z.benutzer?.id, e.portionen) : 0;
			return { eintrag, eingetragen };
		},
		anzeige: (r) => [{ text: `${r.eintrag.name} ist für ${tag_text(r.eintrag.datum)} geplant${fuer(r.eintrag.portionen)}.`, id: r.eintrag.id }, r.eingetragen > 0 && auf_der_liste(r.eingetragen)]
	}),
	befehl({
		name: 'essensplan.aendern',
		beschreibung: 'Legt ein geplantes Essen auf einen anderen Tag, tauscht Rezept und Text oder ändert, für wie viele. Die Mengen im Bedarf rechnen mit.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		idempotent: true,
		felder: {
			id: EINTRAG,
			datum: frei(tag('Neuer Tag')),
			rezept: frei(kennung('Neues Rezept')),
			freitext: frei(text('Neuer Text statt eines Rezepts', { hoechstens: 120 })),
			portionen: leerbar(ganzzahl('Für so viele; null: wie im Rezept', { von: 1, bis: 99 }))
		},
		deckt: ['/essen?/portionen', 'PATCH /api/v1/essensplan/[id]'],
		tun: async (e) => ({
			eintrag: await essen_aendern(e.id, {
				...(e.datum === undefined ? {} : { datum: e.datum }),
				...(e.rezept === undefined ? {} : { rezept_id: await rezept_id(e.rezept) }),
				...(e.freitext === undefined ? {} : { freitext: e.freitext }),
				...(e.portionen === undefined ? {} : { portionen: e.portionen })
			})
		}),
		anzeige: (r) => ({ text: `${r.eintrag.name} ist jetzt für ${tag_text(r.eintrag.datum)} geplant${fuer(r.eintrag.portionen)}.`, id: r.eintrag.id })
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
		},
		anzeige: (_r, e) => `Das Essen ist ${anzahl(Math.abs(e.um), 'Tag', 'Tage')} ${e.um < 0 ? 'früher' : 'später'} geplant.`
	}),
	befehl({
		name: 'essensplan.entfernen',
		beschreibung: 'Nimmt ein Essen aus dem Plan. Das Rezept bleibt.',
		geltungsbereich: 'haushalt',
		art: 'zerstoerend',
		felder: { id: EINTRAG },
		deckt: ['/essen?/entfernen', 'DELETE /api/v1/essensplan/[id]'],
		tun: async (e) => {
			const weg = await essen_entfernen(e.id);
			if (!weg) throw new Fachfehler('Diesen Eintrag gibt es nicht.', 404);
			return { entfernt: true, geloescht: [weg] };
		},
		anzeige: () => 'Das Essen ist aus dem Plan.'
	}),
	befehl({
		name: 'essensplan.wiederherstellen',
		beschreibung: 'Setzt herausgenommene Essen wieder auf den Plan, an ihren Tag und mit ihren Portionen.',
		art: 'schreibend',
		idempotent: true,
		felder: { zeilen: zeilen('„geloescht“ aus essensplan.entfernen, unverändert') },
		deckt: ['/essen?/wiederherstellen'],
		tun: async (e) => {
			const n = await essen_zuruecklegen(zeilen_pruefen(essensplan, e.zeilen));
			if (n === 0) throw new Fachfehler('Das sind keine Einträge aus dem Essensplan.');
			return { wiederhergestellt: n };
		},
		anzeige: (r) => `${anzahl(r.wiederhergestellt, 'Essen steht', 'Essen stehen')} wieder auf dem Plan.`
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
			rezept: frei(kennung('Nur für dieses Rezept, ohne Plan')),
			portionen: frei(ganzzahl('Nur mit „rezept“: für so viele', { von: 1, bis: 99 }))
		},
		deckt: ['/essen?/auf_die_liste', '/rezepte/[id]?/einkaufen', 'POST /api/v1/essensplan/auf-die-liste'],
		tun: async (e, z) => ({
			eingetragen:
				e.rezept === undefined
					? await zeitraum_einkaufen(e.von ?? null, e.bis ?? null, z.benutzer?.id)
					: await rezept_einkaufen(await rezept_id(e.rezept), z.benutzer?.id, e.portionen)
		}),
		anzeige: (r) => (r.eingetragen > 0 ? auf_der_liste(r.eingetragen) : 'Es fehlt nichts, was nicht schon auf der Einkaufsliste steht.')
	})
];
