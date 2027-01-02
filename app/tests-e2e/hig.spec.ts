/**
 * Prüfungen nach den Apple HIG und WCAG, über alle Hauptseiten:
 * Barrierefreiheit (axe), hell und dunkel, Tippflächen, Breite, große
 * Schrift, Tastaturfokus. Belege stehen in docs/oberflaeche.md.
 *
 * **Bekannte Befunde** stehen unten in BEKANNT mit Grund. Sie lassen den
 * Test nicht scheitern, erscheinen aber als Hinweis im Bericht. Wer einen
 * behebt, nimmt ihn aus der Liste – sonst scheitert `bekannte Befunde
 * sind noch aktuell`.
 */
import AxeBuilder from '@axe-core/playwright';
import { bereit, expect, ist_iphone, oeffnen, test } from './hilfen';
import type { Page, TestInfo } from '@playwright/test';

const SEITEN = ['/heute', '/essen', '/liste', '/vorrat', '/rezepte', '/einstellungen', '/einstellungen/verbindungen'];

type Befund = { regel: string; ziel: RegExp; grund: string };

/**
 * Bekannte Befunde, die den Lauf nicht scheitern lassen sollen. Leer seit
 * dem 2026-12-15: #UX-1 bis #UX-3 aus dem ersten Lauf sind behoben
 * (docs/offene-punkte.md, Archiv). Ein neuer Eintrag braucht Regel, Ziel
 * und Grund mit Nummer.
 */
const BEKANNT: Befund[] = [];

const bekannt = (regel: string, ziel: string) => BEKANNT.find((b) => b.regel === regel && b.ziel.test(ziel));

function hinweisen(info: TestInfo, befund: Befund, ziel: string) {
	const text = `${befund.regel} · ${ziel} · ${befund.grund}`;
	if (!info.annotations.some((a) => a.description === text)) info.annotations.push({ type: 'bekannt', description: text });
}

/**
 * Alle Hauptseiten und eine Rezeptseite, jeweils fertig geladen. Sieben
 * Seiten brauchen unter Windows mit axe mehr als die üblichen 30 s,
 * deshalb gilt für diese Tests die dreifache Zeit.
 */
async function jede_seite(page: Page, pruefen: (pfad: string) => Promise<void>) {
	test.slow();
	for (const pfad of SEITEN) {
		await oeffnen(page, pfad);
		await pruefen(pfad);
	}
	await oeffnen(page, '/rezepte');
	await page.getByRole('link', { name: /^Lasagne/ }).first().click();
	await expect(page.getByRole('heading', { level: 1, name: 'Lasagne' })).toBeVisible();
	await bereit(page);
	await pruefen('/rezepte/lasagne');

	// Der Rezepteditor: ein Schritt mit Foto und Zeilen, dann der Zeitplan.
	await page.getByRole('link', { name: 'Bearbeiten' }).click();
	// Die Adresse wechselt einen Moment vor der Seite. Erst der Streifen der Schritte sagt, dass der Editor da ist.
	await expect(page.getByRole('navigation', { name: 'Schritte' })).toBeVisible();
	await bereit(page);
	await pruefen('/rezepte/lasagne/bearbeiten');
	await page.getByRole('button', { name: 'Mehr', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Zeitplan' }).click();
	await expect(page.getByLabel('Essen um')).toBeVisible();
	await pruefen('/rezepte/lasagne/bearbeiten, Zeitplan');
}

async function axe_pruefen(page: Page, info: TestInfo, pfad: string) {
	const ergebnis = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
		.analyze();
	const neu: string[] = [];
	for (const v of ergebnis.violations) {
		for (const knoten of v.nodes) {
			const ziel = knoten.target.join(' ');
			const b = bekannt(v.id, ziel);
			if (b) hinweisen(info, b, ziel);
			else neu.push(`${pfad}: ${v.id} (${v.impact}) ${ziel} – ${v.help}`);
		}
	}
	return neu;
}

for (const schema of ['light', 'dark'] as const) {
	test.describe(`${schema === 'light' ? 'hell' : 'dunkel'}`, () => {
		test.use({ colorScheme: schema });

		test('axe: keine Verstöße gegen WCAG 2.2 AA und Best Practices', async ({ page }, info) => {
			const alle: string[] = [];
			await jede_seite(page, async (pfad) => {
				alle.push(...(await axe_pruefen(page, info, pfad)));
			});
			expect(alle).toEqual([]);
		});
	});
}

test('dunkel folgt dem System, ohne eigene Einstellung', async ({ browser }, info) => {
	const hell = await browser.newContext({ ...info.project.use, colorScheme: 'light' });
	const dunkel = await browser.newContext({ ...info.project.use, colorScheme: 'dark' });
	const grund = async (ctx: typeof hell) => {
		const p = await ctx.newPage();
		await oeffnen(p, '/liste');
		const farbe = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
		await p.close();
		return farbe;
	};
	const [h, d] = [await grund(hell), await grund(dunkel)];
	await hell.close();
	await dunkel.close();
	const helligkeit = (rgb: string) => {
		const [r, g, b] = rgb.match(/\d+/g)!.map(Number);
		return (r * 299 + g * 587 + b * 114) / 1000;
	};
	expect(helligkeit(h)).toBeGreaterThan(200);
	expect(helligkeit(d)).toBeLessThan(50);
});

test('iPhone: jede Tippfläche mindestens 28 × 28 pt (HIG-Minimum)', async ({ page }, info) => {
	test.skip(!ist_iphone(info), 'Tippflächen zählen am Touchscreen');
	const zu_klein: string[] = [];
	const unter_44: string[] = [];
	await jede_seite(page, async (pfad) => {
		const masse = await page.evaluate(() => {
			const aus: { ziel: string; b: number; h: number }[] = [];
			const wahl = 'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=switch], [role=radio], [role=option], [role=tab]';
			for (const el of document.querySelectorAll<HTMLElement>(wahl)) {
				if (el.closest('[inert], [aria-hidden="true"], [hidden]')) continue;
				const stil = getComputedStyle(el);
				if (stil.visibility === 'hidden' || stil.display === 'none') continue;
				// Nur für VoiceOver, ohne sichtbare Tippfläche. Den Knopf selbst prüft der nächste Test.
				if (el.matches('.nur-vorlesen[tabindex="-1"]') && stil.clipPath === 'inset(50%)') continue;
				// Ein Feld in einem <label> wird über das ganze Label getroffen (Schalter).
				const flaeche = (el.matches('input') && el.closest('label')) || el;
				const r = flaeche.getBoundingClientRect();
				if (r.width === 0 || r.height === 0) continue;
				// Fließtextlinks im Absatz sind nach HIG und WCAG 2.5.8 ausgenommen.
				if (el.matches('a') && el.closest('p')) continue;
				const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
				aus.push({ ziel: `${el.tagName} "${name}"`, b: Math.round(r.width), h: Math.round(r.height) });
			}
			return aus;
		});
		for (const m of masse) {
			if (m.b < 28 || m.h < 28) {
				const b = bekannt('tippflaeche', m.ziel);
				if (b) hinweisen(info, b, m.ziel);
				else zu_klein.push(`${pfad}: ${m.ziel} ${m.b}×${m.h}`);
			} else if (m.b < 44 || m.h < 44) {
				unter_44.push(`${pfad}: ${m.ziel} ${m.b}×${m.h}`);
			}
		}
	});
	// Zwischen 28 und 44 pt ist erlaubt, aber nicht der Standard: als Hinweis im Bericht.
	if (unter_44.length) info.annotations.push({ type: 'unter 44 pt', description: [...new Set(unter_44)].join('\n') });
	expect(zu_klein).toEqual([]);
});

test('VoiceOver kann die Liste ohne Ziehen aktualisieren und hört das Ergebnis', async ({ page }) => {
	await page.addInitScript(() => Object.defineProperty(HTMLElement.prototype, 'ariaNotify', { value: undefined }));
	await oeffnen(page, '/liste');
	const aktualisieren = page.getByRole('button', { name: 'Aktualisieren', exact: true });
	await aktualisieren.press('Enter');
	await expect(page.getByRole('status')).toHaveText('Wird aktualisiert.');
	await expect(page.getByRole('status')).toHaveText('Aktualisiert.');
});

test('nichts ragt seitlich über den Bildschirm hinaus', async ({ page }) => {
	const breit: string[] = [];
	await jede_seite(page, async (pfad) => {
		const ueber = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		if (ueber > 0) breit.push(`${pfad}: ${ueber} px`);
	});
	expect(breit).toEqual([]);
});

test('iPhone: große Schrift (28 px statt 17 px) bricht kein Layout', async ({ page }, info) => {
	test.skip(!ist_iphone(info), 'Dynamic Type betrifft das iPhone');
	const breit: string[] = [];
	await jede_seite(page, async (pfad) => {
		await page.addStyleTag({ content: ':root { font-size: 28px !important; }' });
		// Alle Größen hängen an der Grundschrift. Der große Titel wächst nach Apples Tabelle, also gedämpft: auf 43 statt
		// 56 px. Der Rezepteditor hat einen eigenen, der ist größer.
		// Mit „Bewegung reduzieren“ (Windows, playwright.config.ts) geht das
		// über 0,01 ms je Ebene, deshalb warten statt sofort messen.
		const titel = expect.poll(() => page.locator('h1').first().evaluate((h1) => parseFloat(getComputedStyle(h1).fontSize)), {
			message: `${pfad}: Titel wächst mit`
		});
		if (pfad.includes('/bearbeiten')) await titel.toBeGreaterThanOrEqual(43);
		else await titel.toBeCloseTo(43.4, 0);
		const ueber = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		if (ueber > 0) breit.push(`${pfad}: ${ueber} px`);
		// Der Rezepteditor füllt am iPhone den Bildschirm, dort gibt es keine Kapsel.
		if (!pfad.includes('/bearbeiten')) await expect(page.getByRole('navigation', { name: 'Bereiche' })).toBeInViewport({ ratio: 1 });
	});
	expect(breit).toEqual([]);
});

test('Grundschrift ist 17 px, wo kein iOS-Dynamic-Type greift', async ({ page }) => {
	// Auch die Projekte iphone und ipad: Playwrights WebKit ist die
	// Desktop-Fassung und kennt -webkit-touch-callout nicht. Am Mac würde
	// -apple-system-body 13 px liefern (#UX-4).
	await oeffnen(page, '/liste');
	expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('17px');
});

test('Dynamic Type: auf iOS ersetzt die Systemgröße die 17 px', async ({ page, browserName }) => {
	test.skip(browserName !== 'webkit', '-apple-system-body gibt es nur in WebKit');
	await oeffnen(page, '/liste');
	// iOS lässt sich hier nicht nachstellen. Stattdessen bekommt der
	// @supports-Block im Quelltext von app.css (der Dev-Server bindet ihn
	// als <style> ein) eine Bedingung, die immer gilt – Stelle und Inhalt
	// bleiben gleich. Über CSSOM geht es nicht: WebKit gibt
	// `font: -apple-system-body` als Einzelangaben aus, die es selbst nicht
	// wieder einliest. WebKit am Mac liefert für -apple-system-body 13 px –
	// genug, um zu sehen, dass die Angabe gewinnt. WebKit unter Linux (CI)
	// und Windows kennt das Schlüsselwort nicht; dort steht im Block
	// stattdessen eine feste Systemgröße von 13 px. Geprüft wird dann, dass
	// die Angabe aus dem iOS-Block gegen die 17 px gewinnt und alles mitwächst.
	const r = await page.evaluate(() => {
		const groesse = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
		const h1 = document.querySelector('h1')!;
		const vorher = { wurzel: groesse(document.documentElement), titel: groesse(h1) };
		const bedingung = '@supports (-webkit-touch-callout: none)';
		const systemschrift = CSS.supports('font', '-apple-system-body') ? '-apple-system-body' : '13px sans-serif';
		const stile = Array.from(document.querySelectorAll('style')).filter((s) =>
			s.textContent!.includes(bedingung)
		);
		const gefunden = stile.reduce((n, s) => n + s.textContent!.split(bedingung).length - 1, 0);
		for (const s of stile) {
			const text = s.textContent!;
			const stelle = text.indexOf(bedingung);
			const block = text.slice(stelle + bedingung.length).replace('-apple-system-body', systemschrift);
			s.textContent = `${text.slice(0, stelle)}@supports (display: block)${block}`;
		}
		const probe = document.createElement('div');
		probe.style.font = systemschrift;
		document.body.append(probe);
		const system = groesse(probe);
		probe.remove();
		return { gefunden, vorher, system };
	});
	expect(r.gefunden, 'genau ein iOS-Block in app.css').toBe(1);
	expect(r.vorher.wurzel).toBe(17);
	expect(r.system).not.toBe(17);
	// Mit „Bewegung reduzieren“ geht in app.css jede Eigenschaft über
	// 0,01 ms, Ebene für Ebene. Deshalb warten, bis die Größen stehen.
	const jetzt = (wahl: string) => page.locator(wahl).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
	await expect.poll(() => jetzt('html'), { message: 'Systemgröße gewinnt gegen die 17 px' }).toBe(r.system);
	// Alles darunter hängt daran und wächst oder schrumpft mit, der große Titel um denselben Betrag wie bei Apple.
	await expect.poll(() => jetzt('h1')).toBeCloseTo(r.vorher.titel - 17 + r.system, 0);
});

test('Seiten haben Sprache, eindeutige Titel und genau eine Hauptüberschrift', async ({ page }) => {
	const titel = new Set<string>();
	await jede_seite(page, async (pfad) => {
		await expect(page.locator('html')).toHaveAttribute('lang', 'de');
		const t = await page.title();
		expect(t, pfad).toMatch(/ – Styr$/);
		expect(titel.has(t), `${pfad}: Titel „${t}“ doppelt`).toBe(false);
		titel.add(t);
		await expect(page.getByRole('heading', { level: 1 }), pfad).toHaveCount(1);
		await expect(page.getByRole('main'), pfad).toHaveCount(1);
	});
});

test('iPhone: Viewport für Safe Areas und ohne Zoomsperre', async ({ page }, info) => {
	test.skip(!ist_iphone(info), 'nur am iPhone');
	await oeffnen(page, '/heute');
	const inhalt = (await page.locator('meta[name="viewport"]').getAttribute('content')) ?? '';
	expect(inhalt).toContain('viewport-fit=cover');
	// Zoomen zu verbieten nimmt Menschen mit schwacher Sicht das Werkzeug (WCAG 1.4.4).
	expect(inhalt).not.toMatch(/user-scalable\s*=\s*(no|0)/);
	expect(inhalt).not.toMatch(/maximum-scale\s*=\s*1(\.0)?\b/);
});

test('Mac: Tastatur erreicht die Bereiche, und der Fokus ist sichtbar', async ({ page }, info) => {
	test.skip(info.project.name !== 'mac', 'Tastatur am Mac');
	await oeffnen(page, '/liste');
	const unsichtbar: string[] = [];
	const erreicht = new Set<string>();
	for (let i = 0; i < 25; i++) {
		await page.keyboard.press('Tab');
		const f = await page.evaluate(() => {
			const el = document.activeElement as HTMLElement | null;
			if (!el || el === document.body) return null;
			const s = getComputedStyle(el);
			const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
			// Felder zeigen den Fokus an ihrer Hülle (app.css, :has(input:focus-visible)).
			const huelle = el.parentElement ? getComputedStyle(el.parentElement) : null;
			const an_huelle = !!huelle && ((huelle.outlineStyle !== 'none' && parseFloat(huelle.outlineWidth) > 0) || huelle.boxShadow !== 'none');
			return { name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30), ring: ring || an_huelle };
		});
		if (!f) continue;
		erreicht.add(f.name);
		if (!f.ring) unsichtbar.push(f.name);
	}
	for (const name of ['Heute', 'Essen', 'Rezepte']) expect([...erreicht].some((n) => n.startsWith(name)), `${name} per Tab erreichbar`).toBe(true);
	expect(unsichtbar).toEqual([]);
});

test('bekannte Befunde sind noch aktuell', async ({ page }, info) => {
	// Ein behobener Befund soll aus BEKANNT verschwinden, sonst verdeckt er
	// später einen neuen. Geprüft hell, wo alle auftreten.
	const gesehen = new Set<Befund>();
	await jede_seite(page, async () => {
		const ergebnis = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
		for (const v of ergebnis.violations) for (const k of v.nodes) {
			const b = bekannt(v.id, k.target.join(' '));
			if (b) gesehen.add(b);
		}
		const links = await page.getByRole('main').getByRole('link').evaluateAll((els) =>
			els.map((e) => ({ ziel: `A "${(e.textContent ?? '').trim()}"`, h: e.getBoundingClientRect().height }))
		);
		for (const l of links) {
			const b = bekannt('tippflaeche', l.ziel);
			if (b && l.h > 0 && l.h < 28) gesehen.add(b);
		}
	});
	// Was es auf welchem Gerät gibt: Seitenleiste nur ab 768 px.
	const hier = (b: Befund) => {
		if (b.ziel.source.includes('profil')) return !ist_iphone(info);
		if (b.regel === 'tippflaeche') return ist_iphone(info);
		return true;
	};
	expect(BEKANNT.filter((b) => hier(b) && !gesehen.has(b)).map((b) => b.grund)).toEqual([]);
});
