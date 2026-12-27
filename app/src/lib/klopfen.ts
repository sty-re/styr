/** Was Styr beim Anklopfen über die andere App sagt (lib/server/klopfen.ts, components/Klopft.svelte). Vink klopft hier nicht: Es spricht mit Pleje, nicht mit Styr. */
export type Partner = 'pleje';
/** Am Fenster, wenn hier jemand „Erlauben“ getippt hat. Stehen im Einstellungsblatt gerade die Verbindungen, holen sie sich den neuen Stand. */
export const ERLAUBT = 'styr:erlaubt';
export const TEXTE: Record<Partner, { /** Was der Schlüssel erlaubt, den die App hier bekommt. */ hier: string; /** Und der, den Styr dort bekommt. */ dort: string; danach: string }> = {
	pleje: {
		hier: 'Vorrat, Einkaufsliste und Essensplan sehen und ändern, Rezepte lesen',
		dort: 'Aufgaben, Batterien und Material sehen und ändern',
		danach: 'Auf „Heute“ steht ab jetzt, was zu pflegen ist, und Pleje kennt den Vorrat an Batterien.'
	}
};
