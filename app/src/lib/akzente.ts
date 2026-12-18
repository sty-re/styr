/**
 * Die waehlbaren Akzentfarben. Eine Quelle fuer alles: die Auswahl in
 * den Einstellungen, die Pruefung beim Speichern und das CSS, das der
 * Seitenrahmen daraus erzeugt (`akzent_css()`).
 *
 * Jede Farbe hat vier Fassungen, weil color.md verlangt: "Make sure all
 * your app's colors work well in light, dark, and increased contrast
 * contexts." Gerechnet nach WCAG, Werte in docs/oberflaeche.md:
 *
 * - hell:   Weiss darauf und auf --flaeche-tief mindestens 6:1
 * - dunkel: auf --flaeche (#1C1C1E) mindestens 8:1, Schrift darauf #1C1C1E
 * - leise:  der Akzent darauf mindestens 5,8:1
 * - Kontrast hell / dunkel: mindestens 10:1
 *
 * `--akzent-voll` (gefuellte Flaechen, 2026-12-13) ist hell wie dunkel die
 * helle Fassung mit weisser Schrift, bei erhoehtem Kontrast die
 * jeweilige Kontrastfassung (--text-auf-voll in app.css).
 *
 * Bewusst kein Rot und kein Gruen: Das sind typische Personenfarben
 * an der Plakette und zugleich die Signalfarben fuer leer und
 * genug da. Ein gleichfarbiger Akzent wuerde beides entwerten.
 */

export type Fassung = {
	akzent: string;
	leise: string;
};

export type Akzentfarbe = {
	schluessel: string;
	name: string;
	hell: Fassung;
	dunkel: Fassung;
	kontrast_hell: string;
	kontrast_dunkel: string;
};

export const AKZENTE = [
	{
		schluessel: 'petrol',
		name: 'Petrol',
		hell: { akzent: '#0b6274', leise: '#e3f1f3' },
		dunkel: { akzent: '#6ccfdd', leise: '#12343a' },
		kontrast_hell: '#074553',
		kontrast_dunkel: '#a6e6ef'
	},
	{
		schluessel: 'blau',
		name: 'Blau',
		hell: { akzent: '#1b3fa8', leise: '#eaeefb' },
		dunkel: { akzent: '#9db4f5', leise: '#1e2a4a' },
		kontrast_hell: '#0d2a7a',
		kontrast_dunkel: '#c3d2ff'
	},
	{
		schluessel: 'indigo',
		name: 'Indigo',
		hell: { akzent: '#4b3fb8', leise: '#ecebfa' },
		dunkel: { akzent: '#b3abf7', leise: '#262247' },
		kontrast_hell: '#2f2685',
		kontrast_dunkel: '#d3ceff'
	},
	{
		schluessel: 'pflaume',
		name: 'Pflaume',
		hell: { akzent: '#6b3fa0', leise: '#f1eaf8' },
		dunkel: { akzent: '#cdaaf2', leise: '#2e2140' },
		kontrast_hell: '#4a2878',
		kontrast_dunkel: '#e2ccfa'
	},
	{
		schluessel: 'beere',
		name: 'Beere',
		hell: { akzent: '#a3286c', leise: '#f9e8f1' },
		dunkel: { akzent: '#f4a6d0', leise: '#3d1a2d' },
		kontrast_hell: '#78184f',
		kontrast_dunkel: '#fbcde5'
	},
	{
		schluessel: 'terrakotta',
		name: 'Terrakotta',
		hell: { akzent: '#9a3f1f', leise: '#f8eae4' },
		dunkel: { akzent: '#f2a787', leise: '#3d2016' },
		kontrast_hell: '#702c14',
		kontrast_dunkel: '#f9cdb9'
	},
	{
		schluessel: 'bernstein',
		name: 'Bernstein',
		hell: { akzent: '#7a5600', leise: '#f7efd9' },
		dunkel: { akzent: '#facb5e', leise: '#382b0a' },
		kontrast_hell: '#573d00',
		kontrast_dunkel: '#ffe09a'
	},
	{
		schluessel: 'graphit',
		name: 'Graphit',
		hell: { akzent: '#3a3a3c', leise: '#e5e5ea' },
		dunkel: { akzent: '#d1d1d6', leise: '#2c2c2e' },
		kontrast_hell: '#1c1c1e',
		kontrast_dunkel: '#f2f2f7'
	}
] as const satisfies readonly Akzentfarbe[];

export type Akzent = (typeof AKZENTE)[number]['schluessel'];

/**
 * Indigo, der Standard und die Farbe des App-Symbols (seit 2026-12-18,
 * vorher Petrol). Steht auch als Standard in `benutzer.akzent`.
 */
export const STANDARD_AKZENT: Akzent = 'indigo';

export function ist_akzent(wert: unknown): wert is Akzent {
	return typeof wert === 'string' && AKZENTE.some((a) => a.schluessel === wert);
}

/** Unbekanntes oder Fehlendes wird zum Standard, nie zu einem Fehler. */
export function akzent_oder_standard(wert: unknown): Akzent {
	return ist_akzent(wert) ? wert : STANDARD_AKZENT;
}

/**
 * Das CSS fuer alle Farben, gesteuert ueber `data-akzent` an `<html>`.
 *
 * `:root[data-akzent=…]` wiegt schwerer als das blanke `:root` in
 * app.css – die Bloecke hier ueberstimmen also auch dessen dunkle und
 * kontrastreiche Fassung. Deshalb stehen hier alle vier Fassungen, und
 * zwar in derselben Reihenfolge wie in app.css: hell, dunkel, Kontrast.
 */
export function akzent_css(): string {
	const sel = (a: Akzentfarbe) => `:root[data-akzent='${a.schluessel}']`;
	const hell = AKZENTE.map(
		(a) => `${sel(a)}{--akzent:${a.hell.akzent};--akzent-leise:${a.hell.leise};--akzent-voll:${a.hell.akzent}}`
	).join('');
	const dunkel = AKZENTE.map(
		(a) => `${sel(a)}{--akzent:${a.dunkel.akzent};--akzent-leise:${a.dunkel.leise}}`
	).join('');
	const kontrast_hell = AKZENTE.map((a) => `${sel(a)}{--akzent:${a.kontrast_hell};--akzent-voll:${a.kontrast_hell}}`).join('');
	const kontrast_dunkel = AKZENTE.map((a) => `${sel(a)}{--akzent:${a.kontrast_dunkel};--akzent-voll:${a.kontrast_dunkel}}`).join('');
	return (
		hell +
		`@media (prefers-color-scheme: dark){${dunkel}}` +
		`@media (prefers-contrast: more){${kontrast_hell}}` +
		`@media (prefers-contrast: more) and (prefers-color-scheme: dark){${kontrast_dunkel}}`
	);
}
