/**
 * Am Rechner (2026-12-27): Zwischen Drücken und Loslassen liegt Zeit, ein
 * Doppelklick kommt schnell, und die Tastatur bedient alles. Nur im Projekt
 * `mac`, am Telefon gibt es weder Maus noch Kürzel.
 */
import { bereit, expect, oeffnen, still, test } from './hilfen';
import type { Page } from '@playwright/test';

test.skip(({ isMobile }) => isMobile, 'nur mit Maus und Tastatur');

/** So lange drückt eine Hand. */
const HAND = { delay: 90 };
const satz = (page: Page, nr: number) => page.getByRole('textbox', { name: `Schritt ${nr}`, exact: true });

async function neues_rezept(page: Page) {
	await oeffnen(page, '/rezepte');
	await page.getByRole('button', { name: 'Neues Rezept' }).filter({ visible: true }).click();
	await expect(page.getByRole('textbox', { name: 'Name des Rezepts' })).toBeVisible();
	await bereit(page);
	const id = page.url().split('/').at(-2)!;
	return async () => {
		await oeffnen(page, '/rezepte');
		await still(page);
		await page.evaluate((weg) => fetch(weg, { method: 'DELETE' }), `/rezepte/${id}/dokument`);
	};
}

test('Im Editor trifft der erste Klick nach dem Tippen', async ({ page }) => {
	const aufraeumen = await neues_rezept(page);
	await satz(page, 1).click();
	await page.keyboard.type('500 g Mehl sieben, 100 g Butter unterrühren');
	// Mit dem Klick verlässt der Cursor den Satz, aus den Mengen werden Zeilen, und alles darunter rutscht.
	await page.getByRole('button', { name: 'Zutat', exact: true }).click(HAND);
	const blatt = page.getByRole('dialog', { name: 'Zutat' });
	await expect(blatt).toBeVisible();

	// Dasselbe im Blatt: „Fertig“ rückt, sobald Menge und Einheit aufklappen.
	await blatt.getByRole('combobox', { name: 'Zutat' }).fill('2 Eier');
	await blatt.getByRole('button', { name: 'Fertig' }).click(HAND);
	await expect(blatt).toBeHidden();
	await expect(page.getByRole('list', { name: 'Zu diesem Schritt' }).getByRole('listitem')).toHaveCount(3);
	await aufraeumen();
});

test('Ein Blatt zeigt gleich, was eben noch getippt wurde', async ({ page }) => {
	const aufraeumen = await neues_rezept(page);
	await satz(page, 1).click();
	await page.keyboard.type('Bei 180 °C Umluft 20 Minuten backen');
	await page.getByRole('button', { name: 'Hitze', exact: true }).click(HAND);
	const hitze = page.getByRole('dialog', { name: 'Hitze' });
	await expect(hitze.getByRole('textbox', { name: 'Temperatur in Grad' })).toHaveValue('180');
	await expect(hitze.getByRole('radio', { name: 'Umluft' })).toHaveAttribute('aria-checked', 'true');
	await aufraeumen();
});

test('„Teilen“ schneidet dort, wo der Cursor stand, auch wenn die Mengen inzwischen heraus sind', async ({ page }) => {
	const aufraeumen = await neues_rezept(page);
	await satz(page, 1).click();
	await page.keyboard.type('500 g Mehl sieben, 100 g Butter unterrühren');
	for (let i = 0; i < ' 100 g Butter unterrühren'.length; i++) await page.keyboard.press('ArrowLeft');
	await page.getByRole('button', { name: 'Schritt 1, mehr' }).last().click(HAND);
	await page.getByRole('menuitem', { name: 'Teilen' }).click(HAND);
	await expect(satz(page, 2)).toHaveValue('Butter unterrühren');
	await aufraeumen();
});

test('Ein Doppelklick öffnet ein Blatt und schließt es nicht gleich wieder', async ({ page }) => {
	const aufraeumen = await neues_rezept(page);
	await satz(page, 1).fill('Nudeln kochen');
	await page.getByRole('button', { name: 'Hitze', exact: true }).dblclick({ delay: 60 });
	const blatt = page.getByRole('dialog', { name: 'Hitze' });
	await page.waitForTimeout(600);
	await expect(blatt).toBeVisible();

	// Cmd+Z nimmt nichts zurück, was hinter dem Blatt liegt.
	await page.keyboard.press('ControlOrMeta+z');
	await page.keyboard.press('Escape');
	await expect(blatt).toBeHidden();
	await expect(satz(page, 1)).toHaveValue('Nudeln kochen');
	await aufraeumen();
});

test('„Rückgängig“ und „Wiederholen“ gleich nach dem Tippen verlieren keine Menge', async ({ page }) => {
	const aufraeumen = await neues_rezept(page);
	await satz(page, 1).click();
	await page.keyboard.type('Teig ruhen lassen, dann 500 g Mehl unterkneten');
	const zeilen = page.getByRole('list', { name: 'Zu diesem Schritt' }).getByRole('listitem');
	await page.getByRole('button', { name: 'Rückgängig' }).click(HAND);
	await expect(zeilen).toHaveCount(0);
	await expect(satz(page, 1)).toHaveValue('Teig ruhen lassen, dann 500 g Mehl unterkneten');
	await page.getByRole('button', { name: 'Wiederholen' }).click(HAND);
	await expect(zeilen).toHaveCount(1);
	await expect(satz(page, 1)).toHaveValue('Teig ruhen lassen, dann Mehl unterkneten');
	await aufraeumen();
});

test('Mehrmals „+“ an derselben Stelle bucht immer dieselbe Ware', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	const zeile = page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Mehr Kartoffeln', exact: true }) });
	const nachschub = page.getByRole('region', { name: 'Braucht Nachschub' });
	await expect(nachschub.getByRole('listitem')).toHaveCount(3);
	// Mit dem ersten fehlen die Kartoffeln nicht mehr. Die Zeile oben bleibt trotzdem, sonst rückte alles hoch.
	const { x, y, width, height } = (await page.getByRole('button', { name: 'Mehr Kartoffeln' }).boundingBox())!;
	for (let i = 0; i < 4; i++) {
		await page.mouse.click(x + width / 2, y + height / 2, HAND);
		await page.waitForTimeout(350);
	}
	await expect(zeile.locator('.steuerung .menge')).toHaveText(/^4/);
	await expect(nachschub.getByRole('listitem')).toHaveCount(3);
	// Hat eine Weile niemand getippt, ordnet es sich.
	await expect(nachschub.getByRole('listitem')).toHaveCount(2, { timeout: 8000 });

	const weniger = page.getByRole('button', { name: 'Weniger Kartoffeln' });
	for (let i = 0; i < 4; i++) {
		await weniger.click(HAND);
		await still(page);
	}
	await expect(weniger).toBeDisabled();
});

test('Mit den Pfeilen durch Umschalter und Rezepte, mit Umschalt markieren sie nur', async ({ page }) => {
	await oeffnen(page, '/liste');
	const laden = page.getByRole('radiogroup', { name: 'Laden', exact: true });
	await laden.getByRole('radio').first().focus();
	await page.keyboard.press('ArrowRight');
	await expect(laden.getByRole('radio').nth(1)).toHaveAttribute('aria-checked', 'true');
	await expect(laden.getByRole('radio').nth(1)).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(laden.getByRole('radio').first()).toHaveAttribute('aria-checked', 'true');

	// Wo ein zweiter Klick die Wahl wieder aufhebt, nimmt der Pfeil sie nicht weg.
	const aufraeumen = await neues_rezept(page);
	await satz(page, 1).fill('Backen');
	await page.getByRole('button', { name: 'Hitze', exact: true }).click(HAND);
	const blatt = page.getByRole('dialog', { name: 'Hitze' });
	await blatt.getByRole('radio', { name: 'Ofen' }).click();
	const arten = blatt.getByRole('radiogroup', { name: 'Betriebsart' }).getByRole('radio');
	await arten.nth(1).click();
	await arten.first().focus();
	await page.keyboard.press('ArrowDown');
	await expect(arten.nth(1)).toBeFocused();
	await expect(arten.nth(1)).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('Escape');
	await aufraeumen();

	await oeffnen(page, '/rezepte');
	await page.getByRole('navigation', { name: 'Alle Rezepte' }).getByRole('link', { name: /^Lasagne/ }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Lasagne' })).toBeVisible();
	const hier = page.url();
	await page.keyboard.press('Shift+ArrowDown');
	await page.waitForTimeout(300);
	expect(page.url()).toBe(hier);
	await page.keyboard.press('ArrowDown');
	await expect(page).not.toHaveURL(hier);
});

test('Bei offenem Menü rollt nichts, und Kopf und Navigation bleiben, wo sie sind', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 420 });
	await oeffnen(page, '/vorrat');
	await page.mouse.move(700, 300);
	await page.mouse.wheel(0, 260);
	await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
	// Im niedrigen Fenster schrumpft die Leiste beim ersten Rollen.
	await page.locator('.navigation.klein').evaluate(async (leiste) => {
		await Promise.all(leiste.getAnimations().map((bewegung) => bewegung.finished));
	});
	const lage = () => page.evaluate(() => [scrollY, document.querySelector('.navigation')!.getBoundingClientRect().top]);
	const vorher = await lage();
	await page.getByRole('main').getByRole('listitem').filter({ visible: true }).nth(4).click({ button: 'right' });
	await expect(page.getByRole('menu')).toBeVisible();
	await page.mouse.wheel(0, 200);
	await page.waitForTimeout(300);
	expect(await lage()).toEqual(vorher);
	await page.keyboard.press('Escape');
});

test('Gedruckt steht nur das Rezept da, über die ganze Breite', async ({ page }) => {
	await oeffnen(page, '/rezepte');
	await page.getByRole('navigation', { name: 'Alle Rezepte' }).getByRole('link', { name: /^Lasagne/ }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Lasagne' })).toBeVisible();
	await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
	await expect(page.getByRole('navigation')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Kochen' })).toBeHidden();
	await expect(page.getByRole('group', { name: 'Portionen' }).getByText('4 Portionen')).toBeVisible();
	const blatt = await page.evaluate(() => {
		const titel = document.querySelector('h1')!;
		const breit = document.querySelector('ol')!.getBoundingClientRect().width;
		return { voll: breit > innerWidth * 0.9, farbe: getComputedStyle(titel).color };
	});
	// Und dunkel auf weiß, auch wenn das Gerät dunkel eingestellt ist.
	expect(blatt).toEqual({ voll: true, farbe: 'rgb(28, 28, 30)' });
});
