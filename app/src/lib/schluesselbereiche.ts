/** Namen der Geltungsbereiche von Schlüsseln in der Oberfläche. Die Regeln stehen in lib/server/api_schluessel.ts. */
export const BEREICHE = [
	{ schluessel: 'liste', name: 'Nur Einkaufsliste' },
	{ schluessel: 'haushalt', name: 'Haushalt (API v1)' },
	{ schluessel: 'alles', name: 'Alles, was ich darf' }
] as const;

export type ApiBereich = (typeof BEREICHE)[number]['schluessel'];

/** Den von Kvit stellt Styr beim Anklopfen selbst aus (lib/server/kvit.ts), zur Auswahl steht er nicht. */
export const bereich_name = (b: string) => (b === 'kassenbon' ? 'Nur Kassenbons' : (BEREICHE.find((x) => x.schluessel === b)?.name ?? BEREICHE[0].name));
