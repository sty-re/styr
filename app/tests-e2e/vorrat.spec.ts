/**
 * Vorrat: was da ist, was knapp wird, mit einem Griff nachbuchen.
 * Mengen ändern geht über buchen() (lib/server/vorrat.ts) – hier zählt,
 * dass die Knöpfe das Richtige zeigen und es nach dem Neuladen stimmt.
 */
import { absetzen, expect, ist_grau, listenzeile, neu_laden, oeffnen, still, tab, test, testname } from './hilfen';
import type { Page } from '@playwright/test';

/** Die Zeile eines Lebensmittels in der Ortsliste (nicht unter „Braucht Nachschub“). */
const zeile = (page: Page, name: string) =>
	page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('button', { name: `Mehr ${name}`, exact: true }) });

/** Scheitert es, läuft der Test weiter und zeigt auch den Rest. */
const weich = expect.configure({ soft: true });

/** Hält die Antwort auf eine Aktion zurück, bis `weiter()` sie freigibt. */
async function zurueckhalten(page: Page, aktion: RegExp) {
	let weiter!: () => void;
	const warten = new Promise<void>((ok) => (weiter = ok));
	await page.route(aktion, async (r) => {
		await warten;
		await r.continue();
	});
	return { weiter, unterwegs: page.waitForRequest(aktion), antwort: page.waitForResponse(aktion) };
}

/** Eine Kamera haben die Testbrowser nicht. Ein Foto geht trotzdem, und darauf steht immer dieser Code, bis `window.Code` einen anderen nennt. */
async function kamera_nachbauen(page: Page, code: string) {
	await page.addInitScript((rawValue) => {
		Object.assign(window, {
			BarcodeDetector: class {
				static getSupportedFormats = async () => ['ean_13', 'code_128', 'qr_code', 'data_matrix'];
				detect = async () => [{ rawValue: (window as unknown as { Code?: string }).Code ?? rawValue, format: 'ean_13' }];
			}
		});
	}, code);
}
const FOTO = { name: 'code.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };

/** Schreibt mit, was die Vorlesestimme bekommt. */
const mitschreiben = (page: Page) =>
	page.addInitScript(() => {
		const gesagt: string[] = [];
		Object.assign(window, { gesagt });
		Object.defineProperty(HTMLElement.prototype, 'ariaNotify', { configurable: true, value: (text: string) => void gesagt.push(text) });
	});
const gesagt = (page: Page) => page.evaluate(() => (window as unknown as { gesagt: string[] }).gesagt);

test('„Braucht Nachschub“ zeigt, was alle ist oder zur Neige geht', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	await expect(page.getByText('3 Sachen brauchen Aufmerksamkeit')).toBeVisible();
	const nachschub = page.getByRole('region', { name: 'Braucht Nachschub' });
	await expect(nachschub.getByRole('listitem')).toHaveCount(3);
	for (const name of ['Kartoffeln', 'Milch', 'Spaghetti']) {
		await expect(nachschub.getByRole('button', { name: `${name} auf die Einkaufsliste setzen` })).toBeVisible();
	}
	await expect(nachschub.getByRole('button', { name: '3 Sachen auf die Liste' })).toBeVisible();
});

test('Orte als Abschnitte, die sich zuklappen lassen', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	// Zugeklappt trägt der Name die Zahl dahinter („Vorratsraum, 5“). Eine
	// frische Installation nennt den ersten Ort so (drizzle/0022_lagerorte.sql).
	const hwr = page.getByRole('button', { name: /^Vorratsraum\b/ });
	await expect(hwr).toHaveAttribute('aria-expanded', 'true');
	await expect(page.getByRole('button', { name: 'Mehr Mehl' })).toBeVisible();

	await hwr.click();
	await expect(hwr).toHaveAttribute('aria-expanded', 'false');
	await expect(page.getByRole('button', { name: 'Mehr Mehl' })).toBeHidden();
	// Die anderen Orte bleiben offen.
	await expect(page.getByRole('button', { name: 'Mehr Eier' })).toBeVisible();

	await hwr.click();
	await expect(hwr).toHaveAttribute('aria-expanded', 'true');
	await expect(page.getByRole('button', { name: 'Mehr Mehl' })).toBeVisible();
});

test('Suche filtert beim Tippen und zeigt alles wieder, wenn sie leer ist', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	const suche = page.getByRole('searchbox', { name: 'Vorrat durchsuchen' });
	await suche.fill('mil');
	await expect(page.getByRole('button', { name: 'Mehr Milch' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Mehr Mehl' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Mehr Eier' })).toBeHidden();

	await suche.fill('');
	await expect(page.getByRole('button', { name: 'Mehr Mehl' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Mehr Eier' })).toBeVisible();
});

test('mehr und weniger: die Menge folgt und bleibt nach dem Neuladen', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	await expect(zeile(page, 'Eier')).toContainText('6 Stück');

	await page.getByRole('button', { name: 'Mehr Eier', exact: true }).click();
	await expect(zeile(page, 'Eier')).toContainText('7 Stück');
	await neu_laden(page);
	await expect(zeile(page, 'Eier')).toContainText('7 Stück');

	await page.getByRole('button', { name: 'Weniger Eier', exact: true }).click();
	await expect(zeile(page, 'Eier')).toContainText('6 Stück');
	await neu_laden(page);
	await expect(zeile(page, 'Eier')).toContainText('6 Stück');
});

test('nach „Mehr“ bleibt der Fokus auf dem Knopf', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	const mehr = page.getByRole('button', { name: 'Mehr Eier', exact: true });
	await mehr.focus();
	await page.keyboard.press('Space');
	await expect(zeile(page, 'Eier')).toContainText('7 Stück');
	await still(page);
	await expect(mehr).toBeFocused();
	await page.getByRole('button', { name: 'Weniger Eier', exact: true }).click();
	await expect(zeile(page, 'Eier')).toContainText('6 Stück');
});

test('„Rückgängig“ geht auch, solange das Blatt offen ist', async ({ page }) => {
	// Ohne ariaNotify muss der Status im oberen Blatt stehen. Beim zweiten Durchgang spricht der Browser selbst.
	await page.addInitScript(() => Object.defineProperty(HTMLElement.prototype, 'ariaNotify', { configurable: true, value: undefined }));
	await oeffnen(page, '/vorrat');
	await page.getByRole('button', { name: /^Eier .*ändern$/ }).click();
	const blatt = page.getByRole('dialog', { name: 'Eier' });
	const packungen = blatt.locator('.packungen .packung');
	const vorher = await packungen.count();
	expect(vorher).toBeGreaterThan(0);
	for (let i = 0; i < 2; i++) {
		if (i === 1) {
			await page.evaluate(() => Object.defineProperty(HTMLElement.prototype, 'ariaNotify', {
				value(this: HTMLElement, text: string) {
					this.dataset.gesagt = (this.dataset.gesagt ?? '') + text;
				}
			}));
		}
		await packungen.first().click();
		await page.getByRole('button', { name: 'Packung löschen' }).click();
		await expect(packungen).toHaveCount(vorher - 1);
		if (i === 0) await expect(blatt.getByRole('status')).toHaveText(/gelöscht.*Rückgängig/);
		else await expect(blatt).toHaveAttribute('data-gesagt', /gelöscht\. Rückgängig$/);
		// Das Blatt liegt als oberste Ebene davor. Früher sah man den Knopf, und der Tipp ging ins Leere.
		await page.getByRole('button', { name: 'Rückgängig' }).click();
		await expect(packungen).toHaveCount(vorher);
		if (i === 1) expect((await blatt.getAttribute('data-gesagt'))?.match(/gelöscht/g)).toHaveLength(1);
	}
	await page.keyboard.press('Escape');
	await expect(blatt).toBeHidden();
	await expect(zeile(page, 'Eier')).toContainText('6 Stück');
});

test.describe('Mit langsamer Antwort', () => {
	test.use({ serviceWorkers: 'block' });

	test('Eine späte Antwort schließt nicht das nächste Vorratsblatt', async ({ page }) => {
		await oeffnen(page, '/vorrat');
		let weiter!: () => void;
		const warten = new Promise<void>((ok) => (weiter = ok));
		const weg = /\/vorrat\?\/bearbeiten/;
		await page.route(weg, async (r) => {
			await warten;
			await r.continue();
		});
		const frage = page.waitForRequest(weg);
		const antwort = page.waitForResponse(weg);
		await page.getByRole('button', { name: /^Mehl .*ändern$/ }).click();
		const mehl = page.getByRole('dialog', { name: 'Mehl' });
		const eier = page.getByRole('dialog', { name: 'Eier' });
		const feld = eier.getByRole('textbox', { name: 'Mindestmenge' });
		try {
			await mehl.getByRole('button', { name: 'Sichern' }).click();
			await frage;
			await page.keyboard.press('Escape');
			await expect(mehl).toBeHidden();
			await page.getByRole('button', { name: /^Eier .*ändern$/ }).click();
			await feld.fill('11');
		} finally {
			weiter();
		}
		await antwort;
		await still(page);
		await expect(feld).toHaveValue('11');
		await expect(eier).toBeVisible();
	});

	for (const scanner_zu of [false, true]) test(`Wer nach der Kamera beim Zuordnen abbricht, bleibt im Vorrat und sieht die Buchung${scanner_zu ? ', auch ohne den Scanner' : ''}`, async ({ page }) => {
		await kamera_nachbauen(page, '9520123456801');
		await mitschreiben(page);
		await oeffnen(page, '/vorrat');
		const menge = await zeile(page, 'Spaghetti').innerText();
		await page.getByRole('button', { name: 'Scannen', exact: true }).click();
		const scanner = page.getByRole('dialog', { name: 'Scannen' });
		await scanner.getByRole('radio', { name: 'Einräumen' }).click();
		await scanner.locator('input[type=file]').setInputFiles(FOTO);
		await expect(scanner.getByRole('button', { name: 'Rückgängig' })).toBeVisible();
		await expect.poll(async () => (await gesagt(page)).join(' | ')).toMatch(/Spaghetti \+500 g jetzt \d+ g/);
		expect.soft((await gesagt(page)).join(' | ')).not.toMatch(/Ändern|Rückgängig/);

		await scanner.getByRole('button', { name: 'Ändern' }).click();
		await page.getByRole('button', { name: 'Code gehört zu etwas anderem' }).click();
		const zuordnen = page.getByRole('dialog', { name: 'Zuordnen' });
		// Der Vorschlag ist schon die Eingabe und muss nur bestätigt werden.
		await expect(zuordnen.getByRole('radio', { name: 'Spaghetti' })).toBeChecked();
		await weich.poll(() => ist_grau(zuordnen.getByRole('button', { name: 'Sichern' }))).toBe(false);

		const halt = await zurueckhalten(page, /station\?\/zuordnen/);
		await zuordnen.getByRole('button', { name: 'Sichern' }).click();
		await halt.unterwegs;
		await zuordnen.getByRole('button', { name: 'Abbrechen' }).click();
		await expect(zuordnen).toBeHidden();
		if (scanner_zu) {
			await scanner.getByRole('button', { name: 'Fertig' }).click();
			await expect(scanner).toBeHidden();
		}
		halt.weiter();
		await halt.antwort;
		await still(page);
		await expect(page).toHaveURL(/\/vorrat$/);
		if (scanner_zu) await expect(page.getByText('„Spaghetti“ eingeräumt')).toBeVisible();
		await page.getByRole('button', { name: 'Rückgängig' }).click();
		if (!scanner_zu) {
			await expect(scanner).toContainText('Zurückgenommen.');
			await scanner.getByRole('button', { name: 'Fertig' }).click();
			await expect(scanner).toBeHidden();
		}
		await still(page);
		await expect.poll(() => zeile(page, 'Spaghetti').innerText()).toBe(menge);
	});

	test('Kommt der nächste Code, während das abgebrochene Blatt noch hinausfährt, sind seine Felder gleich frei', async ({ page }) => {
		await kamera_nachbauen(page, '9520123456801');
		await oeffnen(page, '/vorrat');
		const menge = await zeile(page, 'Spaghetti').innerText();
		await page.getByRole('button', { name: 'Scannen', exact: true }).click();
		const scanner = page.getByRole('dialog', { name: 'Scannen' });
		await scanner.getByRole('radio', { name: 'Einräumen' }).click();
		await scanner.locator('input[type=file]').setInputFiles(FOTO);
		await scanner.getByRole('button', { name: 'Ändern' }).click();
		await page.getByRole('button', { name: 'Code gehört zu etwas anderem' }).click();
		const zuordnen = page.getByRole('dialog', { name: 'Zuordnen' });
		await expect(zuordnen.getByRole('radio', { name: 'Spaghetti' })).toBeChecked();

		const halt = await zurueckhalten(page, /station\?\/zuordnen/);
		await zuordnen.getByRole('button', { name: 'Sichern' }).click();
		await halt.unterwegs;
		// Der nächste Scan ist schon fertig gelesen und öffnet das Blatt, sobald es hinausfährt.
		await page.evaluate(() => (window as unknown as { Code: string }).Code = '9520123456009');
		const naechster = await zurueckhalten(page, /station\?\/scan/);
		await scanner.locator('input[type=file]').setInputFiles(FOTO);
		await naechster.unterwegs;
		await zuordnen.evaluate((d) => d.addEventListener('close', () => (d.dataset.war_zu = 'ja')));
		await zuordnen.getByRole('button', { name: 'Abbrechen' }).click();
		naechster.weiter();
		await naechster.antwort;
		await expect(zuordnen).toContainText('9520123456009');
		expect(await zuordnen.getAttribute('data-war_zu'), 'Das Blatt war zwischendurch zu, der Test prüft dann nichts').toBeNull();

		const feld = zuordnen.getByRole('combobox', { name: /Lebensmittel|Oder/ });
		await feld.fill('Rosinen', { timeout: 3_000 });
		await expect(zuordnen.getByRole('button', { name: 'Sichern' })).not.toHaveAttribute('aria-disabled', 'true');
		halt.weiter();
		await halt.antwort;
		await still(page);
		await expect(feld).toHaveValue('Rosinen');
		await expect(zuordnen).toBeVisible();
		await absetzen(page);
		await zuordnen.getByRole('button', { name: 'Abbrechen' }).click();
		await page.getByRole('button', { name: 'Änderungen verwerfen' }).click();
		await expect(zuordnen).toBeHidden();
		await scanner.getByRole('button', { name: 'Rückgängig' }).click();
		await expect(scanner).toContainText('Zurückgenommen.');
		await scanner.getByRole('button', { name: 'Fertig' }).click();
		await still(page);
		await expect.poll(() => zeile(page, 'Spaghetti').innerText()).toBe(menge);
	});

	test('„Code löschen“ meldet sich mit „Rückgängig“, auch wenn das Blatt schon zu ist', async ({ page }) => {
		await oeffnen(page, '/vorrat/codes');
		const code = page.getByRole('button', { name: /Tomaten gehackt/ });
		await code.click();
		const blatt = page.getByRole('dialog', { name: /Tomaten/ });
		const halt = await zurueckhalten(page, /\?\/code_loeschen/);
		await blatt.getByRole('button', { name: 'Code löschen' }).click();
		await halt.unterwegs;
		await page.keyboard.press('Escape');
		await expect(blatt).toBeHidden();
		halt.weiter();
		await halt.antwort;
		await expect(page.getByText(/^Code .*gelöscht$/)).toBeVisible();
		await expect(code).toHaveCount(0);
		await page.getByRole('button', { name: 'Rückgängig' }).click();
		await expect(code).toBeVisible();
	});

	test('Ohne Code: Aus der Suche ist „Sichern“ bereit, und der Eintrag meldet sich auch nach dem Abbrechen', async ({ page }) => {
		const name = testname('Birnen');
		await oeffnen(page, '/vorrat');
		const suche = page.getByRole('searchbox', { name: 'Vorrat durchsuchen' });
		await suche.fill(`3 ${name}`);
		await page.getByRole('button', { name: /ohne Code eintragen$/ }).click();
		const blatt = page.getByRole('dialog', { name: 'Ohne Code' });
		const sichern = blatt.getByRole('button', { name: 'Sichern' });
		await weich.poll(() => ist_grau(sichern)).toBe(false);
		const halt = await zurueckhalten(page, /\?\/hinzufuegen/);
		await sichern.click();
		await halt.unterwegs;
		await blatt.getByRole('button', { name: 'Abbrechen' }).click();
		await expect(blatt).toBeHidden();
		// Was inzwischen im Feld steht, gehört nicht zur Antwort und bleibt.
		await suche.fill('2 Kiwis');
		await page.getByRole('button', { name: /ohne Code eintragen$/ }).click();
		halt.weiter();
		await halt.antwort;
		await expect(page.getByText(`„3 ${name}“ eingetragen`)).toBeVisible();
		await expect(blatt.getByRole('combobox', { name: 'Was' })).toHaveValue('2 Kiwis');
		await blatt.getByRole('button', { name: 'Abbrechen' }).click();
		await expect(blatt).toBeHidden();
		await suche.fill('');
		const weg = page.getByRole('button', { name: `${name} aus dem Vorrat entfernen` });
		await weg.focus();
		await page.keyboard.press('Space');
		await expect(weg).toHaveCount(0);
		await still(page);
	});

	test('Ohne Code: Nach dem Abbrechen räumt der fertige Eintrag die Suche auf, niemand trägt ihn zweimal ein', async ({ page }) => {
		const name = testname('Feigen');
		await oeffnen(page, '/vorrat');
		const suche = page.getByRole('searchbox', { name: 'Vorrat durchsuchen' });
		await suche.fill(`3 ${name}`);
		await page.getByRole('button', { name: /ohne Code eintragen$/ }).click();
		const blatt = page.getByRole('dialog', { name: 'Ohne Code' });
		const halt = await zurueckhalten(page, /\?\/hinzufuegen/);
		await blatt.getByRole('button', { name: 'Sichern' }).click();
		await halt.unterwegs;
		await blatt.getByRole('button', { name: 'Abbrechen' }).click();
		await expect(blatt).toBeHidden();
		halt.weiter();
		await halt.antwort;
		await expect(suche).toHaveValue('');
		const weg = page.getByRole('button', { name: `${name} aus dem Vorrat entfernen` });
		await weg.focus();
		await page.keyboard.press('Space');
		await expect(weg).toHaveCount(0);
		await still(page);
	});

	test('wer gleich weitergeht, bleibt dort, und gezählt ist es trotzdem', async ({ page }) => {
		await oeffnen(page, '/vorrat');
		await page.route(/\/vorrat\?\/aendern/, async (r) => {
			await new Promise((w) => setTimeout(w, 700));
			await r.continue();
		});
		const antwort = page.waitForResponse(/\/vorrat\?\/aendern/);
		await page.getByRole('button', { name: 'Mehr Eier', exact: true }).click();
		await tab(page, 'Liste').click();
		await expect(page.getByRole('heading', { level: 1, name: 'Einkaufsliste' })).toBeVisible();
		await antwort;
		await still(page);
		await expect(page).toHaveURL(/\/liste$/);
		await tab(page, 'Vorrat').click();
		await expect(zeile(page, 'Eier')).toContainText('7 Stück');
		await page.getByRole('button', { name: 'Weniger Eier', exact: true }).click();
		await expect(zeile(page, 'Eier')).toContainText('6 Stück');
		await still(page);
	});
});

test('weniger als nichts geht nicht', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	await expect(zeile(page, 'Kartoffeln')).toContainText('0 kg');
	await expect(page.getByRole('button', { name: 'Weniger Kartoffeln', exact: true })).toBeDisabled();
	await expect(page.getByRole('button', { name: 'Mehr Kartoffeln', exact: true })).toBeEnabled();
});

test('Füllstand ist als Messwert lesbar', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	const meter = page.getByRole('meter', { name: 'Füllstand Mehl' });
	await expect(meter).toBeAttached();
	expect(Number(await meter.getAttribute('aria-valuenow') ?? (await meter.evaluate((m: HTMLMeterElement) => m.value)))).toBeGreaterThan(0);
});

test('Abbrechen fragt nur bei Änderungen und Weiter bearbeiten behält die Eingabe', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	const ausloeser = page.getByRole('button', { name: /^Mehl .*ändern$/ });
	await ausloeser.click();
	const blatt = page.getByRole('dialog', { name: 'Mehl' });
	const feld = blatt.getByRole('textbox', { name: 'Mindestmenge' });
	await expect(feld).toHaveValue('500');
	await expect(blatt.getByRole('combobox', { name: 'Ort' })).toHaveValue(/hwr/i);
	await feld.fill('999');
	await blatt.getByRole('button', { name: 'Abbrechen' }).click();
	await page.getByRole('button', { name: 'Weiter bearbeiten' }).click({ timeout: 3000 });
	await expect(page.locator('dialog[open]')).toHaveCount(1);
	await expect(feld).toHaveValue('999');
	await feld.fill('500');
	await page.keyboard.press('Escape');
	await expect(blatt).toBeHidden();

	await ausloeser.click();
	await feld.fill('800');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Änderungen verwerfen' }).click();
	await expect(blatt).toBeHidden();
	await ausloeser.click();
	await expect(feld).toHaveValue('500');
});

test('Über dem Vorrat schließt Escape nur die Packung und behält die Mindestmenge', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	await page.getByRole('button', { name: /^Eier .*ändern$/ }).click();
	const blatt = page.getByRole('dialog', { name: 'Eier' });
	const feld = blatt.getByRole('textbox', { name: 'Mindestmenge' });
	await feld.fill('42');
	await blatt.locator('.packungen .packung').first().click();
	const menge = page.locator('#packungsformular [name=menge]');
	await menge.fill('123');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Änderungen verwerfen' }).click({ timeout: 3000 });
	await expect(menge).toBeHidden();
	await expect(feld).toHaveValue('42');
	await page.keyboard.press('Escape');
	await expect(page.getByRole('button', { name: 'Weiter bearbeiten' })).toBeVisible();
});

test('aus „Braucht Nachschub“ auf die Einkaufsliste', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	const nachschub = page.getByRole('region', { name: 'Braucht Nachschub' });
	await nachschub.getByRole('button', { name: 'Kartoffeln auf die Einkaufsliste setzen' }).click();
	// Der Knopf weicht dem Hinweis, dass es schon draufsteht; die Sammelaktion zählt mit.
	await expect(nachschub.getByRole('button', { name: 'Kartoffeln auf die Einkaufsliste setzen' })).toHaveCount(0);
	await expect(nachschub.getByRole('listitem').filter({ hasText: 'Kartoffeln' })).toContainText('auf der Liste');
	await expect(nachschub.getByRole('button', { name: '2 Sachen auf die Liste' })).toBeVisible();

	await oeffnen(page, '/liste');
	await expect(page.getByRole('button', { name: listenzeile('Kartoffeln', 'abhaken') })).toBeVisible();

	// Aufräumen: wieder von der Liste nehmen.
	await page.getByRole('button', { name: 'Kartoffeln löschen' }).focus();
	await page.keyboard.press('Space');
	await expect(page.getByRole('button', { name: listenzeile('Kartoffeln', 'abhaken') })).toHaveCount(0);
	await oeffnen(page, '/vorrat');
	await expect(nachschub.getByRole('button', { name: 'Kartoffeln auf die Einkaufsliste setzen' })).toBeVisible();
});

test('bei größter Schrift öffnet der Name neben der Menge das richtige Lebensmittel', async ({ page }) => {
	await page.setViewportSize({ width: 393, height: 852 });
	await oeffnen(page, '/vorrat');
	await page.addStyleTag({ content: ':root { font-size: 53px !important; }' });
	await zeile(page, 'Mehl').getByRole('button', { name: /^Mehl .*ändern$/ }).click({ timeout: 3000 });
	await expect(page.getByRole('dialog', { name: 'Mehl' })).toBeVisible();
});

test('die Suche zeigt den Fokus nach einem Klick erst wieder mit der Tastatur', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	const suche = page.getByRole('searchbox', { name: 'Vorrat durchsuchen' });
	const ring = () => suche.evaluate((feld) => {
		const stil = getComputedStyle(feld.closest('label')!);
		return stil.outlineStyle !== 'none' || stil.boxShadow !== 'none';
	});
	await suche.click();
	expect(await ring()).toBe(false);
	await page.keyboard.press('Meta+f');
	await expect(suche).toBeFocused();
	expect(await ring()).toBe(true);
	await page.keyboard.press('Tab');
	await page.keyboard.press('Shift+Tab');
	await expect(suche).toBeFocused();
	expect(await ring()).toBe(true);
});

test('bei größter Schrift bleibt die ganze Wischaktion lesbar', async ({ page }) => {
	await page.setViewportSize({ width: 393, height: 852 });
	await oeffnen(page, '/vorrat');
	await page.addStyleTag({ content: ':root { font-size: 53px !important; }' });
	const loeschen = page.getByRole('button', { name: 'Mehl aus dem Vorrat entfernen' });
	await loeschen.focus();
	// Das automatische Rollen zum fokussierten Knopf darf die Zeile nicht wieder zuklappen.
	await loeschen.evaluate(async (k) => {
		await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
		await Promise.allSettled(k.parentElement!.getAnimations().map((a) => a.finished));
	});
	await expect(loeschen).toBeInViewport({ ratio: 0.99 });
	// Die Farbe reicht beim Durchwischen weit über den Knopf hinaus. Nur das Wort muss hineinpassen.
	expect(await loeschen.evaluate((k) => {
		const wort = document.createRange();
		wort.selectNodeContents(k.querySelector('span') ?? k);
		const text = wort.getBoundingClientRect();
		const knopf = k.getBoundingClientRect();
		return text.left >= knopf.left && text.right <= knopf.right && text.height <= knopf.height;
	})).toBe(true);
});

test('Code löschen fragt vor dem Verlust einer geänderten Menge', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	await page.getByRole('button', { name: /^Spaghetti .*ändern$/ }).last().click();
	await page.getByRole('dialog', { name: 'Spaghetti', exact: true }).getByRole('button', { name: /Spaghetti n.5/ }).click();
	const code = page.getByRole('dialog', { name: 'Spaghetti n.5' });
	const menge = code.getByRole('textbox', { name: 'Ein Scan zählt' });
	await menge.fill('800 g');
	await code.getByRole('button', { name: 'Code löschen' }).click();
	const weiter = page.getByRole('button', { name: 'Weiter bearbeiten' });
	await expect(weiter).toBeVisible();
	await weiter.click();
	await expect(menge).toHaveValue('800 g');
});

test('Der Hauscode markiert die Vorgabe und behält die Eingabe nach einem Fehler', async ({ page, erwartete_fehler }) => {
	erwartete_fehler.push(/status of 400/);
	await oeffnen(page, '/vorrat');
	await page.getByRole('button', { name: /^Mehl .*ändern$/ }).click();
	await page.getByRole('button', { name: 'Hauscode anlegen' }).click();
	const blatt = page.getByRole('dialog', { name: 'Hauscode', exact: true });
	const feld = blatt.getByRole('textbox');
	await expect(feld).toBeFocused();
	await expect(feld).toHaveValue('500 g');
	expect(await feld.evaluate((e: HTMLInputElement) => [e.selectionStart, e.selectionEnd])).toEqual([0, 5]);
	await feld.fill('keine Zahl');
	await blatt.getByRole('button', { name: 'Anlegen' }).click();
	await expect(blatt.getByRole('alert')).toBeVisible();
	await expect(feld).toHaveValue('keine Zahl');
	await page.keyboard.press('Escape');
	await expect(page.getByRole('button', { name: 'Weiter bearbeiten' })).toBeVisible();
});

test('Nach einem Fehler beim Sichern geht das Tippen im Feld weiter', async ({ page, erwartete_fehler }) => {
	erwartete_fehler.push(/status of 400/);
	await oeffnen(page, '/vorrat');
	await page.getByRole('button', { name: /^Mehl .*ändern$/ }).click();
	const blatt = page.getByRole('dialog', { name: 'Mehl' });
	const feld = blatt.getByRole('textbox', { name: 'Mindestmenge' });
	await feld.fill('5oo');
	await page.keyboard.press('Enter');
	await expect(blatt.getByRole('alert')).toBeVisible();
	await expect(feld).toBeFocused();
	await page.keyboard.press('Backspace');
	await page.keyboard.type('2');
	await expect(feld).toHaveValue('5o2');
});

test('Gibt es den Namen schon, bleibt „Sichern“ nach der Rückfrage bereit', async ({ page }) => {
	await oeffnen(page, '/vorrat');
	await page.getByRole('button', { name: /^Mehl .*ändern$/ }).click();
	await page.getByRole('dialog', { name: 'Mehl' }).getByRole('button', { name: /^Name/ }).click();
	const blatt = page.getByRole('dialog', { name: 'Umbenennen' });
	const feld = blatt.getByRole('textbox');
	const sichern = blatt.getByRole('button', { name: 'Sichern' });
	await expect.poll(() => ist_grau(sichern)).toBe(true);
	await feld.fill('Eier');
	await sichern.click();
	await absetzen(page);
	await page.getByRole('dialog', { name: /Eier.* gibt es schon/ }).getByRole('button', { name: 'Abbrechen' }).click();
	await expect(feld).toHaveValue('Eier');
	await expect.poll(() => ist_grau(sichern)).toBe(false);
	// Was wieder im Feld steht, ginge mit dem Blatt verloren.
	await absetzen(page);
	await blatt.getByRole('button', { name: 'Abbrechen' }).click();
	await absetzen(page);
	await page.getByRole('button', { name: 'Weiter bearbeiten' }).click();
	await absetzen(page);
	await expect(feld).toHaveValue('Eier');
	await feld.fill('Mehl');
	await expect.poll(() => ist_grau(sichern)).toBe(true);
	await absetzen(page);
	await blatt.getByRole('button', { name: 'Abbrechen' }).click();
	await expect(blatt).toBeHidden();
});

test('Die Scanstation sagt die Buchung an, nicht die Knöpfe darunter', async ({ page }) => {
	await mitschreiben(page);
	await oeffnen(page, '/vorrat/station');
	await page.getByRole('button', { name: 'Code von Hand' }).click();
	await page.getByLabel('Code', { exact: true }).fill('9520123456788');
	await page.getByRole('button', { name: 'Scannen', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Falsches Produkt?' })).toBeVisible();
	await expect.poll(async () => (await gesagt(page)).join(' | ')).toMatch(/Tomaten .*jetzt/);
	await page.getByRole('button', { name: 'Rückgängig' }).click();
	await expect(page.getByRole('button', { name: 'Falsches Produkt?' })).toHaveCount(0);
	expect((await gesagt(page)).join(' | ')).not.toMatch(/Menge|Rückgängig|Falsches Produkt/);
	await still(page);
});

test('Solange die Waage schwankt, schweigt die Ansage', async ({ page }) => {
	await mitschreiben(page);
	await oeffnen(page, '/vorrat');
	// Als Text, damit der Browser das Modul lädt und nicht Playwright.
	await page.evaluate(`import('/src/lib/statusmeldung.ts').then(({ statusmeldung }) => {
		const p = document.createElement('p');
		p.textContent = '310 g';
		p.setAttribute('data-stumm', '');
		document.querySelector('main').append(p);
		statusmeldung(p);
		window.anzeige = p;
	})`);
	const wiegen = (text: string, ruhig: boolean) =>
		page.evaluate(async ([t, r]) => {
			const p = (window as unknown as { anzeige: HTMLElement }).anzeige;
			p.textContent = t as string;
			p.toggleAttribute('data-stumm', !r);
			await new Promise((ok) => setTimeout(ok, 200));
		}, [text, ruhig] as const);
	for (const g of ['320 g', '480 g', '505 g']) await wiegen(g, false);
	await wiegen('500 g', true);
	// Kurz gewackelt und wieder dasselbe: Das wurde schon gesagt.
	await wiegen('503 g', false);
	await wiegen('500 g', true);
	expect(await gesagt(page)).toEqual(['500 g']);
});
