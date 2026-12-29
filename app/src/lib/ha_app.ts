/**
 * Was in Home Assistant einzustellen ist, wenn Styr dort als App läuft. Die Namen der
 * Optionen stehen so in styr-homeassistant (`styr/translations/de.yaml`). In einem
 * englischen Home Assistant heißen sie anders, daher bei den Konten auch der Schlüssel.
 */
const DORT = 'in Home Assistant in den Einstellungen der App Styr';
const KONTEN = '„Kontoanlage über Ingress“ (ha_ingress_registration)';
const ADRESSE = '„Öffentliche Adresse (ORIGIN, optional)“';
/** Ein leeres Feld blendet Home Assistant aus. */
const VERSTECKT = '„Nicht verwendete optionale Konfigurationsoptionen einblenden“';

/**
 * In der Seitenleiste, wenn das Konto aus Home Assistant keinen Zugang hat. Von einer
 * Einladung steht hier nichts: Ihr Link führt zur eigenen Adresse von Styr, und das
 * Konto dort öffnet die Seitenleiste nicht. Wen jemand aus dem Haushalt entfernt hat,
 * den lässt auch „all“ nicht herein.
 */
export function kein_zugang({ entfernt, lokal }: { entfernt: boolean; lokal: boolean }): { titel: string; text: string } {
	const oder = lokal ? ' Oder melde dich mit einem Konto von Styr an.' : '';
	return entfernt
		? { titel: 'Nicht mehr im Haushalt', text: `Dieses Konto wurde aus Styr entfernt. Wer noch dabei ist, kann dich unter Einstellungen › Personen zurückholen.${oder}` }
		: { titel: 'Noch kein Zugang', text: `Dein Konto aus Home Assistant ist hier nicht freigeschaltet. Das geht ${DORT} unter ${KONTEN} mit „all“.${oder}` };
}

/** Bei Personen, wenn es dort ohne ORIGIN keinen Einladungslink geben kann. */
export const EINLADUNG_HINWEIS = `Damit andere Styr in ihrer Seitenleiste öffnen können, stell ${DORT} ${KONTEN} auf „all“. Einen Einladungslink gibt es erst, wenn dort unter ${ADRESSE} eine Adresse steht.`;

/** Wo die Adresse hingehört, unter der jemand gerade nichts ändern kann. */
export const ADRESSE_EINTRAGEN = `Trag sie ${DORT} unter ${ADRESSE} ein und starte die App neu.`;

/** Für AdressHinweis.svelte. `eingestellt` ist `null`, solange die Option leer ist. */
export const falsche_adresse = (hier: string, eingestellt: string | null) =>
	(eingestellt
		? `Styr ist auf ${eingestellt} eingestellt, du hast ${hier} geöffnet. Unter dieser Adresse klappt das Anmelden nicht. Trag ${hier}`
		: `Unter ${hier} klappt das Anmelden noch nicht. Trag diese Adresse`) + ` ${DORT} unter ${ADRESSE} ein und starte die App neu.${eingestellt ? '' : ` Das Feld erscheint dort erst mit ${VERSTECKT}.`}`;

/**
 * Ohne ORIGIN kennt Styr in der Seitenleiste nur die Adresse von Home Assistant, und mit
 * der kann kein anderes Gerät etwas anfangen. `wer`: etwa „Das Abo braucht“.
 */
export const braucht_adresse = (wer: string) =>
	`${wer} die direkte Adresse von Styr. Gib ${DORT} unter „Netzwerk“ einen Port frei, trag die Adresse unter ${ADRESSE} ein und starte die App neu. Beide Felder erscheinen dort erst mit „Deaktivierte Ports einblenden“ und ${VERSTECKT}.`;
