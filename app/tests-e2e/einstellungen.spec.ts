/**
 * Einstellungen: Akzentfarbe je Person und der Schalter für die
 * Rezepte. Jeder Test stellt am Ende den Ausgangszustand wieder her.
 */
import { absetzen, bereit, expect, ist_grau, neu_laden, oeffnen, test } from './hilfen';
import type { Page } from '@playwright/test';

const akzent = (page: Page) =>
	page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--akzent').trim());

test('Akzentfarbe wählen: sofort sichtbar, nach dem Neuladen noch da', async ({ page }) => {
	await oeffnen(page, '/einstellungen');
	const farben = page.getByRole('form', { name: 'Akzentfarbe' });
	await expect(farben.getByRole('button')).toHaveCount(8);
	await expect(farben.getByRole('button', { name: 'Petrol' })).toHaveAttribute('aria-pressed', 'true');
	const vorher = await akzent(page);

	await farben.getByRole('button', { name: 'Beere' }).click();
	await expect(farben.getByRole('button', { name: 'Beere' })).toHaveAttribute('aria-pressed', 'true');
	await expect(farben.getByRole('button', { name: 'Petrol' })).toHaveAttribute('aria-pressed', 'false');
	await expect(page.locator('html')).toHaveAttribute('data-akzent', 'beere');
	await expect.poll(() => akzent(page)).not.toBe(vorher);

	// Gilt auf jeder Seite und kommt vom Server mit (kein Aufblitzen in Petrol).
	await oeffnen(page, '/liste');
	await expect(page.locator('html')).toHaveAttribute('data-akzent', 'beere');

	await oeffnen(page, '/einstellungen');
	await farben.getByRole('button', { name: 'Petrol' }).click();
	await expect(page.locator('html')).toHaveAttribute('data-akzent', 'petrol');
	await expect.poll(() => akzent(page)).toBe(vorher);
});

test('Schalter „Schritte abhaken“ schaltet und bleibt', async ({ page }) => {
	await oeffnen(page, '/einstellungen');
	const schalter = page.getByRole('switch', { name: 'Schritte abhaken' });
	const vorher = await schalter.isChecked();

	await schalter.click();
	await expect(schalter).toBeChecked({ checked: !vorher });
	await neu_laden(page);
	await expect(schalter).toBeChecked({ checked: !vorher });

	await schalter.click();
	await expect(schalter).toBeChecked({ checked: vorher });
});

test('Unterseiten öffnen sich und führen zurück', async ({ page }) => {
	// Innerhalb der App weiter, nicht mit goto neu laden: Nach „Zurück“
	// holt SvelteKit die Einstellungen frisch, und ein Neuladen mitten
	// hinein bricht das ab (preload_data_failed, kein Fehler von Styr).
	await oeffnen(page, '/einstellungen');
	for (const [link, titel] of [
		[/^Kalender-Abo/, 'Kalender-Abo'],
		[/^Kurzbefehle/, 'Kurzbefehle'],
		[/^Verbindungen/, 'Verbindungen'],
		[/^Lagerorte/, 'Lagerorte'],
		[/^Scanstationen/, 'Scanstationen']
	] as const) {
		await page.getByRole('main').getByRole('link', { name: link }).click();
		await bereit(page);
		await expect(page.getByRole('heading', { name: titel }).first()).toBeVisible();
		await page.getByRole('link', { name: /^Zurück/ }).first().click();
		await expect(page).toHaveURL(/\/einstellungen$/);
		await expect(page.getByRole('heading', { name: 'Akzentfarbe' })).toBeVisible();
		await bereit(page);
	}
});

test('ohne VAPID-Schlüssel keine Mitteilungen', async ({ page }) => {
	// e2e-server.sh startet ohne Schlüssel für Web Push.
	await oeffnen(page, '/einstellungen');
	await expect(page.getByRole('heading', { name: 'Kalender', exact: true })).toBeVisible();
	await expect(page.getByRole('main').getByRole('link', { name: /^Mitteilungen/ })).toHaveCount(0);
	await expect(page.getByText(/Mitteilungen kommen hier/)).toHaveCount(0);
	await oeffnen(page, '/einstellungen/mitteilungen');
	await expect(page).toHaveURL(/\/einstellungen$/);
});

test('Angemeldet als Ben, Abmelden sichtbar mit Erklärung', async ({ page }) => {
	await oeffnen(page, '/einstellungen');
	await expect(page.getByRole('main')).toContainText('Ben');
	await expect(page.getByRole('button', { name: 'Abmelden' })).toBeVisible();
	await expect(page.getByText(/Danach ist auf diesem Gerät eine neue Anmeldung nötig/)).toBeVisible();
});

test('Person entfernen und zurückholen (styr-intern #94)', async ({ page }) => {
	await oeffnen(page, '/einstellungen/personen');
	const main = page.getByRole('main');
	// Die eigene Zeile ist kein Knopf, die von Anna schon.
	await expect(main.getByRole('button', { name: /^Ben/ })).toHaveCount(0);
	await main.getByRole('button', { name: /^Anna/ }).click();

	const blatt = page.getByRole('dialog', { name: 'Anna' });
	await expect(blatt.getByRole('button', { name: 'Aus dem Haushalt entfernen …' })).toBeVisible();
	// Anna meldet sich über OIDC an: kein Link zum Passwort.
	await expect(blatt.getByRole('button', { name: /Passwort/ })).toHaveCount(0);
	await blatt.getByRole('button', { name: 'Aus dem Haushalt entfernen …' }).click();

	const rueckfrage = page.getByRole('dialog', { name: /Anna wird auf allen Geräten abgemeldet/ });
	// Am Telefon steht der Knopf dort, wo eben der andere war.
	await absetzen(page);
	await rueckfrage.getByRole('button', { name: 'Anna entfernen' }).click();

	await expect(main.getByRole('heading', { name: 'Entfernt' })).toBeVisible();
	await expect(main.getByRole('button', { name: /^Anna/ })).toHaveCount(0);
	await main.getByRole('button', { name: 'Zurückholen' }).click();

	await expect(main.getByRole('heading', { name: 'Entfernt' })).toHaveCount(0);
	await expect(main.getByRole('button', { name: /^Anna/ })).toBeVisible();
});

test('Lagerorte: hinzufügen, umbenennen, Vorauswahl, verschieben, entfernen', async ({ page }) => {
	await oeffnen(page, '/einstellungen/lagerorte');
	const main = page.getByRole('main');
	const namen = () => main.locator('.zeile .name').allInnerTexts();

	await main.getByRole('button', { name: 'Lagerort hinzufügen …' }).click();
	await page.getByRole('dialog', { name: 'Lagerort', exact: true }).getByRole('textbox').fill('Keller');
	await page.getByRole('dialog', { name: 'Lagerort', exact: true }).getByRole('button', { name: 'Hinzufügen' }).click();
	await expect(main.getByRole('button', { name: /^Keller/ })).toBeVisible();

	await main.getByRole('button', { name: /^Keller/ }).click();
	await page.getByRole('dialog', { name: '„Keller“' }).getByRole('button', { name: 'Umbenennen …' }).click();
	await page.getByRole('dialog', { name: 'Umbenennen' }).getByRole('textbox').fill('Kellerregal');
	await page.getByRole('dialog', { name: 'Umbenennen' }).getByRole('button', { name: 'Sichern' }).click();
	await expect(main.getByRole('button', { name: /^Kellerregal/ })).toBeVisible();

	await main.getByRole('button', { name: /^Kellerregal/ }).click();
	await page.getByRole('dialog', { name: '„Kellerregal“' }).getByRole('button', { name: 'Als Vorauswahl beim Eintragen' }).click();
	await expect(main.getByRole('button', { name: /^Kellerregal\s*Vorauswahl/ })).toBeVisible();
	await main.getByRole('button', { name: /^Küche/ }).click();
	await page.getByRole('dialog', { name: '„Küche“' }).getByRole('button', { name: 'Als Vorauswahl beim Eintragen' }).click();
	await expect(main.getByRole('button', { name: /^Küche\s*Vorauswahl/ })).toBeVisible();

	// Verschieben mit der Pfeiltaste am Griff: eine Zeile nach oben.
	await main.getByRole('button', { name: 'Bearbeiten' }).click();
	const vorher = await namen();
	expect(vorher.at(-2)).toBe('Kellerregal');
	await main.getByRole('button', { name: /„Kellerregal“ verschieben/ }).press('ArrowUp');
	await expect.poll(namen).toEqual([...vorher.slice(0, -3), 'Kellerregal', vorher.at(-3), 'Sonstiges']);
	await neu_laden(page);
	await main.getByRole('button', { name: 'Bearbeiten' }).click();
	await expect.poll(namen).toEqual([...vorher.slice(0, -3), 'Kellerregal', vorher.at(-3), 'Sonstiges']);

	// Leer: geht ohne Rückfrage weg. „Sonstiges“ hat kein Minus.
	await expect(main.getByRole('button', { name: /„Sonstiges“ entfernen/ })).toHaveCount(0);
	await main.getByRole('button', { name: '„Kellerregal“ entfernen' }).click();
	await expect.poll(namen).toEqual(vorher.filter((n) => n !== 'Kellerregal'));
});

test('„Zugriff einschränken“: Schon die Vorgabe lässt sich sichern', async ({ page }) => {
	await oeffnen(page, '/einstellungen/kurzbefehle');
	const main = page.getByRole('main');
	await main.getByRole('button', { name: 'Neuer Schlüssel …' }).click();
	const neu = page.getByRole('dialog', { name: 'Neuer Schlüssel' });
	await neu.getByLabel('Bereich').selectOption('haushalt');
	await neu.getByRole('button', { name: 'Anlegen', exact: true }).click();
	await main.getByRole('button', { name: 'Zugriff einschränken' }).click();
	const blatt = page.getByRole('dialog', { name: 'Home Assistant' });
	const sichern = blatt.getByRole('button', { name: 'Sichern' });
	await expect.poll(() => ist_grau(sichern)).toBe(false);
	await sichern.click();
	// Danach gibt es Freigaben, und ohne Änderung ist nichts mehr zu sichern.
	await main.getByRole('button', { name: 'Freigaben ändern' }).click();
	await expect.poll(() => ist_grau(sichern)).toBe(true);
	await blatt.getByRole('button', { name: 'Abbrechen' }).click();
	await expect(blatt).toBeHidden();
	await main.getByRole('button', { name: 'Widerrufen', exact: true }).click();
	await absetzen(page);
	await page.getByRole('button', { name: 'Schlüssel widerrufen' }).click();
	await expect(main.getByRole('button', { name: 'Widerrufen', exact: true })).toHaveCount(0);
});
