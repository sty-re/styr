/**
 * Der Rezepteditor (docs/oberflaeche-rezepteditor.md): vom leeren Rezept
 * bis „Fertig“, der Zeitplan und das Zurückholen einer Fassung. Verlauf,
 * Zusammenführen und Nachholen ohne Netz prüft Vitest
 * (tests/rezept_editor.test.ts).
 */
import { beobachten, bereit, expect, neu_laden, oeffnen, still, test, testname } from './hilfen';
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
	// Die Adresse wechselt einen Moment vor der Seite. Erst das Namensfeld sagt, dass der Editor da ist.
	await expect(page.getByRole('textbox', { name: 'Name des Rezepts' })).toBeVisible();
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
	expect(await page.evaluate(async (weg) => (await fetch(weg, { method: 'DELETE' })).status, `/rezepte/${id}/dokument`)).toBe(200);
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
	await expect(page.getByRole('heading', { level: 1, name: titel, exact: true })).toBeVisible();
	await neu_laden(page);
	await expect(page.getByRole('img', { name: 'Foto zu Schritt 1' })).toBeVisible();
	await expect(page.getByText('Tomaten dazugeben, 50 Minuten köcheln.')).toBeVisible();
	await expect(page.getByRole('list', { name: 'Im Schritt' }).filter({ hasText: '50 Min.' })).toContainText('800 g Tomaten');
	await loeschen(page, id);
});

test('„Rückgängig“ dreimal an derselben Stelle nimmt dreimal etwas zurück', async ({ page }) => {
	const id = await neues_rezept(page);
	// „Anbraten“ setzt im Hintergrund den Platz am Herd. Das ist kein eigener Schritt zurück.
	for (const t of ['Eins', 'Zwei', 'Drei', 'Vier']) {
		await satz(page, 1).fill(`${t} anbraten`);
		await satz(page, 1).blur();
	}
	// „Wiederholen“ steht schon daneben. Käme es erst jetzt, träfe der zweite Tipp dieses.
	await expect(page.getByRole('button', { name: 'Wiederholen' })).toBeDisabled();
	const knopf = page.getByRole('button', { name: 'Rückgängig' });
	// Wartet, bis die Seite fertig hereingeglitten ist.
	await knopf.click({ trial: true });
	const { x, y, width, height } = (await knopf.boundingBox())!;
	for (const t of ['Drei', 'Zwei', 'Eins']) {
		await page.mouse.click(x + width / 2, y + height / 2);
		await expect(satz(page, 1)).toHaveValue(`${t} anbraten`);
		await page.waitForTimeout(600);
	}
	await loeschen(page, id);
});

test('Vertippt und wieder zurück: An den Zeilen steht wieder, was vorher dastand', async ({ page }) => {
	const id = await neues_rezept(page);
	const zeilen = page.getByRole('list', { name: 'Zu diesem Schritt' }).getByRole('listitem');
	const tippen = async (t: string) => {
		await satz(page, 1).fill(t);
		await satz(page, 1).blur();
	};
	await tippen('100 g Zucker schlagen, 50 g Zucker darüberstreuen');
	await expect(zeilen).toHaveText([/Zucker\s*150 g/]);
	await tippen('100 g Zucker schlagen, 50 g Honig darüberstreuen');
	await expect(zeilen).toHaveText([/Zucker\s*100 g/, /Honig\s*50 g/]);
	// Inzwischen ist gesichert, und der Server hat beide Lebensmittel eingetragen.
	await page.waitForTimeout(1000);
	await still(page);
	await tippen('100 g Zucker schlagen, 50 g Zucker darüberstreuen');
	await expect(zeilen).toHaveText([/Zucker\s*150 g/]);
	await loeschen(page, id);
});

test('Hitze: Tippen ersetzt die Zahl, und das Blatt bleibt beim Ofen', async ({ page }) => {
	const id = await neues_rezept(page);
	await satz(page, 1).fill('Backen');
	await page.getByRole('button', { name: 'Hitze', exact: true }).click();
	const blatt = page.getByRole('dialog', { name: 'Hitze' });
	await blatt.getByRole('radio', { name: 'Ofen' }).click();
	// Die Betriebsart zuerst, die Grad danach.
	await blatt.getByRole('radio', { name: 'Umluft' }).click();
	const grad = blatt.getByRole('textbox', { name: 'Temperatur in Grad' });
	await grad.click();
	await page.keyboard.type('180');
	await blatt.getByRole('heading', { name: 'Hitze' }).click();
	await grad.click();
	await page.keyboard.type('200');
	await expect(grad).toHaveValue('200');
	// Und ist sie ganz gelöscht, ist es immer noch der Ofen.
	await grad.fill('');
	await expect(blatt.getByRole('radio', { name: 'Ofen' })).toHaveAttribute('aria-checked', 'true');
	await grad.fill('220');
	await blatt.getByRole('button', { name: 'Fertig' }).click();
	await expect(page.getByRole('list', { name: 'Zu diesem Schritt' })).toContainText('220 °C');
	await loeschen(page, id);
});

test('Ein leeres neues Rezept bleibt nicht liegen', async ({ page }) => {
	// `page.request` meldet einen 410 nicht in der Konsole, die Seite selbst soll keinen auslösen.
	const id = await neues_rezept(page);
	await page.getByRole('button', { name: 'Zurück: Rezepte' }).click();
	await page.waitForURL('**/rezepte');
	expect((await page.request.get(`/rezepte/${id}/dokument`)).status()).toBe(410);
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
	await page.request.post(`/rezepte/${id}/fassungen`, { data: { id: crypto.randomUUID(), dokument } });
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

const lesen = async (page: Page, id: string) => (await (await page.request.get(`/rezepte/${id}/dokument`)).json()) as { version: number; dokument: Dokument };
type Dokument = { schritte: { id: string; text: string; bildId: string | null; zutaten: { name: string; menge: number | null }[] }[] };
/** Ein Rezept mit diesen Schritten, gleich beim Server. */
async function rezept(page: Page, titel: string, schritte: object[]): Promise<string> {
	const id = await neues_rezept(page);
	const { version, dokument } = await lesen(page, id);
	const a = await page.request.put(`/rezepte/${id}/dokument`, {
		data: { version, dokument: { ...dokument, titel, schritte: schritte.map((s) => ({ id: crypto.randomUUID(), ...s })) } }
	});
	expect(a.status()).toBe(200);
	await oeffnen(page, `/rezepte/${id}/bearbeiten`);
	return id;
}

test('Wer einen Satz nur ansieht, ändert nichts', async ({ page }) => {
	const text = '100 g Mehl einrühren. Das restliche Mehl zugeben.';
	const id = await rezept(page, testname('Teig'), [
		{ text, zutaten: [{ id: crypto.randomUUID(), name: 'Mehl', menge: 500, einheit: 'g' }] },
		{ text: 'Ruhen lassen.' }
	]);
	await satz(page, 1).focus();
	await schritte(page).nth(1).click();
	await expect(satz(page, 2)).toBeVisible();
	await schritte(page).nth(0).click();
	await expect(satz(page, 1)).toHaveValue(text);
	await expect(page.getByRole('button', { name: 'Rückgängig' })).toBeDisabled();
	expect((await lesen(page, id)).dokument.schritte[0]).toMatchObject({ text, zutaten: [{ menge: 500 }] });
	await loeschen(page, id);
});

test('Zwei Schritte mit Foto verbinden fragt, welches bleibt', async ({ page }) => {
	const id = await rezept(page, testname('Fotos'), [{ text: 'Eins.' }, { text: 'Zwei.' }]);
	for (const nr of [1, 2]) {
		await schritte(page).nth(nr - 1).click();
		await expect(satz(page, nr)).toBeVisible();
		await page.locator('input[data-mediathek]').first().setInputFiles(FOTO);
		await expect(page.getByRole('img', { name: `Foto zu Schritt ${nr}` })).toBeVisible();
	}
	const fotos = async () => (await lesen(page, id)).dokument.schritte.map((s) => s.bildId);
	await expect.poll(async () => (await fotos()).filter(Boolean).length).toBe(2);
	const [, zweites] = await fotos();
	await page.getByRole('button', { name: 'Schritt 2, mehr' }).click();
	await page.getByRole('menuitem', { name: 'Mit dem vorigen verbinden' }).click();
	await page.getByRole('button', { name: 'Das von Schritt 2' }).click();
	await expect(satz(page, 1)).toHaveValue('Eins. Zwei.');
	await expect.poll(fotos).toEqual([zweites]);
	await loeschen(page, id);
});

/** Für welche Rezepte noch etwas im Gerät liegt. Liest die Datenbank des Browsers selbst. */
const im_geraet = (page: Page) =>
	page.evaluate(
		() =>
			new Promise<string[]>((gut) => {
				const a = indexedDB.open('styr-editor');
				a.onsuccess = () => {
					const alle = a.result.transaction('bearbeitungen').objectStore('bearbeitungen').getAll();
					alle.onsuccess = () => {
						a.result.close();
						gut(alle.result.map((d) => d.rezept));
					};
				};
			})
	);

/** Schließt einen Tab, der gerade kein Netz hat. Sonst schickte er beim Schließen noch etwas an `page.route` vorbei. */
async function schliessen(page: Page) {
	await page.context().setOffline(true);
	await page.close();
}

test.describe('Mit abgefangenen Anfragen', () => {
	// In WebKit gehen sie sonst durch den Service Worker, daran kommt `page.route` nicht heran.
	test.use({ serviceWorkers: 'block' });

	test('Ohne Netz geschrieben, im anderen Tab weitergearbeitet: Beides ist da', async ({ page, context, erwartete_fehler }) => {
		test.slow(); // Drei Seiten nacheinander.
		erwartete_fehler.push(/Failed to load resource|access control checks/);
		const id = await rezept(page, testname('Zwei Tabs'), [{ text: 'Eins.' }, { text: 'Zwei.' }]);
		const zweiter = await context.newPage();
		beobachten(zweiter);
		await oeffnen(zweiter, `/rezepte/${id}/bearbeiten`);
		await page.route('**/dokument', (r) => r.abort());
		await satz(page, 1).fill('Aus dem ersten Tab.');
		await expect(page.getByRole('main').getByText('Ohne Verbindung. Dein Stand bleibt auf diesem Gerät.')).toBeVisible();

		await schritte(zweiter).nth(1).click();
		await satz(zweiter, 2).fill('Aus dem zweiten Tab.');
		await expect.poll(async () => (await lesen(page, id)).dokument.schritte[1].text).toBe('Aus dem zweiten Tab.');
		await zweiter.close();

		// Der erste Tab geht zu, bevor er wieder ans Netz kam. Beim nächsten Öffnen von Styr geht sein Stand hoch.
		await schliessen(page);
		await context.setOffline(false);
		const spaeter = await context.newPage();
		beobachten(spaeter);
		await oeffnen(spaeter, '/rezepte');
		await expect.poll(async () => (await lesen(spaeter, id)).dokument.schritte.map((s) => s.text)).toEqual(['Aus dem ersten Tab.', 'Aus dem zweiten Tab.']);
		await expect.poll(() => im_geraet(spaeter)).toEqual([]);
		await loeschen(spaeter, id);
	});

	test('Abgemeldet mitten im Schreiben: Nichts gilt als gesichert, und es geht zur Anmeldung', async ({ page, erwartete_fehler }) => {
		erwartete_fehler.push(/401/);
		const id = await rezept(page, testname('Sitzung'), [{ text: 'Eins.' }]);
		await page.route('**/dokument', (r) => r.fulfill({ status: 401, headers: { 'x-styr': '1' }, json: { fehler: 'Bitte anmelden.' } }));
		await satz(page, 1).fill('Noch nicht oben.');
		await expect(page.getByRole('main').getByText('Du bist nicht mehr angemeldet. Dein Stand bleibt auf diesem Gerät.')).toBeVisible();
		await expect(page.getByRole('link', { name: 'Anmelden' })).toHaveAttribute('href', `/anmelden?weiter=${encodeURIComponent(`/rezepte/${id}/bearbeiten`)}`);
		await page.unroute('**/dokument');
		// Wieder angemeldet führt die Anmeldung hierher zurück.
		await oeffnen(page, `/rezepte/${id}/bearbeiten`);
		await expect(satz(page, 1)).toHaveValue('Noch nicht oben.');
		await loeschen(page, id);
	});

	test('Ein langer Link im Namensfeld kommt ganz an, und danach geht es auch von Hand weiter', async ({ page, erwartete_fehler }) => {
		erwartete_fehler.push(/400/);
		const id = await neues_rezept(page);
		const link = `https://rezepte.example/suppe?${'spur=0123456789&'.repeat(20)}`;
		let geschickt = '';
		await page.route('**/rezepte/neu', async (r) => {
			geschickt = r.request().postDataJSON().link;
			await r.fulfill({ status: 400, headers: { 'x-styr': '1' }, json: { fehler: 'Das ging nicht.' } });
		});
		const name = page.getByRole('textbox', { name: 'Name des Rezepts' });
		await name.fill(link);
		await name.blur();
		await expect(page.getByText('Das ging nicht.')).toBeVisible();
		expect(geschickt).toBe(link);
		await expect(name).toHaveValue(link);
		expect((await lesen(page, id)).dokument).toMatchObject({ titel: '' });
		const titel = testname('Pesto');
		// Wer danach selbst schreibt, wird auch fertig: Der Link zählt nicht mehr.
		await satz(page, 1).fill('Selbst gekocht.');
		await page.getByRole('button', { name: /Name und Titelbild/ }).click();
		await page.getByRole('textbox', { name: 'Name des Rezepts' }).fill(titel);
		await fertig(page).click();
		await expect(page.getByRole('heading', { level: 1, name: titel, exact: true })).toBeVisible();
		await loeschen(page, id);
	});

	test('Ohne Web Locks bietet der Editor an, was liegen blieb, mit Foto', async ({ page, context, erwartete_fehler }) => {
		test.slow();
		erwartete_fehler.push(/Failed to load resource|access control checks/);
		await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', { configurable: true, get: () => undefined }));
		const id = await rezept(page, testname('Angebot'), [{ text: 'Eins.' }, { text: 'Zwei.' }]);
		await page.route(/\/(dokument|schrittbild\?.*)$/, (r) => r.abort());
		await satz(page, 1).fill('Liegt nur hier.');
		await page.locator('input[data-mediathek]').first().setInputFiles(FOTO);
		await expect(page.getByRole('img', { name: 'Foto zu Schritt 1' })).toBeVisible();
		await expect(page.getByRole('main').getByText('Ohne Verbindung. Dein Stand bleibt auf diesem Gerät.')).toBeVisible();
		await expect.poll(() => im_geraet(page)).toEqual([id]);
		await schliessen(page);
		await context.setOffline(false);

		const spaeter = await context.newPage();
		beobachten(spaeter);
		await oeffnen(spaeter, `/rezepte/${id}/bearbeiten`);
		await expect(spaeter.getByText(/^Nicht gesicherte Änderungen von \d\d:\d\d/)).toBeVisible();
		await expect(satz(spaeter, 1)).toHaveValue('Eins.');
		await spaeter.getByRole('button', { name: 'Übernehmen' }).click();
		await expect(satz(spaeter, 1)).toHaveValue('Liegt nur hier.');
		await expect(spaeter.getByRole('img', { name: 'Foto zu Schritt 1' })).toBeVisible();
		await expect(spaeter.getByRole('button', { name: 'Übernehmen' })).toBeHidden();
		await expect.poll(async () => (await lesen(spaeter, id)).dokument.schritte[0]).toMatchObject({ text: 'Liegt nur hier.', bildId: expect.any(String) });
		await expect.poll(() => im_geraet(spaeter)).toEqual([]);
		await loeschen(spaeter, id);
	});

	test('Nimmt der Browser nichts an, sagt es der Editor und fragt vor dem Verlassen', async ({ page, erwartete_fehler }) => {
		erwartete_fehler.push(/Failed to load resource|access control checks/);
		await page.addInitScript(() => {
			IDBFactory.prototype.open = () => {
				throw new DOMException('gesperrt', 'SecurityError');
			};
		});
		const id = await rezept(page, testname('Gesperrt'), [{ text: 'Eins.' }]);
		await page.route('**/dokument', (r) => r.abort());
		await satz(page, 1).fill('Nur auf dieser Seite.');
		await expect(page.getByRole('main').getByText('Ohne Verbindung. Dein Stand steht nur auf dieser Seite, lass sie offen.')).toBeVisible();
		await page.getByRole('button', { name: /^Zurück:/ }).click();
		await expect(page.getByText(/Verlässt du die Seite, sind sie weg/)).toBeVisible();
		await page.getByRole('button', { name: 'Hier bleiben' }).click();
		await expect(satz(page, 1)).toHaveValue('Nur auf dieser Seite.');
		await page.unroute('**/dokument');
		await expect.poll(async () => (await lesen(page, id)).dokument.schritte[0].text, { timeout: 15_000 }).toBe('Nur auf dieser Seite.');
		await loeschen(page, id);
	});
});

test.describe('Unter schlechten Umständen', () => {
	test.use({ serviceWorkers: 'block' });

	/** Jedes Bild zu lesen dauert zwei Sekunden, wie ein großes Foto auf einem älteren Telefon. */
	const langsame_fotos = (page: Page) =>
		page.addInitScript(() => {
			const echt = window.createImageBitmap.bind(window) as (...a: unknown[]) => Promise<ImageBitmap>;
			(window as any).createImageBitmap = async (...a: unknown[]) => {
				await new Promise((r) => setTimeout(r, 2000));
				return echt(...a);
			};
		});

	test('Über http, ohne alles, was nur sichere Verbindungen haben: schreiben, fotografieren, fertig, kochen', async ({ page }) => {
		test.slow();
		await page.addInitScript(() => {
			delete (Crypto.prototype as any).randomUUID;
			for (const was of ['locks', 'clipboard', 'serviceWorker', 'mediaDevices', 'wakeLock', 'share', 'storage']) delete (Navigator.prototype as any)[was];
			delete (window as any).caches;
		});
		const id = await neues_rezept(page);
		const titel = testname('Heimnetz');
		await page.getByRole('textbox', { name: 'Name des Rezepts' }).fill(titel);
		await satz(page, 1).fill('200 g Mehl sieben.');
		await satz(page, 1).press('Enter');
		await satz(page, 2).fill('10 Minuten ruhen lassen.');
		await page.locator('input[data-mediathek]').first().setInputFiles(FOTO);
		await expect(page.getByRole('img', { name: 'Foto zu Schritt 2' })).toBeVisible();
		await fertig(page).click();
		await expect(page.getByRole('heading', { level: 1, name: titel, exact: true })).toBeVisible();
		expect((await lesen(page, id)).dokument.schritte).toMatchObject([{ zutaten: [{ name: 'Mehl', menge: 200 }] }, { bildId: expect.any(String) }]);
		await page.getByRole('button', { name: 'Kochen', exact: true }).click();
		await page.getByRole('button', { name: 'Los geht’s' }).click();
		await expect(page.getByRole('main').getByText('Schritt 1 von 2')).toBeVisible();
		await loeschen(page, id);
	});

	test('Ein langsames Foto bleibt an dem Schritt, für den es gewählt war, und „Fertig“ wartet darauf', async ({ page }) => {
		test.slow();
		await langsame_fotos(page);
		const titel = testname('Langsam');
		const id = await rezept(page, titel, [{ text: 'Eins.' }, { text: 'Zwei.' }]);
		await page.locator('input[data-mediathek]').first().setInputFiles(FOTO);
		await schritte(page).nth(1).click();
		await expect(satz(page, 2)).toBeVisible();
		// Das Titelbild gleich danach, und sofort „Fertig“.
		await page.getByRole('button', { name: /Name und Titelbild/ }).click();
		await page.locator('input[data-mediathek]').first().setInputFiles(FOTO);
		await expect(page.getByRole('img', { name: 'Titelbild' })).toBeVisible();
		await fertig(page).click();
		await expect(page.getByRole('heading', { level: 1, name: titel, exact: true })).toBeVisible({ timeout: 20_000 });
		const { dokument, entwurf } = (await (await page.request.get(`/rezepte/${id}/dokument`)).json()) as { entwurf: boolean; dokument: Dokument & { bildId: string | null } };
		expect(entwurf).toBe(false);
		expect(dokument.bildId).toEqual(expect.any(String));
		expect(dokument.schritte.map((s) => !!s.bildId)).toEqual([true, false]);
		await loeschen(page, id);
	});

	test('Wer schließt, bevor die letzte Eingabe irgendwo bestätigt ist, wird gefragt', async ({ page }) => {
		await langsame_fotos(page);
		const id = await rezept(page, testname('Schließen'), [{ text: 'Eins.' }]);
		const fragen: string[] = [];
		page.on('dialog', (d) => {
			fragen.push(d.type());
			void d.dismiss();
		});
		// Browser fragen nur, wo jemand etwas getan hat.
		await satz(page, 1).click();
		await page.locator('input[data-mediathek]').first().setInputFiles(FOTO);
		await page.close({ runBeforeUnload: true });
		await expect.poll(() => fragen).toEqual(['beforeunload']);
		// Ist das Foto oben, geht es ohne Frage.
		await expect.poll(async () => (await lesen(page, id)).dokument.schritte[0].bildId, { timeout: 15_000 }).toEqual(expect.any(String));
		await loeschen(page, id);
		expect(fragen).toHaveLength(1);
	});

	test('Ein anderer Tab räumt den leeren Entwurf weg, während hier ohne Netz geschrieben wird: Alles ist wieder da', async ({ page, context, erwartete_fehler }) => {
		test.slow();
		erwartete_fehler.push(/Failed to load resource|access control checks/);
		const id = await neues_rezept(page);
		const zweiter = await context.newPage();
		beobachten(zweiter);
		await oeffnen(zweiter, `/rezepte/${id}/bearbeiten`);
		await page.route('**/dokument', (r) => r.abort());
		const titel = testname('Gerettet');
		await page.getByRole('textbox', { name: 'Name des Rezepts' }).fill(titel);
		await satz(page, 1).fill('Ohne Netz geschrieben.');
		await expect(page.getByRole('main').getByText('Ohne Verbindung. Dein Stand bleibt auf diesem Gerät.')).toBeVisible();
		await zweiter.getByRole('button', { name: 'Zurück: Rezepte' }).click();
		await expect.poll(async () => (await zweiter.request.get(`/rezepte/${id}/dokument`)).status()).toBe(410);
		// Gelöscht ist es, bevor die App zur Übersicht wechselt. Auf einem langsamen Rechner fiele das sonst mitten in den nächsten Aufruf.
		await expect(zweiter).toHaveURL(/\/rezepte$/);
		await schliessen(page);
		await context.setOffline(false);
		await oeffnen(zweiter, '/heute');
		await expect.poll(async () => (await lesen(zweiter, id)).dokument, { timeout: 15_000 }).toMatchObject({ titel, schritte: [{ text: 'Ohne Netz geschrieben.' }] });
		await loeschen(zweiter, id);
	});

	test('Gelöscht, obwohl hier noch Änderungen lagen: Die Übersicht fragt, ob sie ein neues Rezept werden', async ({ page, context, erwartete_fehler }) => {
		test.slow();
		erwartete_fehler.push(/Failed to load resource|access control checks/);
		const titel = testname('Gelöscht');
		const id = await rezept(page, titel, [{ text: 'Eins.' }]);
		await page.route('**/dokument', (r) => r.abort());
		await satz(page, 1).fill('Zu schade zum Wegwerfen.');
		await expect(page.getByRole('main').getByText('Ohne Verbindung. Dein Stand bleibt auf diesem Gerät.')).toBeVisible();
		await schliessen(page);
		await context.setOffline(false);
		const spaeter = await context.newPage();
		beobachten(spaeter);
		await spaeter.goto('/gesundheit');
		expect(await spaeter.evaluate(async (weg) => (await fetch(weg, { method: 'DELETE' })).status, `/rezepte/${id}/dokument`)).toBe(200);
		await oeffnen(spaeter, '/rezepte');
		await expect(spaeter.getByRole('main').getByText(`„${titel}“ wurde gelöscht. Deine Änderungen als neues Rezept behalten?`)).toBeVisible();
		await spaeter.getByRole('button', { name: 'Behalten' }).click();
		await expect(satz(spaeter, 1)).toHaveValue('Zu schade zum Wegwerfen.');
		await expect.poll(async () => (await lesen(spaeter, id)).dokument).toMatchObject({ titel });
		await loeschen(spaeter, id);
	});

	test('Hält ein Tab mit einer älteren Fassung die Ablage fest, wird trotzdem gesichert und fertig', async ({ page, context }) => {
		test.slow();
		const alt = await context.newPage();
		await alt.goto('/gesundheit');
		await alt.evaluate(() => new Promise<void>((r) => (indexedDB.open('styr-editor', 1).onsuccess = (e) => ((window as any).haelt = (e.target as IDBOpenDBRequest).result, r()))));
		const titel = testname('Blockiert');
		const id = await rezept(page, titel, [{ text: 'Eins.' }]);
		await satz(page, 1).fill('Trotzdem gesichert.');
		await expect.poll(async () => (await lesen(page, id)).dokument.schritte[0].text, { timeout: 15_000 }).toBe('Trotzdem gesichert.');
		await fertig(page).click();
		await expect(page.getByRole('heading', { level: 1, name: titel, exact: true })).toBeVisible({ timeout: 15_000 });
		await alt.close();
		await loeschen(page, id);
	});
});

/** Ein fertiges Rezept, am Browser vorbei angelegt, und sein Editor offen. */
async function mit_schritten(page: Page, name: string, ...liste: Record<string, unknown>[]): Promise<string> {
	await oeffnen(page, '/rezepte');
	const id = await page.evaluate(
		async ([titel, liste]) => {
			const senden = async (weg: string, method: string, koerper: object) =>
				(await fetch(weg, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(koerper) })).json();
			const { id } = await senden('/rezepte/neu', 'POST', {});
			const { version, dokument } = await (await fetch(`/rezepte/${id}/dokument`)).json();
			await senden(`/rezepte/${id}/dokument`, 'PUT', { version, fertig: true, dokument: { ...dokument, titel, schritte: liste.map((s) => ({ id: crypto.randomUUID(), ...s })) } });
			return id as string;
		},
		[testname(name), liste] as const
	);
	await oeffnen(page, `/rezepte/${id}/bearbeiten`);
	await expect(schritte(page)).toHaveCount(liste.length);
	return id;
}
const dokument = (page: Page, id: string) => page.evaluate(async (id) => (await (await fetch(`/rezepte/${id}/dokument`)).json()).dokument, id);

test('Der erste Tipp auf „Zutat“ gilt, auch gleich nach einem neuen Satz', async ({ page }) => {
	const id = await mit_schritten(page, 'Erster Tipp', { text: 'Anfangen.' });
	await schritte(page).first().click();
	await satz(page, 1).fill('500 g Mehl mit 3 Eiern und 200 ml Milch verrühren');
	// Das Verlassen macht drei Zeilen daraus, und der Knopf rutscht.
	const knopf = page.getByRole('button', { name: 'Zutat', exact: true });
	const { x, y, width, height } = (await knopf.boundingBox())!;
	await page.mouse.click(x + width / 2, y + height / 2, { delay: 60 });
	await expect(page.getByRole('dialog', { name: 'Zutat' })).toBeVisible();
	await expect(page.getByRole('combobox', { name: 'Zutat' })).toBeFocused();
	await loeschen(page, id);
});

test('Gelöschter Schritt: Rückgängig oben und dann im Hinweis holt ihn einmal zurück', async ({ page }) => {
	const id = await mit_schritten(page, 'Zweimal zurück', { text: 'Eins.' }, { text: 'Zwei.' }, { text: 'Drei.' });
	await schritte(page).nth(1).dispatchEvent('contextmenu');
	await page.getByRole('menuitem', { name: 'Löschen' }).click();
	await expect(schritte(page)).toHaveCount(2);
	const im_hinweis = page.getByRole('group', { name: 'Hinweis' }).getByRole('button', { name: 'Rückgängig' });
	await page.locator('.editor > header').getByRole('button', { name: 'Rückgängig' }).click();
	await expect(schritte(page)).toHaveCount(3);
	await im_hinweis.click();
	await expect(im_hinweis).toBeHidden();
	await expect(schritte(page)).toHaveCount(3);
	await loeschen(page, id);
});

test('In den Hintergrund mitten im Wort: kein halbes Lebensmittel', async ({ page }) => {
	const id = await mit_schritten(page, 'Hintergrund', { text: '' }, { text: 'Backen.' });
	await schritte(page).first().click();
	await satz(page, 1).focus();
	const sicht = (zustand: string) =>
		page.evaluate((zustand) => {
			Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => zustand });
			document.dispatchEvent(new Event('visibilitychange'));
		}, zustand);
	await page.keyboard.type('500 g Zuckerr');
	await sicht('hidden');
	await expect.poll(async () => (await dokument(page, id)).schritte[0].text).toBe('500 g Zuckerr');
	await sicht('visible');
	await page.keyboard.type('übensirup kochen');
	await schritte(page).nth(1).click();
	await expect.poll(async () => (await dokument(page, id)).schritte[0].zutaten.map((z: { name: string }) => z.name)).toEqual(['Zuckerrübensirup']);
	await loeschen(page, id);
});

test('Ändert jemand denselben Satz, verlässt der Cursor ihn', async ({ page }) => {
	const id = await mit_schritten(page, 'Zwei am selben Satz', { text: 'Zwiebeln schneiden' });
	await schritte(page).first().click();
	await satz(page, 1).focus();
	await page.keyboard.type(' und anbrat');
	await page.evaluate(async (id) => {
		const { version, dokument } = await (await fetch(`/rezepte/${id}/dokument`)).json();
		dokument.schritte[0].text = 'Zwiebeln würfeln';
		// Die Antwort lesen, sonst bleibt die Anfrage für `still()` offen.
		await (await fetch(`/rezepte/${id}/dokument`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version, dokument }) })).text();
	}, id);
	await expect(satz(page, 1)).toHaveValue('Zwiebeln würfeln');
	await expect(satz(page, 1)).not.toBeFocused();
	await page.keyboard.type('en');
	await expect(satz(page, 1)).toHaveValue('Zwiebeln würfeln');
	await loeschen(page, id);
});

test('Zeitplan: Zwei Finger verschieben nichts', async ({ page }) => {
	test.skip(page.viewportSize()!.width < 700, 'Am Telefon steht der Plan untereinander.');
	const id = await mit_schritten(page, 'Zwei Finger', { text: 'Würfeln.', dauer_s: 1200 }, { text: 'Backen.', dauer_s: 2400, platz: 'ofen' });
	await aus_menue(page, 'Zeitplan');
	const bloecke = page.locator('.block');
	await expect(bloecke).toHaveCount(2);
	await page.evaluate(() => {
		// Nachgebaute Finger kennt der Browser nicht, einfangen kann er sie also auch nicht.
		Element.prototype.setPointerCapture = () => {};
		const [a, b] = document.querySelectorAll('.block');
		const { left: x, top: y } = a.getBoundingClientRect();
		const finger = (art: string, pointerId: number, el: Element, dx = 0) => el.dispatchEvent(new PointerEvent(art, { pointerId, bubbles: true, button: 0, clientX: x + 5 + dx, clientY: y + 5 }));
		finger('pointerdown', 1, a);
		finger('pointerdown', 2, b);
		finger('pointermove', 1, a, 30);
		finger('pointerup', 1, a, 30);
		finger('pointerup', 2, b);
	});
	// Gäbe es etwas zurückzunehmen, hätte sich etwas geändert.
	await expect(page.locator('.editor > header').getByRole('button', { name: 'Rückgängig' })).toBeDisabled();
	await loeschen(page, id);
});
