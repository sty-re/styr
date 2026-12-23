/** Namen der Geltungsbereiche von Schlüsseln in der Oberfläche. Die Regeln stehen in lib/server/api_schluessel.ts. */
export const BEREICHE = [
	{ schluessel: 'liste', name: 'Nur Einkaufsliste' },
	{ schluessel: 'haushalt', name: 'Haushalt (API v1)' },
	{ schluessel: 'alles', name: 'Alles, was ich darf' }
] as const;

export type ApiBereich = (typeof BEREICHE)[number]['schluessel'];

export const bereich_name = (b: string) => BEREICHE.find((x) => x.schluessel === b)?.name ?? BEREICHE[0].name;
