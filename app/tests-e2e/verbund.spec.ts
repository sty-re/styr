/** Pleje läuft nur für diesen Test auf einem freien Port. Keine Verbindung zu einem echten Haushalt. */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { absetzen, expect, neu_laden, oeffnen, test } from './hilfen';

test('Pleje nach fehlendem Rückweg und widerrufenem Schlüssel wieder verbinden', async ({ page }) => {
	let schluessel = 'pleje_erst';
	let erreichbar = false;
	const pleje = createServer(async (anfrage, antwort) => {
		for await (const _ of anfrage) { /* Anfrage vollständig einlesen. */ }
		const senden = (status: number, daten: object) => {
			antwort.writeHead(status, { 'content-type': 'application/json' });
			antwort.end(JSON.stringify(daten));
		};
		if (anfrage.headers.authorization !== 'Bearer ' + schluessel) return senden(401, {});
		if (anfrage.url === '/api/v1/info') return senden(200, { app: 'pleje', instanz_id: 'probewelt', version: '0.4.0' });
		if (anfrage.url === '/api/v1/verbund' && anfrage.method === 'POST') {
			if (!erreichbar) return senden(422, { fehler: 'Rückweg fehlt.' });
			return senden(200, { app: 'pleje', gegenseitig: true });
		}
		if (anfrage.url === '/api/v1/verbund/styr' && anfrage.method === 'DELETE') return senden(200, {});
		senden(404, {});
	});
	await new Promise<void>((bereit) => pleje.listen(0, '127.0.0.1', bereit));
	try {
		await oeffnen(page, '/einstellungen/verbindungen');
		const haupt = page.getByRole('main');
		await haupt.getByLabel('Server', { exact: true }).fill(`http://127.0.0.1:${(pleje.address() as AddressInfo).port}`);
		await haupt.getByLabel('Schlüssel', { exact: true }).fill(schluessel);
		await haupt.getByRole('button', { name: 'Verbinden', exact: true }).click();
		await expect(haupt.getByText('einseitig', { exact: true })).toBeVisible();
		await expect(haupt.getByRole('alert')).toHaveText('Rückweg fehlt.');
		const erneut = haupt.getByRole('button', { name: 'Erneut verbinden' });
		erreichbar = true;
		await erneut.click();
		await expect(haupt.getByText('verbunden', { exact: true })).toBeVisible();
		schluessel = 'pleje_neu';
		await neu_laden(page);
		await expect(haupt.getByText('gestört', { exact: true })).toBeVisible();
		await haupt.getByLabel('Neuer Schlüssel', { exact: true }).fill(schluessel);
		await erneut.click();
		await expect(haupt.getByText('verbunden', { exact: true })).toBeVisible();
		await haupt.getByRole('button', { name: 'Verbindung trennen' }).click();
		await absetzen(page);
		await page.getByRole('dialog', { name: /Die Kachel/ }).getByRole('button', { name: 'Verbindung trennen' }).click();
		await expect(haupt.getByLabel('Server', { exact: true })).toBeVisible();
	} finally {
		pleje.close();
	}
});

test('Home Assistant erhält die Basisadresse und startet nur mit den Zahlen aus Heute', async ({ page }) => {
	await oeffnen(page, '/einstellungen/verbindungen');
	const haupt = page.getByRole('main');
	await haupt.getByRole('link', { name: 'Schlüssel anlegen' }).click();
	await haupt.getByRole('button', { name: 'Für Home Assistant …' }).click();
	const blatt = page.getByRole('dialog', { name: 'Neuer Schlüssel' });
	await expect(blatt.getByLabel('Name')).toHaveValue('Home Assistant');
	await expect(blatt.getByRole('switch')).toHaveCount(4);
	await expect(blatt.getByRole('switch', { checked: true })).toHaveCount(0);
	await blatt.getByRole('button', { name: 'Anlegen', exact: true }).click();
	await expect(haupt.getByRole('heading', { name: 'Neuer Schlüssel „Home Assistant“ (Haushalt (API v1))' })).toBeVisible();
	const adresse = haupt.getByRole('button', { name: /Adresse kopieren/ });
	await expect(adresse).toContainText(new URL(page.url()).origin);
	await expect(adresse).not.toContainText('/api/');
	// Im Heimnetz per HTTP fehlt die Zwischenablage. Beides muss dennoch kopierbar bleiben.
	await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); });
	await adresse.click();
	const feld = haupt.getByRole('textbox', { name: 'Zum Kopieren' });
	await expect(feld).toHaveValue(new URL(page.url()).origin);
	await haupt.getByRole('button', { name: 'Schlüssel kopieren' }).click();
	await expect(feld).toHaveValue(/^styr_/);
	await neu_laden(page);
	await expect(haupt.getByRole('button', { name: 'Schlüssel kopieren' })).toHaveCount(0);
	await haupt.getByRole('button', { name: 'Freigaben ändern' }).click();
	const freigaben = page.getByRole('dialog', { name: 'Home Assistant' });
	await expect(freigaben.getByRole('switch')).toHaveCount(4);
	await expect(freigaben.getByRole('switch', { checked: true })).toHaveCount(0);
	await freigaben.getByRole('button', { name: 'Abbrechen' }).click();
	await haupt.getByRole('button', { name: 'Widerrufen', exact: true }).click();
	await absetzen(page);
	await page.getByRole('dialog', { name: /Home Assistant/ }).getByRole('button', { name: 'Schlüssel widerrufen' }).click();
	await expect(haupt.getByRole('button', { name: 'Widerrufen', exact: true })).toHaveCount(0);
});

test('Ein kopierter Ingress-Link wird erklärt und aus dem Serverfeld entfernt', async ({ page }) => {
	await oeffnen(page, '/einstellungen/verbindungen');
	const haupt = page.getByRole('main');
	const server = haupt.getByLabel('Server', { exact: true });
	const gesendet: string[] = [];
	page.on('request', (r) => {
		if (r.method() === 'POST' && r.url().endsWith('?/verbinden')) gesendet.push(r.url());
	});
	await server.fill('https://ha.example.org/api/hassio_ingress/beispiel/geraete');
	await haupt.getByLabel('Schlüssel', { exact: true }).fill('pleje_test');
	await haupt.getByRole('button', { name: 'Verbinden', exact: true }).click();
	await expect(haupt.getByRole('alert')).toContainText('Home-Assistant-Seitenleiste');
	await expect(server).toHaveValue('');
	expect(gesendet).toEqual([]);
});
