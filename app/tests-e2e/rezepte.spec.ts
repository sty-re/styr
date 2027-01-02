/**
 * Rezepte: Übersicht nach dem, was der Vorrat hergibt, die Rezeptseite
 * und der Kochmodus (docs/oberflaeche-rezepte.md).
 */
import { bereit, expect, ist_breit, oeffnen, test } from './hilfen';
import type { Page } from '@playwright/test';

async function rezept_oeffnen(page: Page, titel: string) {
	await oeffnen(page, '/rezepte');
	await page.getByRole('link', { name: new RegExp(`^${titel}\\b`) }).first().click();
	await expect(page.getByRole('heading', { level: 1, name: titel })).toBeVisible();
	await bereit(page);
}

test('Übersicht: was geht, was fast geht, und alle', async ({ page }) => {
	test.skip(ist_breit(page), 'ab 1100 px steht stattdessen die Rezeptspalte');
	await oeffnen(page, '/rezepte');
	await expect(page.getByText('4 Rezepte')).toBeVisible();
	const alles = page.getByRole('region', { name: 'Alles da', exact: true }).getByRole('link');
	await expect(alles).toHaveCount(1);
	await expect(alles).toHaveAccessibleName(/^Pfannkuchen/);
	const fast = page.getByRole('region', { name: 'Fast alles da', exact: true });
	await expect(fast.getByRole('link', { name: /^Linsen-Dal fehlt: Zwiebeln, Kokosmilch$/ })).toBeVisible();
	await expect(fast.getByRole('link', { name: /^Spaghetti Bolognese fehlt/ })).toBeVisible();
	// Lasagne fehlt zu viel für „fast“ und steht nur unter allen.
	await expect(fast.getByRole('link', { name: /^Lasagne/ })).toHaveCount(0);
	await expect(page.getByRole('heading', { level: 2, name: 'Alle Rezepte' })).toBeVisible();
});

test('Übersicht: Gruppen lassen sich zuklappen', async ({ page }) => {
	test.skip(ist_breit(page), 'ab 1100 px steht stattdessen die Rezeptspalte');
	await oeffnen(page, '/rezepte');
	const kopf = page.getByRole('button', { name: /^Alles da\b/ });
	await kopf.click();
	await expect(kopf).toHaveAttribute('aria-expanded', 'false');
	await expect(page.getByRole('region', { name: 'Alles da', exact: true }).getByRole('link')).toBeHidden();
	await kopf.click();
	await expect(kopf).toHaveAttribute('aria-expanded', 'true');
});

test('Mac: Rezeptspalte neben dem Rezept, das gewählte markiert', async ({ page }) => {
	test.skip(!ist_breit(page), 'erst ab 1100 px');
	await rezept_oeffnen(page, 'Lasagne');
	const spalte = page.getByRole('navigation', { name: 'Alle Rezepte' });
	await expect(spalte.getByRole('listitem').getByRole('link')).toHaveCount(4);
	await expect(spalte.getByRole('link', { name: /^Lasagne/ })).toHaveAttribute('aria-current', 'page');
});

test('Rezeptseite: Zutaten zeigen, was fehlt und was schon auf der Liste steht', async ({ page }) => {
	await rezept_oeffnen(page, 'Lasagne');
	await expect(page.getByText(/^etwa 1 Std\. 45 Min\./)).toBeVisible();
	await expect(page.getByRole('group', { name: 'Portionen' })).toContainText('4 Portionen');
	const zutaten = page.getByRole('heading', { level: 2, name: /^Zutaten/ }).locator('xpath=following::ul[1]');
	await expect(zutaten.getByRole('listitem')).toHaveCount(12);
	await expect(zutaten.getByRole('listitem').filter({ hasText: /^Käse/ })).toContainText('fehlt');
	await expect(zutaten.getByRole('listitem').filter({ hasText: /^Butter/ })).toContainText('auf der Liste');
	await expect(zutaten.getByRole('listitem').filter({ hasText: /^Hackfleisch/ })).not.toContainText('fehlt');
	// Der Knopf sagt der Vorlesestimme, was er auf die Liste setzt.
	await expect(page.getByRole('button', { name: 'Einkaufen 3: Käse, Lasagneplatten, Olivenöl auf die Liste' })).toBeVisible();
});

test('Rezeptseite: Zutaten im Schritt und Zeiten als Marken', async ({ page }) => {
	await rezept_oeffnen(page, 'Lasagne');
	const schritte = page.getByRole('list', { name: 'Im Schritt' });
	await expect(schritte.first()).toContainText('Zwiebeln');
	await expect(page.getByRole('list', { name: 'Im Schritt' }).filter({ hasText: '180 °C Umluft' })).toHaveCount(1);
	await expect(page.getByRole('list', { name: 'Im Schritt' }).filter({ hasText: '3–4 Min.' })).toHaveCount(1);
});

test('Kochmodus: Zutaten bereitstellen, Schritt für Schritt, Fertig schließt', async ({ page }) => {
	await rezept_oeffnen(page, 'Pfannkuchen');
	const kochen = page.getByRole('button', { name: 'Kochen', exact: true });
	await kochen.click();

	const modus = page.getByRole('dialog', { name: 'Kochmodus: Pfannkuchen' });
	await expect(modus).toBeVisible();
	await expect(modus.getByText('Zuerst bereitstellen')).toBeVisible();
	await expect(modus.getByRole('button', { name: 'Mehl 250 g' })).toBeVisible();
	// Auf der ersten Seite gibt es kein Zurück.
	await expect(modus.getByRole('button', { name: 'Zurück' })).toBeHidden();

	await modus.getByRole('button', { name: 'Los geht’s' }).click();
	await expect(modus.getByText(/Teig rühren/)).toBeVisible();
	await expect(modus.getByRole('button', { name: 'Zurück' })).toBeEnabled();
	await modus.getByRole('button', { name: 'Zurück' }).click();
	await expect(modus.getByText('Zuerst bereitstellen')).toBeVisible();

	await modus.getByRole('button', { name: 'Fertig', exact: true }).first().click();
	await expect(modus).toBeHidden();
	await expect(page.getByRole('heading', { level: 1, name: 'Pfannkuchen' })).toBeVisible();
});

test('Kochmodus: Zeiten im Schritt werden zu Timern', async ({ page }) => {
	await rezept_oeffnen(page, 'Linsen-Dal');
	await page.getByRole('button', { name: 'Kochen', exact: true }).click();
	const modus = page.getByRole('dialog', { name: 'Kochmodus: Linsen-Dal' });
	await modus.getByRole('button', { name: 'Los geht’s' }).click();
	await expect(modus.getByRole('timer').first()).toHaveText(/20:00/);
	await modus.getByRole('button', { name: 'Fertig', exact: true }).first().click();
	await expect(modus).toBeHidden();
});

test('Portionen: Mengen rechnen mit, der Kochmodus auch, das Rezept bleibt', async ({ page }) => {
	await rezept_oeffnen(page, 'Pfannkuchen');
	const mehl = page.getByRole('listitem').filter({ hasText: /^Mehl/ });
	await expect(mehl).toContainText('250 g');
	await page.getByRole('button', { name: 'Mehr Portionen' }).click();
	await page.getByRole('button', { name: 'Mehr Portionen' }).click();
	await expect(mehl).toContainText('375 g');

	await page.getByRole('button', { name: 'Kochen', exact: true }).click();
	const modus = page.getByRole('dialog', { name: 'Kochmodus: Pfannkuchen' });
	await expect(modus.getByRole('button', { name: 'Mehl 375 g' })).toBeVisible();
	await modus.getByRole('button', { name: 'Fertig', exact: true }).first().click();
	await expect(modus).toBeHidden();

	await page.getByRole('button', { name: 'Nach einer Zutat rechnen' }).click();
	await page.getByLabel('Mehl in g').fill('500');
	await expect(page.getByRole('dialog', { name: '8 Portionen' })).toBeVisible();
	await page.getByRole('button', { name: 'Rechnen', exact: true }).click();
	await expect(page.getByRole('dialog', { name: '8 Portionen' })).toBeHidden();
	await expect(mehl).toContainText('500 g');

	await rezept_oeffnen(page, 'Pfannkuchen');
	await expect(mehl).toContainText('250 g');
});

test('Die geänderte Menge bleibt beim Weiterbearbeiten im Blatt', async ({ page }) => {
	await rezept_oeffnen(page, 'Pfannkuchen');
	await page.getByRole('button', { name: 'Nach einer Zutat rechnen' }).click();
	const mehl = page.getByRole('textbox', { name: 'Mehl in g', exact: true });
	await expect(mehl).toBeVisible();
	await mehl.fill('500');
	await page.getByRole('button', { name: 'Abbrechen' }).click();
	await page.getByRole('button', { name: 'Weiter bearbeiten' }).click();
	await expect(mehl).toHaveValue('500');
});
