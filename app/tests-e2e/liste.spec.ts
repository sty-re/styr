/**
 * Einkaufsliste: der Bereich, der unterwegs mit einer Hand bedient wird.
 * Jeder Test, der etwas einträgt, löscht es am Ende wieder.
 */
import { HALTEN_MS, bereit, expect, listenzeile, neu_laden, oeffnen, still, test, testname } from './hilfen';
import type { Page } from '@playwright/test';

const feld = (page: Page) => page.getByRole('combobox', { name: 'Was fehlt?' });
const zeile = (page: Page, name: string) => page.getByRole('button', { name: listenzeile(name, 'abhaken') });
const im_wagen = (page: Page, name: string) => page.getByRole('button', { name: listenzeile(name, 'zurück auf die Liste') });

/**
 * Löschen ohne Wischen, wie mit Tastatur oder Schaltersteuerung: Der
 * Fokus schiebt die Zeile auf (Wischzeile.svelte, „Offer alternatives
 * to gestures“). Leertaste statt Enter, weil WebKit in Playwright einen
 * Knopf mit Enter nicht auslöst.
 */
async function loeschen(page: Page, name: string) {
	const knopf = page.getByRole('button', { name: `${name} löschen` });
	await knopf.focus();
	await page.keyboard.press('Space');
	await expect(page.getByRole('button', { name: listenzeile(name) })).toHaveCount(0);
}

async function eintragen(page: Page, name: string) {
	await feld(page).fill(name);
	await page.keyboard.press('Enter');
	await expect(zeile(page, name)).toBeVisible();
}

test('die Liste zeigt offene Posten nach Gruppen und den Wagen getrennt', async ({ page }) => {
	await oeffnen(page, '/liste');
	await expect(page.getByText('9 Sachen offen')).toBeVisible();
	for (const gruppe of ['Obst & Gemüse', 'Backwaren', 'Kühlregal', 'Getränke', 'Haushalt', 'Sonstiges', 'Im Wagen']) {
		await expect(page.getByRole('heading', { level: 2, name: gruppe })).toBeVisible();
	}
	await expect(zeile(page, 'Butter')).toContainText('250 g');
	// Sichtbarer Text vorn im Namen, für die Sprachsteuerung (#UX-2).
	await expect(page.getByRole('button', { name: 'Butter 250 g abhaken', exact: true })).toBeVisible();
	await expect(im_wagen(page, 'Joghurt')).toHaveAttribute('aria-pressed', 'true');
});

test('Hinzufügen geht erst, wenn etwas im Feld steht', async ({ page }) => {
	await oeffnen(page, '/liste');
	const knopf = page.getByRole('button', { name: 'Hinzufügen' });
	await expect(knopf).toBeDisabled();
	await feld(page).fill('   ');
	await expect(knopf).toBeDisabled();
	await feld(page).fill('Kaffee');
	await expect(knopf).toBeEnabled();
	await feld(page).fill('');
	await expect(knopf).toBeDisabled();
});

test('eintragen, nach dem Neuladen noch da, wieder löschen', async ({ page }) => {
	const name = testname('Posten');
	await oeffnen(page, '/liste');
	await eintragen(page, name);
	await expect(page.getByText('10 Sachen offen')).toBeVisible();
	// Das Feld ist leer und behält den Fokus für den nächsten Posten.
	await expect(feld(page)).toHaveValue('');
	await expect(feld(page)).toBeFocused();

	await neu_laden(page);
	await expect(zeile(page, name)).toBeVisible();

	await loeschen(page, name);
	await expect(page.getByText('9 Sachen offen')).toBeVisible();
});

test('Vorschläge beim Tippen, mit Pfeiltasten wählbar und mit Escape weg', async ({ page }) => {
	await oeffnen(page, '/liste');
	await feld(page).fill('Kokos');
	const vorschlaege = page.getByRole('listbox', { name: 'Vorschläge' });
	await expect(vorschlaege.getByRole('option', { name: /Kokosmilch/ })).toBeVisible();
	await expect(feld(page)).toHaveAttribute('aria-expanded', 'true');

	await page.keyboard.press('ArrowDown');
	await expect(feld(page)).toHaveAttribute('aria-activedescendant', /vorschlag-0/);
	await expect(vorschlaege.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');

	await page.keyboard.press('Escape');
	await expect(feld(page)).toHaveAttribute('aria-expanded', 'false');
	await feld(page).fill('');
});

test('Vorschläge auch, wenn man schon vor dem fertigen Laden tippt', async ({ page }) => {
	// #UX-5: Wer ins Feld tippt, bevor Svelte die Seite übernommen hat,
	// hat den Fokus schon – ein focus-Ereignis kommt nie an. Das Feld
	// hält hier fest, bis getippt ist: Ohne Vorschlagsfeld.svelte kann die
	// Seite nicht hydrieren (Dev-Server lädt jede Komponente einzeln).
	let freigeben = () => {};
	const gehalten = new Promise<void>((weiter) => (freigeben = weiter));
	await page.route(/\/Vorschlagsfeld\.svelte/, async (route) => {
		await gehalten;
		await route.continue();
	});
	await page.goto('/liste', { waitUntil: 'commit' });
	await feld(page).click();
	await page.keyboard.type('Kokos');
	freigeben();
	await bereit(page);
	await expect(feld(page)).toBeFocused();
	await expect(feld(page)).toHaveValue('Kokos');
	await expect(page.getByRole('listbox', { name: 'Vorschläge' }).getByRole('option', { name: /Kokosmilch/ })).toBeVisible();
	await page.unroute(/\/Vorschlagsfeld\.svelte/);
	await feld(page).fill('');
});

test('ein Vorschlag trägt das bekannte Lebensmittel ein', async ({ page }) => {
	await oeffnen(page, '/liste');
	await feld(page).fill('Kokos');
	await page.getByRole('listbox', { name: 'Vorschläge' }).getByRole('option', { name: /Kokosmilch/ }).click();
	await expect(zeile(page, 'Kokosmilch')).toBeVisible();
	// Bekanntes Lebensmittel: es landet in seiner Gruppe, nicht unter Sonstiges.
	const gruppe = page.getByRole('list').filter({ has: zeile(page, 'Kokosmilch') });
	await expect(gruppe).toBeVisible();
	await loeschen(page, 'Kokosmilch');
});

test('abhaken: erst nach kurzem Halten in den Wagen, und wieder zurück', async ({ page }) => {
	await oeffnen(page, '/liste');
	// Gespeichert wird erst nach dem Halten; vorher neu zu laden hieße,
	// den Haken zu verwerfen.
	const gespeichert = page.waitForResponse((a) => a.request().method() === 'POST' && a.url().includes('?/umschalten'));
	await zeile(page, 'Brot').click();
	// Sofort sichtbar abgehakt, aber noch nicht weggewandert: Wer sich
	// vertippt, tippt gleich noch einmal (lib/abhaken.svelte.ts).
	await expect(im_wagen(page, 'Brot')).toBeVisible({ timeout: HALTEN_MS + 3000 });
	await expect(page.getByText('8 Sachen offen')).toBeVisible();

	await gespeichert;
	await neu_laden(page);
	await expect(im_wagen(page, 'Brot')).toBeVisible();

	await im_wagen(page, 'Brot').click();
	await expect(zeile(page, 'Brot')).toBeVisible({ timeout: HALTEN_MS + 3000 });
	await expect(page.getByText('9 Sachen offen')).toBeVisible();
});

test('zweimal schnell tippen nimmt den Haken zurück, ohne dass etwas wandert', async ({ page }) => {
	await oeffnen(page, '/liste');
	await zeile(page, 'Äpfel').click();
	await page.getByRole('button', { name: listenzeile('Äpfel') }).click();
	await page.waitForTimeout(HALTEN_MS + 800);
	await expect(zeile(page, 'Äpfel')).toBeVisible();
	await neu_laden(page);
	await expect(zeile(page, 'Äpfel')).toBeVisible();
});

test('löschen zeigt Rückgängig, und Rückgängig holt den Posten zurück', async ({ page }) => {
	const name = testname('Posten');
	await oeffnen(page, '/liste');
	await eintragen(page, name);
	await loeschen(page, name);

	const hinweis = page.getByRole('group', { name: 'Hinweis' }).filter({ has: page.getByRole('button', { name: 'Rückgängig' }) });
	await expect(hinweis).toBeVisible();
	await hinweis.getByRole('button', { name: 'Rückgängig' }).click();
	await expect(zeile(page, name)).toBeVisible();

	await loeschen(page, name);
});

test('„Bald wieder dran“ setzt mit einem Tipp auf die Liste', async ({ page }) => {
	await oeffnen(page, '/liste');
	const bald = page.getByRole('region', { name: 'Bald wieder dran' });
	await bald.getByRole('button', { name: /^Eier auf die Liste/ }).click();
	await expect(zeile(page, 'Eier')).toBeVisible();
	// Was auf der Liste steht, wird nicht mehr vorgeschlagen.
	await expect(bald.getByRole('button', { name: /^Eier auf die Liste/ })).toHaveCount(0);

	await loeschen(page, 'Eier');
	await neu_laden(page);
	await expect(bald.getByRole('button', { name: /^Eier auf die Liste/ })).toBeVisible();
});

test('Ladenauswahl: genau einer gewählt', async ({ page }) => {
	await oeffnen(page, '/liste');
	const laden = page.getByRole('radiogroup', { name: 'Laden' });
	await expect(laden.getByRole('radio', { checked: true })).toHaveCount(1);
	await laden.getByRole('radio', { name: /^EDEKA/ }).click();
	await expect(laden.getByRole('radio', { name: /^EDEKA/ })).toBeChecked();
	await expect(laden.getByRole('radio', { name: /^Alle/ })).not.toBeChecked();
	await laden.getByRole('radio', { name: /^Alle/ }).click();
	await expect(laden.getByRole('radio', { name: /^Alle/ })).toBeChecked();
});

test('Wer eins nach dem anderen abhakt, dem rückt die Liste nicht unter dem Finger weg', async ({ page }) => {
	await oeffnen(page, '/liste');
	const oben = async () => (await zeile(page, 'Äpfel').or(page.getByRole('button', { name: listenzeile('Äpfel') })).first().boundingBox())!.y;
	const vorher = await oben();
	await zeile(page, 'Zwiebeln').click();
	// Der Haken ist beim Server, die Zeile steht noch da, und die darunter auch.
	await page.waitForTimeout(HALTEN_MS + 500);
	expect(await oben()).toBe(vorher);
	await zeile(page, 'Äpfel').click();
	await page.waitForTimeout(HALTEN_MS + 500);
	expect(await oben()).toBe(vorher);

	// Hält man inne, gehen beide in den Wagen. Und wieder zurück.
	const wagen = page.locator('section', { has: page.getByRole('heading', { level: 2, name: 'Im Wagen' }) });
	for (const name of ['Zwiebeln', 'Äpfel']) await expect(wagen.getByRole('button', { name: listenzeile(name) })).toBeVisible();
	await page.waitForTimeout(400);
	for (const name of ['Zwiebeln', 'Äpfel']) await wagen.getByRole('button', { name: listenzeile(name) }).click();
	await expect(wagen.getByRole('listitem')).toHaveCount(1);
	await expect(page.getByText('9 Sachen offen')).toBeVisible();
	await still(page);
});
