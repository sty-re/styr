/**
 * Navigation: fünf Bereiche, immer erreichbar, immer klar, wo man ist.
 * Regeln aus lib/navigation.ts und +layout.svelte (tab-bars.md, sidebars.md).
 */
import { BEREICHE, bereit, expect, ist_breit, ist_iphone, neu_laden, oeffnen, tab, test, ueberschrift } from './hilfen';

test('die Startseite führt nach Heute', async ({ page }) => {
	await oeffnen(page, '/');
	await expect(page).toHaveURL(/\/heute$/);
	await expect.poll(() => ueberschrift(page)).toBe('Heute');
});

test('genau fünf Bereiche in der festen Reihenfolge', async ({ page }) => {
	await oeffnen(page, '/heute');
	const tabs = page.getByRole('navigation', { name: 'Bereiche' }).getByRole('listitem').getByRole('link');
	await expect(tabs).toHaveCount(5);
	await expect(tabs).toHaveText(BEREICHE.map((b) => new RegExp(`^\\s*${b.name}\\b`)));
});

test('jeder Bereich öffnet sich mit Titel, Überschrift und Markierung', async ({ page }) => {
	await oeffnen(page, '/heute');
	const nav = page.getByRole('navigation', { name: 'Bereiche' });
	for (const b of BEREICHE) {
		await tab(page, b.name).click();
		await expect(page).toHaveURL(new RegExp(`${b.pfad}$`));
		await bereit(page);
		await expect(page).toHaveTitle(`${b.titel} – Styr`);
		const erwartet = 'titel_breit' in b && ist_breit(page) ? b.titel_breit : b.titel;
		await expect.poll(() => ueberschrift(page)).toBe(erwartet);
		// Genau ein Tab ist als aktuelle Seite markiert, und zwar der richtige.
		await expect(nav.getByRole('listitem').locator('[aria-current="page"]')).toHaveCount(1);
		await expect(tab(page, b.name)).toHaveAttribute('aria-current', 'page');
	}
});

test('Zahlen an Liste und Vorrat, an den anderen Tabs nicht', async ({ page }, info) => {
	test.skip(ist_iphone(info), 'die Tab-Kapsel am iPhone zeigt keine Zahlen');
	await oeffnen(page, '/heute');
	await expect(tab(page, 'Liste')).toHaveAccessibleName(/^Liste\D+9$/);
	await expect(tab(page, 'Vorrat')).toHaveAccessibleName(/^Vorrat\D+3$/);
	for (const name of ['Heute', 'Essen', 'Rezepte']) await expect(tab(page, name)).toHaveAccessibleName(name);
});

test('iPhone: das Profil öffnet die Einstellungen als Blatt', async ({ page }, info) => {
	test.skip(!ist_iphone(info), 'nur am iPhone, breiter steht das Profil in der Seitenleiste');
	await oeffnen(page, '/liste');
	await page.getByRole('link', { name: 'Angemeldet als Ben. Einstellungen' }).filter({ visible: true }).click();
	const blatt = page.getByRole('dialog', { name: 'Einstellungen' });
	await expect(blatt).toBeVisible();
	await expect(blatt.getByRole('heading', { name: 'Akzentfarbe' })).toBeVisible();
	// Darunter bleibt die Liste stehen, Escape schließt.
	await expect(page).toHaveURL(/\/liste$/);
	await page.keyboard.press('Escape');
	await expect(blatt).toBeHidden();
	await expect.poll(() => ueberschrift(page)).toBe('Einkaufsliste');
});

test('iPad und Mac: das Profil in der Seitenleiste führt zu den Einstellungen', async ({ page }, info) => {
	test.skip(ist_iphone(info), 'nur ab 768 × 500 px');
	await oeffnen(page, '/liste');
	const profil = page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: 'Angemeldet als Ben. Einstellungen' });
	await profil.click();
	await expect(page).toHaveURL(/\/einstellungen$/);
	await expect.poll(() => ueberschrift(page)).toBe('Einstellungen');
	await expect(profil).toHaveAttribute('aria-current', 'page');
	// Einstellungen sind kein Bereich: kein Tab ist markiert.
	await expect(page.getByRole('navigation', { name: 'Bereiche' }).getByRole('listitem').locator('[aria-current="page"]')).toHaveCount(0);
});

test('Rezept: zurück zur Übersicht', async ({ page }) => {
	await oeffnen(page, '/rezepte');
	await page.getByRole('link', { name: /^Lasagne/ }).first().click();
	await expect(page.getByRole('heading', { level: 1, name: 'Lasagne' })).toBeVisible();
	if (!ist_breit(page)) {
		await page.getByRole('link', { name: 'Zurück zu Rezepte' }).click();
		await expect(page).toHaveURL(/\/rezepte$/);
	} else {
		// Ab 1100 × 500 px stehen alle Rezepte als Spalte daneben; ein anderes ist einen Tipp entfernt.
		const spalte = page.getByRole('navigation', { name: 'Alle Rezepte' });
		await expect(spalte).toBeVisible();
		await spalte.getByRole('link', { name: /^Pfannkuchen/ }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Pfannkuchen' })).toBeVisible();
	}
});

test('der aktive Tab führt aus der Tiefe zurück zur Übersicht', async ({ page }) => {
	await oeffnen(page, '/rezepte');
	await page.getByRole('link', { name: /^Pfannkuchen/ }).first().click();
	await expect(page.getByRole('heading', { level: 1, name: 'Pfannkuchen' })).toBeVisible();
	await tab(page, 'Rezepte').click();
	await expect(page).toHaveURL(/\/rezepte$/);
});

test('unbekannte Adresse zeigt eine Fehlerseite mit Weg zurück', async ({ page, erwartete_fehler }) => {
	erwartete_fehler.push(/status of 404/);
	const antwort = await page.goto('/gibt-es-nicht');
	expect(antwort?.status()).toBe(404);
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	await expect(page.getByRole('main').getByRole('link').first()).toBeVisible();
});

test.describe('Lage der Navigation', () => {
	test('iPhone: Tab-Kapsel unten im sichtbaren Bereich, auch nach dem Scrollen', async ({ page }, info) => {
		test.skip(!ist_iphone(info), 'nur am iPhone');
		await oeffnen(page, '/vorrat');
		const nav = page.getByRole('navigation', { name: 'Bereiche' });
		const fenster = page.viewportSize()!;
		const pruefen = async () => {
			const k = (await nav.boundingBox())!;
			expect(k.y).toBeGreaterThan(fenster.height / 2);
			expect(k.y + k.height).toBeLessThanOrEqual(fenster.height);
			expect(k.x).toBeGreaterThanOrEqual(0);
			expect(k.x + k.width).toBeLessThanOrEqual(fenster.width);
		};
		await pruefen();
		await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
		await expect(nav).toBeInViewport();
		await pruefen();
	});

	test('iPad und Mac: feste Seitenleiste links, Inhalt daneben', async ({ page }, info) => {
		test.skip(ist_iphone(info), 'nur ab 768 × 500 px');
		await oeffnen(page, '/liste');
		const kasten = (await page.getByRole('navigation', { name: 'Bereiche' }).boundingBox())!;
		expect(kasten.x).toBeLessThan(10);
		expect(kasten.height).toBeGreaterThan(page.viewportSize()!.height * 0.8);
		const inhalt = (await page.getByRole('main').boundingBox())!;
		expect(inhalt.x).toBeGreaterThanOrEqual(kasten.x + kasten.width - 1);
	});

	test('Mac: Seitenleiste einklappen bleibt nach dem Neuladen gemerkt', async ({ page }) => {
		test.skip(!ist_breit(page), 'erst ab 1100 × 500 px lässt sie sich einklappen');
		await oeffnen(page, '/liste');
		const breite_offen = (await page.getByRole('navigation', { name: 'Bereiche' }).boundingBox())!.width;
		await page.getByRole('button', { name: 'Seitenleiste ausblenden' }).click();
		const einblenden = page.getByRole('button', { name: 'Seitenleiste einblenden' });
		await expect(einblenden).toHaveAttribute('aria-expanded', 'false');
		await expect
			.poll(async () => (await page.getByRole('navigation', { name: 'Bereiche' }).boundingBox())!.width)
			.toBeLessThan(breite_offen);

		await neu_laden(page);
		await expect(einblenden).toBeVisible();

		// Aufräumen: wieder einblenden.
		await einblenden.click();
		await expect(page.getByRole('button', { name: 'Seitenleiste ausblenden' })).toHaveAttribute('aria-expanded', 'true');
	});
});

test('in niedrigen Fenstern bleiben Profil und Rezeptliste auch quer erreichbar', async ({ page }) => {
	await oeffnen(page, '/rezepte');
	const nav = page.getByRole('navigation', { name: 'Bereiche' });
	const profil = nav.getByRole('link', { name: /Angemeldet/ });
	const spalte = page.getByRole('navigation', { name: 'Alle Rezepte' });
	for (const [width, height] of [[852, 393], [1100, 499], [768, 500], [1100, 500]]) {
		await page.setViewportSize({ width, height });
		await expect(profil).toBeVisible({ visible: height >= 500 });
		await expect(spalte).toBeVisible({ visible: width >= 1100 && height >= 500 });
		await expect(page.getByRole('link', { name: /^Lasagne/ }).first()).toBeVisible();
	}
});

test('Einstellungen behalten das Untermenü hinter einer Rückfrage und geben den Fokus zurück', async ({ page }, info) => {
	test.skip(!ist_iphone(info), 'nur am iPhone öffnen sich die Einstellungen als Blatt');
	await oeffnen(page, '/liste');
	const avatar = page.locator('[data-avatar]:visible');
	await avatar.click();
	const einstellungen = page.getByRole('dialog', { name: 'Einstellungen', exact: true });
	await einstellungen.getByRole('link', { name: /Kurzbefehle/ }).click();
	const neu = page.getByRole('button', { name: /Neuer Schlüssel/ });
	await neu.press('Enter');
	const name = page.getByRole('dialog', { name: 'Neuer Schlüssel' }).getByLabel('Name');
	await expect(name).toBeFocused();
	await name.fill('Einkauf');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Weiter bearbeiten' }).click();
	await expect(page.locator('dialog[open]')).toHaveCount(1);
	await expect(name).toHaveValue('Einkauf');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Änderungen verwerfen' }).click();
	await expect(page.locator('dialog[open]')).toHaveCount(0);
	await expect(neu).toBeFocused();
	await page.getByRole('button', { name: 'Zurück zu Einstellungen' }).click();
	await expect(einstellungen).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(einstellungen).toBeHidden();
	await expect(avatar).toBeFocused();
});
