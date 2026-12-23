/**
 * Rezepte lesen lassen (docs/ki.md), gegen den nachgebauten Anbieter aus
 * werkzeuge/ki-spielen.mjs: abfotografieren, nachsehen, einfügen,
 * sprechen, glätten. Was kaputte und bösartige Antworten anrichten, prüft
 * Vitest (tests/ki.test.ts).
 */
import { bereit, expect, oeffnen, still, test } from './hilfen';
import type { Page } from '@playwright/test';

const SEITE = 'werkzeuge/ki-beispiele/1-kochbuchseite.jpg';
const REZEPT = 'Pfannkuchen\n\nZutaten\n250 g Mehl\n3 Eier\n\nZubereitung\nMehl und Eier verrühren.\n10 Minuten ruhen lassen.';

async function neues_rezept(page: Page): Promise<string> {
	await oeffnen(page, '/rezepte');
	await page.getByRole('button', { name: 'Neues Rezept' }).filter({ visible: true }).click();
	await expect(name(page)).toBeVisible();
	await bereit(page);
	return page.url().split('/').at(-2)!;
}
const name = (page: Page) => page.getByRole('textbox', { name: 'Name des Rezepts' });
const satz = (page: Page, nr: number) => page.getByRole('textbox', { name: `Schritt ${nr}`, exact: true });
const schritte = (page: Page) => page.getByRole('navigation', { name: 'Schritte' }).getByRole('button', { name: /^Schritt \d+:/ });
const rueckgaengig = (page: Page) => page.getByRole('button', { name: 'Rückgängig' });
const lesen = async (page: Page, id: string) => (await (await page.request.get(`/rezepte/${id}/dokument`)).json()).dokument;
async function loeschen(page: Page, id: string) {
	await oeffnen(page, '/rezepte');
	await still(page);
	expect(await page.evaluate(async (weg) => (await fetch(weg, { method: 'DELETE' })).status, `/rezepte/${id}/dokument`)).toBe(200);
}
/** Fügt Text ein, wie es die Zwischenablage täte. Die echte gibt WebKit im Test nicht her. */
const einfuegen = (page: Page, feld: 'name' | 'satz', text: string) =>
	(feld === 'name' ? name(page) : satz(page, 1)).evaluate((el, t) => {
		const daten = new DataTransfer();
		daten.setData('text/plain', t);
		el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: daten, bubbles: true, cancelable: true }));
	}, text);
/** Beim ersten Mal sagt der Editor, wohin es geht. Welcher Test zuerst dran ist, ist gleich. */
async function wenn_gefragt(page: Page, knopf: string, dann: () => Promise<unknown>) {
	const frage = page.getByRole('dialog').getByRole('button', { name: knopf, exact: true });
	const e = await Promise.race([frage.waitFor().then(() => 'frage'), dann().then(() => 'dann')]).catch(() => 'dann');
	if (e === 'frage') await frage.click();
}

test('Rezept abfotografieren: lesen, nachsehen, bestätigen, zurücknehmen, fertig', async ({ page }) => {
	test.setTimeout(60_000);
	const id = await neues_rezept(page);
	await page.getByRole('button', { name: 'Foto', exact: true }).click();
	await expect(page.getByRole('menuitem', { name: 'Foto fürs Rezept' })).toBeVisible();
	await page.getByRole('menuitem', { name: 'Rezept abfotografieren' }).click();
	const blatt = page.getByRole('dialog', { name: 'Rezept abfotografieren' });
	await page.locator('input[data-seiten]').setInputFiles([SEITE, SEITE]);
	await expect(blatt.getByRole('img')).toHaveCount(2);
	await blatt.getByRole('button', { name: 'Seite 2 entfernen' }).click();
	await blatt.getByRole('button', { name: 'Lesen', exact: true }).click();

	await expect(satz(page, 1)).toHaveValue('Mehl, Milch, Eier und Salz glatt rühren.');
	await expect(schritte(page)).toHaveCount(6);
	await expect(schritte(page).nth(0)).toHaveAccessibleName(/bitte nachsehen/);
	await expect(schritte(page).nth(1)).not.toHaveAccessibleName(/bitte nachsehen/);

	// Ein Rückgängig: wieder leer, mit dem Namen vorn. Wiederholen bringt alles samt Vermerken.
	await rueckgaengig(page).click();
	await expect(name(page)).toHaveValue('');
	await expect(satz(page, 1)).toHaveValue('');
	await expect(rueckgaengig(page)).toBeDisabled();
	await page.getByRole('button', { name: 'Wiederholen' }).click();
	await schritte(page).nth(0).click();

	// Bestätigen, ändern: Beides nimmt den Vermerk.
	await page.getByRole('button', { name: 'Milch stimmt' }).click();
	await expect(schritte(page).nth(0)).not.toHaveAccessibleName(/bitte nachsehen/);
	await schritte(page).nth(3).click();
	await expect(page.getByText('Schlecht zu lesen', { exact: true })).toBeVisible();
	await satz(page, 4).press('End');
	await satz(page, 4).pressSequentially(' Wenden.');
	await expect(page.getByText('Schlecht zu lesen', { exact: true })).toBeHidden();

	// „Fertig“ zeigt erst, was noch offen ist. Danach gilt es.
	const fertig = page.getByRole('button', { name: 'Fertig', exact: true }).filter({ visible: true }).last();
	await fertig.click();
	await expect(satz(page, 6)).toHaveValue('Mit Zimt und Zucker bestreuen.');
	await fertig.click();
	await expect(page.getByRole('heading', { level: 1, name: 'Apfelpfannkuchen', exact: true })).toBeVisible();
	const d = await lesen(page, id);
	expect([d.titel, d.portionen, d.quelle, d.bildId, d.fraglich.length]).toEqual(['Apfelpfannkuchen', 4, 'Kochbuch, Seite 84', null, 1]);
	await loeschen(page, id);
});

test('Weiterschreiben, während gelesen wird: Das Eigene bleibt', async ({ page }) => {
	const id = await neues_rezept(page);
	await einfuegen(page, 'satz', `${REZEPT}\nLANGSAM`);
	const liest = page.getByText('Das Rezept wird gelesen …');
	await wenn_gefragt(page, 'Lesen lassen', () => liest.waitFor());
	await expect(liest).toBeVisible();
	await name(page).fill('Mein eigener Name');
	await expect(liest).toBeHidden({ timeout: 12_000 });
	await expect.poll(async () => (await lesen(page, id)).schritte.length).toBe(6);
	expect((await lesen(page, id)).titel).toBe('Mein eigener Name');
	await loeschen(page, id);
});

test('Eingefügter Text: Abbrechen und Fehler verlieren nichts, dann teilt Styr ihn selbst auf', async ({ page }) => {
	const id = await neues_rezept(page);
	await einfuegen(page, 'name', `${REZEPT}\nLANGSAM`);
	const abbrechen = page.locator('.liest').getByRole('button', { name: 'Abbrechen' });
	await wenn_gefragt(page, 'Lesen lassen', () => abbrechen.waitFor());
	await abbrechen.click();
	await expect(satz(page, 1)).toHaveValue('Mehl und Eier verrühren.');
	await expect(page.getByRole('list', { name: 'Zu diesem Schritt' })).toContainText('250 g');
	await rueckgaengig(page).click();
	await einfuegen(page, 'name', `${REZEPT}\nKAPUTT`);
	await expect(page.getByText('Styr hat den Text selbst aufgeteilt.')).toBeVisible();
	await expect(satz(page, 1)).toHaveValue('Mehl und Eier verrühren.');
	await loeschen(page, id);
});

test('Einen Schritt sprechen', async ({ page }) => {
	// Ein Mikrofon haben die Testbrowser nicht alle. Nachgebaut ist nur das Gerät, der Weg danach ist echt.
	await page.addInitScript(() => {
		class Recorder {
			static isTypeSupported = () => true;
			state = 'inactive';
			mimeType = 'audio/webm';
			ondataavailable?: (e: { data: Blob }) => void;
			onstop?: () => void;
			start() {
				this.state = 'recording';
			}
			stop() {
				this.state = 'inactive';
				setTimeout(() => {
					this.ondataavailable?.({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])], { type: 'audio/webm' }) });
					this.onstop?.();
				});
			}
		}
		Object.assign(window, { MediaRecorder: Recorder });
		Object.defineProperty(Navigator.prototype, 'mediaDevices', { configurable: true, get: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }) });
	});
	const id = await neues_rezept(page);
	const leiste = page.locator('footer[aria-label="Aufnahme"]');
	const sprechen = page.getByRole('button', { name: 'Sprechen', exact: true });
	await sprechen.click();
	await wenn_gefragt(page, 'Sprechen', () => leiste.getByRole('timer').waitFor());
	await expect(leiste.getByRole('timer')).toBeVisible();
	// Abbrechen lässt alles, wie es war.
	await leiste.getByRole('button', { name: 'Abbrechen' }).click();
	await expect(satz(page, 1)).toHaveValue('');
	await sprechen.click();
	await leiste.getByRole('button', { name: 'Fertig' }).click();
	await expect(satz(page, 1)).toHaveValue('Tomaten dazugeben, 45 Minuten köcheln.');
	const zeilen = page.getByRole('list', { name: 'Zu diesem Schritt' });
	await expect(zeilen).toContainText('800 g');
	await expect(zeilen).toContainText('45 Min.');
	await loeschen(page, id);
});

test('Sätze glätten: einzeln annehmen, dann alle', async ({ page }) => {
	const id = await neues_rezept(page);
	const { version, dokument } = await (await page.request.get(`/rezepte/${id}/dokument`)).json();
	const texte = ['Die Tomaten dann dazu tun, 45 Minuten köcheln', 'So dann noch umrühren', 'Den Teig ruhen lassen.'];
	await page.request.put(`/rezepte/${id}/dokument`, { data: { version, dokument: { ...dokument, titel: 'Test: Glätten', schritte: texte.map((text) => ({ id: crypto.randomUUID(), text })) } } });
	await oeffnen(page, `/rezepte/${id}/bearbeiten`);
	await page.getByRole('button', { name: 'Mehr', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Sätze glätten' }).click();
	const blatt = page.getByRole('dialog', { name: 'Sätze glätten' });
	const erster = blatt.getByRole('button', { name: 'Schritt 1 übernehmen' });
	await wenn_gefragt(page, 'Vorschläge holen', () => erster.waitFor());
	await expect(blatt.locator('del').first()).toBeVisible();
	await erster.click();
	await expect(satz(page, 1)).toHaveValue('Tomaten dazugeben, 45 Minuten köcheln.');
	await blatt.getByRole('button', { name: 'Alle übernehmen' }).click();
	await expect(blatt).toBeHidden();
	await expect.poll(async () => (await lesen(page, id)).schritte.map((s: { text: string }) => s.text)).toEqual(['Tomaten dazugeben, 45 Minuten köcheln.', 'So umrühren.', 'Teig ruhen lassen.']);
	await rueckgaengig(page).click();
	await rueckgaengig(page).click();
	await expect.poll(async () => (await lesen(page, id)).schritte.map((s: { text: string }) => s.text)).toEqual(texte);
	await loeschen(page, id);
});
