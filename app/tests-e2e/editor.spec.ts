/**
 * Der Rezepteditor (docs/oberflaeche-rezepteditor.md): vom leeren Rezept
 * bis „Fertig“, der Zeitplan und das Zurückholen einer Fassung. Verlauf,
 * Zusammenführen und Nachholen ohne Netz prüft Vitest
 * (tests/rezept_editor.test.ts).
 */
import { bereit, expect, neu_laden, oeffnen, still, test, testname } from './hilfen';
import type { Page } from '@playwright/test';

/** Ein kleines echtes Bild, damit der Browser es verkleinern kann. */
const FOTO = {
	name: 'foto.png',
	mimeType: 'image/png',
	buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4EaWBFTEMLQkAZKhSgU2VHoYAAAAASUVORK5CYII=', 'base64')
};

async function neues_rezept(page: Page): Promise<string> {
	await oeffnen(page, '/rezepte');
	await page.getByRole('button', { name: 'Neues Rezept' }).filter({ visible: true }).click();
	await page.waitForURL('**/bearbeiten');
	await bereit(page);
	return page.url().split('/').at(-2)!;
}
const satz = (page: Page, nr: number) => page.getByRole('textbox', { name: `Schritt ${nr}`, exact: true });
const schritte = (page: Page) => page.getByRole('navigation', { name: 'Schritte' }).getByRole('button', { name: /^Schritt \d+:/ });
const fertig = (page: Page) => page.getByRole('button', { name: 'Fertig', exact: true }).filter({ visible: true }).last();
async function aus_menue(page: Page, was: string) {
	await page.getByRole('button', { name: 'Mehr', exact: true }).click();
	await page.getByRole('menuitem', { name: was }).click();
}
async function loeschen(page: Page, id: string) {
	// Erst hinaus: Der offene Editor würde das gelöschte Rezept noch einmal holen.
	await oeffnen(page, '/rezepte');
	await still(page);
	// Aus der Seite heraus: `page.request` schickt keine Herkunft mit, das lehnt der CSRF-Schutz ab.
	expect(await page.evaluate(async (weg) => (await fetch(weg, { method: 'DELETE' })).status, `/rezepte/${id}/dokument`)).toBe(204);
}

test('Neues Rezept: Verb, getippter Satz, Foto, Zeit, umsortieren, fertig', async ({ page }) => {
	test.setTimeout(75_000); // Der ganze Weg in einem Zug, in WebKit gut 30 Sekunden.
	const titel = testname('Tomatensoße');
	const id = await neues_rezept(page);
	await page.getByRole('textbox', { name: 'Name des Rezepts' }).fill(titel);

	// Aus Verb und Zutaten wird der Satz.
	await page.getByRole('button', { name: 'Schneiden' }).click();
	await expect(satz(page, 1)).toHaveValue('Alles schneiden.');
	await page.getByRole('button', { name: 'Zutat', exact: true }).click();
	const zutat = page.getByRole('dialog', { name: 'Zutat' });
	await zutat.getByRole('combobox', { name: 'Zutat' }).fill('2 Zwie');
	await zutat.getByRole('option', { name: /Zwiebeln/ }).click();
	await expect(zutat.getByRole('textbox', { name: /^Menge Zwiebeln/ })).toHaveValue('2');
	await zutat.getByRole('button', { name: 'Fertig' }).click();
	await expect(zutat).toBeHidden();
	await expect(satz(page, 1)).toHaveValue('Zwiebeln schneiden.');

	await page.locator('input[data-mediathek]').first().setInputFiles(FOTO);
	await expect(page.getByRole('img', { name: 'Foto zu Schritt 1' })).toBeVisible();

	// Enter am Ende: nächster Schritt. Getipptes wird Zeilen.
	await satz(page, 1).focus();
	await satz(page, 1).press('End');
	await satz(page, 1).press('Enter');
	await expect(satz(page, 2)).toBeFocused();
	await page.keyboard.type('800 g Tomaten dazugeben, 45 Minuten köcheln.');
	await page.keyboard.press('Enter');
	await expect(satz(page, 3)).toBeFocused();
	await page.keyboard.type('Abschmecken.');
	await schritte(page).nth(1).click();
	await expect(satz(page, 2)).toHaveValue('Tomaten dazugeben, 45 Minuten köcheln.');
	const zeilen = page.getByRole('list', { name: 'Zu diesem Schritt' });
	await expect(zeilen).toContainText('800 g');
	await zeilen.getByRole('button', { name: /^Zeit/ }).click();
	const zeit = page.getByRole('dialog', { name: 'Zeit' });
	await zeit.getByRole('button', { name: 'Mehr' }).click();
	await zeit.getByRole('button', { name: 'Fertig' }).click();
	await expect(zeit).toBeHidden();
	await expect(satz(page, 2)).toHaveValue('Tomaten dazugeben, 50 Minuten köcheln.');

	// Umsortieren mit der Tastatur, zurücknehmen, wiederholen.
	await schritte(page).nth(2).focus();
	await page.keyboard.press('Alt+ArrowUp');
	await expect(schritte(page).nth(1)).toHaveAccessibleName('Schritt 2: Abschmecken');
	await page.getByRole('button', { name: 'Rückgängig' }).click();
	await expect(schritte(page).nth(2)).toHaveAccessibleName('Schritt 3: Abschmecken');
	await page.getByRole('button', { name: 'Wiederholen' }).click();
	await expect(schritte(page).nth(1)).toHaveAccessibleName('Schritt 2: Abschmecken');

	await fertig(page).click();
	await expect(page.getByRole('heading', { level: 1, name: titel })).toBeVisible();
	await neu_laden(page);
	await expect(page.getByRole('img', { name: 'Foto zu Schritt 1' })).toBeVisible();
	await expect(page.getByText('Tomaten dazugeben, 50 Minuten köcheln.')).toBeVisible();
	await expect(page.getByRole('list', { name: 'Im Schritt' }).filter({ hasText: '50 Min.' })).toContainText('800 g Tomaten');
	await loeschen(page, id);
});

test('Ein leeres neues Rezept bleibt nicht liegen', async ({ page }) => {
	// `page.request` meldet einen 404 nicht in der Konsole, die Seite selbst soll keinen auslösen.
	const id = await neues_rezept(page);
	await page.getByRole('button', { name: 'Zurück', exact: true }).click();
	await page.waitForURL('**/rezepte');
	expect((await page.request.get(`/rezepte/${id}/dokument`)).status()).toBe(404);
});

test('Zeitplan: rechnet von der Essenszeit zurück, nebeneinander spart Zeit', async ({ page }) => {
	const id = await neues_rezept(page);
	await page.getByRole('textbox', { name: 'Name des Rezepts' }).fill(testname('Plan'));
	await satz(page, 1).focus();
	for (const t of ['60 Minuten köcheln.', '20 Minuten Reis kochen.', '10 Minuten anrichten.']) {
		await page.keyboard.type(t);
		await page.keyboard.press('Enter');
	}
	await aus_menue(page, 'Zeitplan');
	await page.getByLabel('Essen um').fill('19:00');
	await page.getByLabel('Essen um').blur();
	const reis = page.getByRole('button', { name: /Reis kochen/ });
	await expect(page.getByRole('button', { name: /17:30/ })).toHaveAccessibleName(/köcheln/);
	const zeit = page.getByRole('dialog', { name: 'Zeit' });
	await reis.click();
	// Am Telefon öffnet ein Tipp das Blatt. In den Spuren wählt er aus, der zweite öffnet es.
	if ((await reis.getAttribute('aria-pressed')) !== null) await reis.click();
	await zeit.getByRole('switch', { name: 'Gleichzeitig mit dem vorigen' }).click();
	await zeit.getByRole('button', { name: 'Fertig' }).click();
	await expect(zeit).toBeHidden();
	await expect(page.getByRole('button', { name: /17:50/ })).toHaveAccessibleName(/köcheln/);
	await expect(reis).toHaveAccessibleName(/18:30/);
	await loeschen(page, id);
});

test('Fassung ansehen und zurückholen', async ({ page }) => {
	const id = await neues_rezept(page);
	await page.getByRole('textbox', { name: 'Name des Rezepts' }).fill(testname('Fassung'));
	await satz(page, 1).fill('Sanft rühren.');
	await expect.poll(async () => (await (await page.request.get(`/rezepte/${id}/dokument`)).json()).dokument.schritte[0]?.text).toBe('Sanft rühren.');
	const { dokument } = await (await page.request.get(`/rezepte/${id}/dokument`)).json();
	// Eine Fassung entsteht sonst erst nach einer halben Stunde.
	await page.request.post(`/rezepte/${id}/fassungen`, { data: { dokument } });
	await satz(page, 1).fill('Kräftig rühren.');

	await aus_menue(page, 'Fassungen');
	await page.getByRole('button', { name: /^Nicht übernommen/ }).click();
	const blatt = page.getByRole('dialog', { name: 'Nicht übernommen' });
	await expect(blatt.locator('del')).toHaveText('Kräftig');
	await expect(blatt.locator('ins')).toHaveText('Sanft');
	await blatt.getByRole('button', { name: 'Zurückholen' }).click();
	await expect(satz(page, 1)).toHaveValue('Sanft rühren.');
	await loeschen(page, id);
});
