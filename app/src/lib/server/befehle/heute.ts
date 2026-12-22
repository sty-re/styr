/** Überblick über den Tag und die Instanz. */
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
		tun: (e) => tagesueberblick(e.tage)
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
		}
	}),
	befehl({
		name: 'styr.info',
		beschreibung: 'Version, Haushaltsname, Adresse und eingeschaltete Dienste dieser Instanz.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: {},
		tun: () => instanz_info()
	})
];
