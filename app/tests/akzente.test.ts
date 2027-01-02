import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer } from '#lib/server/db/schema';
import {
	AKZENTE,
	STANDARD_AKZENT,
	akzent_css,
	akzent_oder_standard,
	ist_akzent
} from '#lib/akzente';
import { actions } from '../src/routes/einstellungen/+page.server';
import { leeren } from './hilfe';

// Die Einstellungsseite liest den VAPID-Schlüssel und fragt den Push-
// Versand – im Test gibt es diese SvelteKit-Module nicht, und für die
// Farbe spielen sie keine Rolle.
vi.mock('$app/env/public', () => ({ VAPID_PUBLIC_KEY: undefined, STATIONEN: 'an', WAAGEN: 'an' }));
vi.mock('#lib/server/push', () => ({ push_bereit: () => false }));

beforeEach(leeren);

/** Kontrast nach WCAG 2, wie in docs/oberflaeche.md gerechnet. */
function kontrast(a: string, b: string) {
	const leuchtdichte = (hex: string) => {
		const [r, g, bl] = [1, 3, 5].map((i) => {
			const c = parseInt(hex.slice(i, i + 2), 16) / 255;
			return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
	};
	const [hell, dunkel] = [leuchtdichte(a), leuchtdichte(b)].sort((x, y) => y - x);
	return (hell + 0.05) / (dunkel + 0.05);
}

describe('Akzentfarben', () => {
	it('sind acht, eindeutig, mit Petrol als Standard', () => {
		expect(AKZENTE).toHaveLength(8);
		expect(new Set(AKZENTE.map((a) => a.schluessel)).size).toBe(8);
		expect(STANDARD_AKZENT).toBe('petrol');
	});

	it.each(AKZENTE)('$name hält die Kontraste in allen Fassungen', (a) => {
		// Hell: Weiß als Schrift darauf, Akzent als Schrift auf beiden Flächen.
		expect(kontrast(a.hell.akzent, '#ffffff')).toBeGreaterThanOrEqual(6);
		expect(kontrast(a.hell.akzent, '#f2f2f7')).toBeGreaterThanOrEqual(5.5);
		expect(kontrast(a.hell.akzent, a.hell.leise)).toBeGreaterThanOrEqual(5.5);
		// Dunkel: Akzent auf den Flächen, dunkle Schrift (--text-auf-akzent) darauf.
		expect(kontrast(a.dunkel.akzent, '#1c1c1e')).toBeGreaterThanOrEqual(8);
		expect(kontrast(a.dunkel.akzent, '#2c2c2e')).toBeGreaterThanOrEqual(6.5);
		expect(kontrast(a.dunkel.akzent, a.dunkel.leise)).toBeGreaterThanOrEqual(6.5);
		// Getönte Flächen (Essen heute): die Signale bleiben darauf lesbar.
		for (const signal of ['#a14d00', '#17541f']) expect(kontrast(signal, a.hell.leise)).toBeGreaterThanOrEqual(4.5);
		for (const signal of ['#ffb340', '#6fd97e']) expect(kontrast(signal, a.dunkel.leise)).toBeGreaterThanOrEqual(4.5);
		// Erhöhter Kontrast.
		expect(kontrast(a.kontrast_hell, '#ffffff')).toBeGreaterThanOrEqual(10);
		expect(kontrast(a.kontrast_dunkel, '#1c1c1e')).toBeGreaterThanOrEqual(10);
	});

	it('nimmt nur bekannte Schlüssel an und fällt sonst auf Petrol zurück', () => {
		expect(ist_akzent('beere')).toBe(true);
		expect(ist_akzent('rot')).toBe(false);
		expect(ist_akzent('#ff0000')).toBe(false);
		expect(akzent_oder_standard(undefined)).toBe('petrol');
		expect(akzent_oder_standard("petrol'}body{display:none")).toBe('petrol');
	});

	it('erzeugt für jede Farbe hell, dunkel und Kontrast', () => {
		const css = akzent_css();
		for (const a of AKZENTE) {
			expect(css).toContain(a.hell.akzent);
			expect(css).toContain(a.dunkel.akzent);
			expect(css).toContain(a.kontrast_hell);
			expect(css).toContain(a.kontrast_dunkel);
		}
		// Gefüllte Flächen: im Dunkeln bleibt die gesättigte Fassung mit weißer Schrift.
		const dunkel = css.slice(css.indexOf('dark){'), css.indexOf('@media (prefers-contrast'));
		expect(dunkel).not.toContain('--akzent-voll');
		expect(css).not.toContain('</');
	});
});

/** Die Farbwerte eines Blocks aus app.css: `--name: #rrggbb`. */
function farben(block: string): Record<string, string> {
	return Object.fromEntries([...block.matchAll(/(--[a-z-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2].toLowerCase()]));
}

describe('Feste Farbpaare aus app.css (styr-intern #44)', () => {
	const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
	const hell = farben(css.slice(css.indexOf(':root {'), css.indexOf('@media screen and (prefers-color-scheme: dark)')));
	const dunkel = {
		...hell,
		...farben(css.slice(css.indexOf('@media screen and (prefers-color-scheme: dark)'), css.indexOf('@media (prefers-contrast: more)')))
	};
	const mehr = farben(css.slice(css.indexOf('@media (prefers-contrast: more)')));

	it('„Löschen“ beim Wischen trägt weiße Schrift in jeder Fassung', () => {
		expect(kontrast(hell['--zerstoerend'], '#ffffff')).toBeGreaterThanOrEqual(4.5);
		expect(kontrast(dunkel['--zerstoerend'], '#ffffff')).toBeGreaterThanOrEqual(4.5);
		expect(kontrast(mehr['--zerstoerend'], '#ffffff')).toBeGreaterThanOrEqual(7);
	});

	it('kleine Schrift in --text-zweit reicht auf beiden Gründen', () => {
		for (const f of [hell, dunkel]) {
			expect(kontrast(f['--text-zweit'], f['--flaeche'])).toBeGreaterThanOrEqual(4.5);
			expect(kontrast(f['--text-zweit'], f['--flaeche-tief'])).toBeGreaterThanOrEqual(4.5);
		}
	});

	it('--text-dritt bleibt hell unter 4,5:1 – also nur ab 18 px oder fett', () => {
		// Hält fest, warum kleine Texte --text-zweit nehmen. Wird die Farbe
		// einmal dunkler, darf dieser Test fallen.
		expect(kontrast(hell['--text-dritt'], hell['--flaeche-tief'])).toBeLessThan(4.5);
	});
});

describe('Einstellungen: Akzentfarbe speichern', () => {
	async function ben() {
		const [b] = await db
			.insert(benutzer)
			.values({ oidcSub: 'sub-ben', benutzername: 'ben', anzeigename: 'Ben' })
			.returning();
		return b;
	}

	function senden(locals: object, wert: string) {
		const request = new Request('http://styr.test/einstellungen?/akzent', {
			method: 'POST',
			body: new URLSearchParams({ akzent: wert })
		});
		return actions.akzent({ request, locals } as any);
	}

	it('steht für neue Benutzer auf Petrol', async () => {
		expect((await ben()).akzent).toBe('petrol');
	});

	it('speichert eine gültige Farbe und zieht locals nach', async () => {
		const b = await ben();
		const locals = { benutzer: b };
		const antwort = await senden(locals, 'terrakotta');
		expect(antwort).toEqual({ akzent: 'terrakotta' });
		const [gespeichert] = await db.select().from(benutzer).where(eq(benutzer.id, b.id));
		expect(gespeichert.akzent).toBe('terrakotta');
		expect(locals.benutzer.akzent).toBe('terrakotta');
	});

	it('lehnt unbekannte Werte ab und lässt die Farbe stehen', async () => {
		const b = await ben();
		const antwort: any = await senden({ benutzer: b }, '#ff0000');
		expect(antwort.status).toBe(400);
		const [gespeichert] = await db.select().from(benutzer).where(eq(benutzer.id, b.id));
		expect(gespeichert.akzent).toBe('petrol');
	});

	it('verlangt eine Anmeldung', async () => {
		const antwort: any = await senden({}, 'blau');
		expect(antwort.status).toBe(401);
	});
});

describe('Einstellungen: Schritte abhaken (2026-12-06)', () => {
	it('ist ab Werk aus, lässt sich an- und ausschalten und zieht locals nach', async () => {
		const [b] = await db
			.insert(benutzer)
			.values({ oidcSub: 'sub-anna', benutzername: 'anna', anzeigename: 'Anna' })
			.returning();
		expect(b.schritteAbhaken).toBe(false);
		const locals = { benutzer: b };
		const senden = (an: string) =>
			actions.schritte({
				request: new Request('http://styr.test/einstellungen?/schritte', {
					method: 'POST',
					body: new URLSearchParams({ an })
				}),
				locals
			} as any);
		expect(await senden('an')).toEqual({ schritte: true });
		expect(locals.benutzer.schritteAbhaken).toBe(true);
		expect(await senden('aus')).toEqual({ schritte: false });
		const [gespeichert] = await db.select().from(benutzer).where(eq(benutzer.id, b.id));
		expect(gespeichert.schritteAbhaken).toBe(false);
	});
});
