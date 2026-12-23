/** Überblick über den Tag und die Instanz. */
import { aufzaehlen, sache, tabelle, tag_text, anzahl } from './anzeige';
import { befehl, person } from './befehl';
import { frei, ganzzahl } from './felder';
import { instanz_info } from '../haushalt';
import { pflege_heute } from '../pflege';
import { MAX_ABLAUF_TAGE, tagesueberblick } from '../tagesueberblick';

export const befehle = [
	befehl({
		name: 'heute.zeigen',
		beschreibung:
			'Der Tag auf einen Blick: Essen, was dafür fehlt, offene Liste, Nachschub, was bald abläuft, die nächsten Tage und was gerade gekocht wird.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: { tage: frei(ganzzahl('So viele Tage voraus für „ablaufend“, Standard 7', { von: 0, bis: MAX_ABLAUF_TAGE })) },
		tun: (e) => tagesueberblick(e.tage),
		anzeige: (r) => [
			r.essen_heute.length > 0 ? `Heute gibt es ${aufzaehlen(r.essen_heute.map((e) => e.name))}.` : 'Für heute ist nichts geplant.',
			r.fehlt_fuer_heute.length > 0 && `Dafür fehlt: ${r.fehlt_fuer_heute.map((f) => `${sache(f)}${f.auf_der_liste ? ' (steht auf der Liste)' : ''}`).join(', ')}.`,
			...r.kochen.map((k) => `${k.namen.length > 0 ? aufzaehlen(k.namen) : 'Die Waage'}: kocht gerade ${k.titel}, Schritt ${k.schritt} von ${k.schritte}.`),
			r.liste_offen_anzahl > 0
				? `Auf der Einkaufsliste ${r.liste_offen_anzahl === 1 ? 'steht' : 'stehen'} ${anzahl(r.liste_offen_anzahl, 'Posten', 'Posten')}: ${r.liste_offen.join(', ')}.`
				: 'Die Einkaufsliste ist leer.',
			r.vorrat_nachschub_anzahl > 0 && `Nachschub braucht: ${r.vorrat_nachschub.join(', ')}.`,
			r.vorrat_eingang_anzahl > 0 && `${anzahl(r.vorrat_eingang_anzahl, 'Code wartet', 'Codes warten')} auf das Zuordnen.`,
			r.bald_dran.length > 0 && `Bald wieder dran: ${r.bald_dran.join(', ')}.`,
			tabelle(r.ablaufend, { 'Läuft ab': (a) => sache(a), Am: (a) => (a.tage_bis < 0 ? `seit ${anzahl(-a.tage_bis, 'Tag', 'Tagen')} über` : tag_text(a.haltbar_bis)), Ort: (a) => a.ort_name }, null, (a) => a.vorrat_id),
			tabelle(r.woche.filter((w) => w.essen.length > 0), { Danach: (w) => tag_text(w.datum), Essen: (w) => w.essen.join(', ') }, null)
		]
	}),
	befehl({
		name: 'heute.pflege',
		beschreibung: 'Was an Haus und Technik zu pflegen ist, aus dem verbundenen Pleje. null ohne Verbindung.',
		art: 'lesend',
		aussenwelt: true,
		felder: {},
		tun: async (_e, z) => {
			person(z);
			return { pflege: await pflege_heute() };
		},
		anzeige: ({ pflege: p }) =>
			p === null
				? 'Styr ist nicht mit Pleje verbunden, oder es antwortet gerade nicht.'
				: p.namen.length === 0
					? 'An Haus und Technik steht nichts an.'
					: `${p.ueberfaellig > 0 ? `${p.ueberfaellig} davon überfällig. ` : ''}Zu tun: ${p.namen.join(', ')}.`
	}),
	befehl({
		name: 'styr.info',
		beschreibung: 'Version, Haushaltsname, Adresse und eingeschaltete Dienste dieser Instanz.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: {},
		tun: () => instanz_info(),
		anzeige: (r) => [
			`Styr ${r.version}${r.haushalt_name ? ` von ${r.haushalt_name}` : ''}${r.link ? `, ${r.link}` : ''}`,
			`Eingeschaltet: ${
				[
					r.funktionen.web_push && 'Mitteilungen',
					r.funktionen.ha_spiegelung && 'Home Assistant',
					r.funktionen.metriken && 'Metriken',
					r.funktionen.open_food_facts && 'Open Food Facts',
					r.funktionen.rezepte_lesen && 'Rezepte von Fotos lesen',
					r.funktionen.sprache && 'Gesprochenes aufschreiben',
					r.funktionen.oidc && 'Anmeldung über einen Anbieter'
				]
					.filter(Boolean)
					.join(', ') || 'keine freiwilligen Dienste'
			}.`
		]
	})
];
