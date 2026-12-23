/**
 * Beim Kochen aufnehmen, ganz ohne Waage (docs/aufnehmen.md): Zutaten
 * tippen, Verben antippen, Foto, zurücknehmen, durchsehen, fertig.
 */
import { bereit, expect, ist_breit, oeffnen, still, test } from './hilfen';
import type { Page } from '@playwright/test';

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** Aus der Seite heraus: `page.request` schickt keine Herkunft mit, das lehnt der CSRF-Schutz ab. */
async function loeschen(page: Page, id: string) {
	expect(await page.evaluate(async (weg) => (await fetch(weg, { method: 'DELETE' })).status, `/rezepte/${id}/dokument`)).toBe(200);
}

test('Vom ersten Handgriff bis zum fertigen Rezept, ohne Waage', async ({ page }) => {
	await oeffnen(page, '/rezepte');
	await page.getByRole('link', { name: 'Beim Kochen aufnehmen' }).filter({ visible: true }).click();
	await page.waitForURL(/\/rezepte\/[0-9a-f-]+\/aufnehmen$/);
	await bereit(page);
	// Hier wird gekocht: keine Tab-Leiste, keine Rezeptspalte.
	await expect(page.getByRole('navigation')).toHaveCount(0);

	const knopf = (name: string) => page.getByRole('button', { name, exact: true });
	const feld = page.getByLabel('Zutat mit Menge');
	const text = page.locator('.text');

	await knopf('Zutat oder Schritt dazu').click();
	await feld.fill('500 g Meh');
	await knopf('Mehl').click();
	await knopf('Zutat oder Schritt dazu').click();
	await feld.fill('1 Prise Salz');
	await feld.press('Enter');
	await knopf('Mischen').click();
	await expect(text).toContainText('500 g Mehl und 1 Prise Salz mischen.');
	await expect(page.getByRole('timer')).toBeVisible();

	await page.locator('input[type=file]').setInputFiles({ name: 'teig.png', mimeType: 'image/png', buffer: PIXEL });
	await expect(page.getByRole('button', { name: 'Schritt mit Foto' })).toBeVisible();

	// Falsch getippt, zurück; dann die Menge am Text berichtigen.
	await knopf('Zutat oder Schritt dazu').click();
	await feld.fill('3 Eier');
	await feld.press('Enter');
	await expect(text).toContainText('3 Eier');
	await knopf('Rückgängig').click();
	await expect(text).not.toContainText('3 Eier');
	await knopf('500 g Mehl').click();
	await page.getByLabel('Menge').last().fill('520');
	await page.getByRole('dialog', { name: 'Mehl' }).getByRole('button', { name: 'Fertig', exact: true }).first().click();
	await expect(text).toContainText('520 g Mehl');

	await knopf('Schritt fertig').click();
	await knopf('Backen').click();
	await expect(text).toContainText('Alles backen.');
	await still(page);

	await knopf('Beenden').click();
	await expect(page.getByRole('heading', { level: 1, name: 'Aufnahme' })).toBeVisible();
	await knopf('Weiter').click();
	await page.getByRole('textbox', { name: 'Name' }).fill('Fladen e2e');
	await knopf('Weniger Portionen').click();
	await knopf('Fertig').click();

	await page.waitForURL(/\/rezepte\/[0-9a-f-]+$/);
	await expect(page.getByRole('heading', { level: 1, name: 'Fladen e2e' })).toBeVisible();
	await expect(page.getByText('3 Portionen').first()).toBeVisible();
	await bereit(page);

	// Wieder weg, damit die Testdaten für den nächsten Test stimmen.
	await loeschen(page, page.url().split('/').pop()!);
});

test('Nachkochen löschen lässt das Rezept, wie es war', async ({ page }) => {
	await oeffnen(page, '/rezepte');
	await page.getByRole('link', { name: /^Pfannkuchen\b/ }).first().click();
	await expect(page.getByRole('heading', { level: 1, name: 'Pfannkuchen' })).toBeVisible();
	await bereit(page);
	const rezept = page.url();
	await page.getByRole('main').getByRole('link', { name: 'Beim Kochen aufnehmen' }).last().click();
	await page.waitForURL(/\/aufnehmen$/);
	await bereit(page);
	await expect(page.getByRole('timer')).toBeVisible();
	await page.getByRole('button', { name: 'Abbrechen' }).click();
	await page.getByRole('button', { name: 'Aufnahme löschen' }).click();
	await page.waitForURL(rezept);
	await expect(page.getByRole('heading', { level: 1, name: 'Pfannkuchen' })).toBeVisible();
	await oeffnen(page, '/rezepte');
	if (!ist_breit(page)) await expect(page.getByText('4 Rezepte')).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Entwürfe' })).toHaveCount(0);
});

test('Vom leeren Rezept im Editor zur Aufnahme, zurück in den Editor und fertig', async ({ page }) => {
	test.setTimeout(60_000);
	const knopf = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
	await oeffnen(page, '/rezepte');
	await knopf('Neues Rezept').click();
	await expect(page.getByRole('textbox', { name: 'Name des Rezepts' })).toBeVisible();
	await bereit(page);
	const id = page.url().split('/').at(-2)!;
	await still(page);

	// Es geht im selben Entwurf weiter, es entsteht kein zweiter.
	await knopf('Aufnehmen').click();
	await page.waitForURL(`**/rezepte/${id}/aufnehmen`);
	await bereit(page);
	await knopf('Schneiden').click();
	await expect(page.locator('.text')).toContainText('Alles schneiden.');

	// Mitten in der Aufnahme in den Editor: „Fertig“ führt zurück, die Uhr läuft weiter.
	await knopf('Abbrechen').click();
	await knopf('Im Editor öffnen').click();
	const satz = page.getByRole('textbox', { name: 'Schritt 1', exact: true });
	await expect(satz).toHaveValue('Alles schneiden.');
	await bereit(page);
	await expect(knopf('Aufnehmen')).toHaveCount(0);
	await satz.fill('Alles ganz fein schneiden.');
	await knopf('Fertig').click();
	await page.waitForURL(`**/rezepte/${id}/aufnehmen`);
	await bereit(page);
	await expect(page.locator('.text')).toContainText('Alles ganz fein schneiden.');
	await expect(page.getByRole('timer')).toBeVisible();

	await knopf('Beenden').click();
	await knopf('Bearbeiten').click();
	await expect(satz).toHaveValue('Alles ganz fein schneiden.');
	await bereit(page);
	await page.getByRole('button', { name: 'Zurück: Aufnahme' }).click();
	await page.waitForURL(`**/rezepte/${id}/aufnehmen`);
	await bereit(page);
	await knopf('Weiter').click();
	await page.getByRole('textbox', { name: 'Name' }).fill('Feines e2e');
	await knopf('Fertig').click();
	await page.waitForURL(`**/rezepte/${id}`);
	await expect(page.getByRole('heading', { level: 1, name: 'Feines e2e' })).toBeVisible();
	await bereit(page);

	// Ein fertiges Rezept: Hinter „…“ geht es zum Nachkochen.
	await oeffnen(page, `/rezepte/${id}/bearbeiten`);
	await expect(knopf('Aufnehmen')).toHaveCount(0);
	await knopf('Mehr').click();
	await expect(page.getByRole('menuitem', { name: 'Beim Kochen aufnehmen' })).toBeVisible();
	await page.keyboard.press('Escape');
	await oeffnen(page, '/rezepte');
	await expect(page.getByRole('heading', { name: 'Entwürfe' })).toHaveCount(0);
	await loeschen(page, id);
});
