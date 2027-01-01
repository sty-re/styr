/** Die Reihenfolge gilt auch beim Vergleich mit einem noch offenen Formular. */
export const STANDARD = {
	liste: false, liste_aendern: false,
	vorrat: false, vorrat_aendern: false,
	essen: false, essen_aendern: false,
	kochen: false
};
export type Freigaben = typeof STANDARD;
export const BEREICHE = ['liste', 'vorrat', 'essen'] as const;
export const FELDER = Object.keys(STANDARD) as (keyof Freigaben)[];
export const stand = (f: Freigaben | null) => f === null ? 'voll' : FELDER.filter((k) => f[k]).join(',');

export function auswahl(d: FormData): Freigaben {
	const f = { ...STANDARD, kochen: d.get('kochen') === 'on' };
	for (const k of BEREICHE) {
		f[k] = d.get(k) === 'on';
		const aendern = `${k}_aendern` as const;
		f[aendern] = f[k] && d.get(aendern) === 'on';
	}
	return f;
}
