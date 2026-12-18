/**
 * Essensplan: heute oben, sieben Tage, „Noch besorgen“ darunter
 * (docs/oberflaeche-essen.md).
 */
import { bereit, expect, neu_laden, oeffnen, test, testname } from './hilfen';
import type { Page } from '@playwright/test';

/** Wochentag von heute in Berlin, wie Styr ihn schreibt („Dienstag“). */
const heute = () => new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'Europe/Berlin' }).format(new Date());

const tage = (page: Page) => page.getByRole('main').getByRole('list').first().locator(':scope > li');

test('die sieben Tage beginnen heute, mit der Lasagne', async ({ page }) => {
	await oeffnen(page, '/essen');
	await expect(page.getByText('4 Essen geplant')).toBeVisible();
	await expect(tage(page)).toHaveCount(7);
	await expect(tage(page).first()).toContainText(heute());
	await expect(tage(page).first().getByRole('link', { name: 'Lasagne' })).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Zeitraum' })).toContainText('Heute bis');
});

test('freie Tage laden zum Planen ein, belegte zu „noch etwas“', async ({ page }) => {
	await oeffnen(page, '/essen');
	await expect(page.getByRole('button', { name: 'Essen planen' })).toHaveCount(3);
	await expect(page.getByRole('button', { name: 'noch etwas' })).toHaveCount(4);
	await expect(page.getByRole('button', { name: 'Essen gehen aus dem Plan nehmen' })).toBeVisible();
});

test('vor und zurück um sieben Tage', async ({ page }) => {
	await oeffnen(page, '/essen');
	const zeitraum = page.getByRole('navigation', { name: 'Zeitraum' });
	await zeitraum.getByRole('link', { name: 'Sieben Tage weiter' }).click();
	await expect(page).toHaveURL(/woche=\d{4}-\d{2}-\d{2}/);
	await bereit(page);
	await expect(zeitraum).not.toContainText('Heute bis');
	await expect(tage(page).first().getByRole('link', { name: 'Lasagne' })).toHaveCount(0);

	await zeitraum.getByRole('link', { name: 'Sieben Tage zurück' }).click();
	await bereit(page);
	await expect(zeitraum).toContainText('Heute bis');
	await expect(tage(page).first().getByRole('link', { name: 'Lasagne' })).toBeVisible();
});

test('Planen klappt im Tag auf, schlägt Vergessenes vor, Abbrechen klappt zu', async ({ page }) => {
	await oeffnen(page, '/essen');
	// Übermorgen ist in den Testdaten frei. Fest über die Stelle, nicht über
	// den Knopf: Der verschwindet beim Aufklappen.
	const tag = tage(page).nth(2);
	await tag.getByRole('button', { name: 'Essen planen' }).click();

	await expect(tag.getByRole('combobox', { name: 'Rezept' })).toBeVisible();
	await expect(tag.getByRole('textbox', { name: 'Oder etwas anderes' })).toBeVisible();
	// Das Gedächtnis: lange nicht Gegessenes zuerst (lib/server/gedaechtnis.ts).
	await expect(tag.getByRole('list', { name: 'Lange nicht gegessen' }).getByRole('button', { name: /^Pfannkuchen .* planen, zuletzt vor/ })).toBeVisible();

	await tag.getByRole('button', { name: 'Abbrechen' }).click();
	await expect(tag.getByRole('combobox', { name: 'Rezept' })).toHaveCount(0);
	await expect(tag.getByRole('button', { name: 'Essen planen' })).toBeVisible();
});

test('etwas ohne Rezept eintragen und wieder herausnehmen', async ({ page }) => {
	const was = testname('Reste');
	await oeffnen(page, '/essen');
	// Übermorgen ist in den Testdaten frei. Fest über die Stelle, nicht über
	// den Knopf: Der verschwindet beim Aufklappen.
	const tag = tage(page).nth(2);
	await tag.getByRole('button', { name: 'Essen planen' }).click();
	await tag.getByRole('textbox', { name: 'Oder etwas anderes' }).fill(was);
	await tag.getByRole('button', { name: 'Eintragen' }).click();

	const herausnehmen = page.getByRole('button', { name: `${was} aus dem Plan nehmen` });
	await expect(herausnehmen).toBeVisible();
	await expect(page.getByText('5 Essen geplant')).toBeVisible();
	await neu_laden(page);
	await expect(herausnehmen).toBeVisible();

	await herausnehmen.click();
	await expect(herausnehmen).toHaveCount(0);
	await expect(page.getByText('4 Essen geplant')).toBeVisible();
});

test('„Noch besorgen“ rechnet Plan gegen Vorrat und Liste', async ({ page }) => {
	await oeffnen(page, '/essen');
	const besorgen = page.getByRole('region', { name: 'Noch besorgen' });
	const posten = (name: string) => besorgen.getByRole('listitem').filter({ hasText: new RegExp(`^${name}`) });
	await expect(posten('Käse')).toContainText('150 g');
	await expect(posten('Hackfleisch')).toContainText('zu wenig');
	await expect(posten('Hackfleisch')).toContainText('500 g da');
	await expect(posten('Butter')).toContainText('steht auf der Liste');
	// Was auf der Liste steht, zählt nicht mit: 9 Posten, 2 davon stehen schon drauf.
	await expect(besorgen.getByRole('button', { name: '7 Sachen auf die Liste' })).toBeVisible();
	await expect(besorgen.getByRole('button', { name: '5 Sachen sind schon da' })).toBeVisible();
});

test('ein geplantes Rezept führt zur Rezeptseite', async ({ page }) => {
	await oeffnen(page, '/essen');
	const link = tage(page).first().getByRole('link', { name: 'Lasagne' });
	// HIG-Standard 44 pt (#UX-3, vorher 24 pt): Der Link umfasst das Bild.
	const masse = await link.boundingBox();
	expect(masse!.height).toBeGreaterThanOrEqual(44);
	await link.click();
	await expect(page).toHaveURL(/\/rezepte\/[0-9a-f-]{36}$/);
	await expect(page.getByRole('heading', { level: 1, name: 'Lasagne' })).toBeVisible();
});
