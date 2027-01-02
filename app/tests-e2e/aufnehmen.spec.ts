/**
 * Beim Kochen aufnehmen, ganz ohne Waage (docs/aufnehmen.md): Zutaten
 * tippen, Verben antippen, Foto, zurücknehmen, durchsehen, fertig.
 */
import { absetzen, bereit, expect, ist_breit, mikrofon_nachbauen, oeffnen, still, test } from './hilfen';
import type { Page } from '@playwright/test';

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** Aus der Seite heraus: `page.request` schickt keine Herkunft mit, das lehnt der CSRF-Schutz ab. */
async function loeschen(page: Page, id: string) {
	expect(await page.evaluate(async (weg) => (await fetch(weg, { method: 'DELETE' })).status, `/rezepte/${id}/dokument`)).toBe(200);
}

test('Vom ersten Handgriff bis zum fertigen Rezept, ohne Waage', async ({ page }) => {
	test.slow(); // Der ganze Weg in einem Zug, oft als Erstes auf einem kalten Server.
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

test('Sprechen statt tippen, danach Sätze glätten', async ({ page }) => {
	test.slow();
	await mikrofon_nachbauen(page);
	await oeffnen(page, '/rezepte');
	await page.getByRole('link', { name: 'Beim Kochen aufnehmen' }).filter({ visible: true }).click();
	await page.waitForURL(/\/rezepte\/[0-9a-f-]+\/aufnehmen$/);
	await bereit(page);
	const id = page.url().split('/').at(-2)!;
	// Neu laden mitten in der Aufnahme: Mit Mikrofon muss die Seite auch vom Server kommen.
	expect((await page.reload())?.status()).toBe(200);
	await bereit(page);
	const knopf = (name: string) => page.getByRole('button', { name, exact: true });
	const plus = knopf('Zutat oder Schritt dazu');
	const text = page.locator('.text');
	const leiste = page.locator('footer[aria-label="Aufnahme"]');
	const sagt = (was: string) => page.evaluate((x) => void ((window as unknown as { sagt: string }).sagt = x), was);

	// Auf der Seite steht kein Mikrofon, es ist im Blatt hinter dem Plus.
	await expect(knopf('Sprechen')).toHaveCount(0);
	await sagt('Zwei Esslöffel Olivenöl.');
	await plus.click();
	await knopf('Sprechen').click();
	await expect(page.getByLabel('Zutat mit Menge')).toBeHidden();
	const frage = page.getByRole('dialog').getByRole('button', { name: 'Sprechen', exact: true });
	await expect(frage.or(leiste.getByRole('timer'))).toBeVisible();
	if (await frage.isVisible()) await frage.click();
	await expect(plus).toBeHidden();
	await leiste.getByRole('button', { name: 'Fertig' }).click();
	await expect(text).toContainText('2 EL Olivenöl');

	// Gedrückt halten spricht gleich, Loslassen heißt „Fertig“, und das Blatt bleibt zu.
	await sagt('Ich hab jetzt die Zwiebeln kleingeschnitten und 3 Zehen Knoblauch.');
	await expect(plus).toBeVisible();
	const ort = (await plus.boundingBox())!;
	await page.mouse.move(ort.x + ort.width / 2, ort.y + ort.height / 2);
	await page.mouse.down();
	await expect(leiste.getByRole('timer')).toBeVisible();
	await page.waitForTimeout(1500);
	await page.mouse.up();
	// Der Satz ist erzählt, den zerlegt der Anbieter.
	await expect(text).toContainText('3 Zehen Knoblauch');
	await expect(text).toContainText(/Zwiebeln klein schneiden/);
	await expect(page.getByRole('dialog')).toHaveCount(0);

	// Löschen geht nur mit dem Finger.
	await sagt('Alles löschen.');
	await plus.click();
	await knopf('Sprechen').click();
	await leiste.getByRole('button', { name: 'Fertig' }).click();
	await expect(page.getByText(/mit dem Finger/)).toBeVisible();
	await expect(text).toContainText('3 Zehen Knoblauch');

	await plus.click();
	await page.getByRole('dialog').getByRole('button', { name: 'Backen', exact: true }).click();
	const lesen = async () => (await (await page.request.get(`/rezepte/${id}/dokument`)).json()).dokument.schritte.map((s: { text: string }) => s.text);
	await still(page);
	await sagt('Die Tomaten dann dazu tun.');
	await plus.click();
	await knopf('Sprechen').click();
	await leiste.getByRole('button', { name: 'Fertig' }).click();
	await expect.poll(async () => (await lesen()).at(-1)).toMatch(/Tomaten dann dazu tun/);

	await knopf('Beenden').click();
	await knopf('Weiter').click();
	const vorher = await lesen();
	await knopf('Sätze glätten').click();
	const blatt = page.getByRole('dialog', { name: 'Sätze glätten' });
	const holen = blatt.getByRole('button', { name: 'Vorschläge holen' });
	const alle = blatt.getByRole('button', { name: 'Alle übernehmen' });
	await expect(holen.or(alle)).toBeVisible();
	if (await holen.isVisible()) await holen.click();
	await alle.click();
	await expect.poll(async () => (await lesen()).at(-1)).toMatch(/Tomaten dazugeben\.$/);
	await knopf('Rückgängig').click();
	await expect.poll(lesen).toEqual(vorher);
	await oeffnen(page, '/rezepte');
	await loeschen(page, id);
});

test('Schlecht Lesbares im Entwurf: „Fertig“ in der Aufnahme weist einmal darauf hin', async ({ page }) => {
	await oeffnen(page, '/rezepte');
	const id = crypto.randomUUID();
	const zutat = crypto.randomUUID();
	const [anlegen, sichern] = await page.evaluate(
		async ([rezept, z]) => {
			const senden = (weg: string, method: string, koerper: object) => fetch(weg, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(koerper) });
			const a = await senden('/rezepte/neu', 'POST', { id: rezept });
			const { version, dokument } = await (await fetch(`/rezepte/${rezept}/dokument`)).json();
			const schritte = [{ id: crypto.randomUUID(), text: 'Kümmel rösten.', zutaten: [{ id: z, name: 'Kümmel', menge: 1, einheit: 'TL' }] }];
			return [a.status, (await senden(`/rezepte/${rezept}/dokument`, 'PUT', { version, dokument: { ...dokument, schritte, fraglich: [z] } })).status];
		},
		[id, zutat]
	);
	expect([anlegen, sichern]).toEqual([201, 200]);
	await page.goto(`/rezepte/aufnehmen?rezept=${id}`);
	await page.waitForURL(/\/rezepte\/[0-9a-f-]+\/aufnehmen$/);
	await bereit(page);
	const knopf = (name: string) => page.getByRole('button', { name, exact: true });
	await knopf('Beenden').click();
	await knopf('Weiter').click();
	await page.getByRole('textbox', { name: 'Name' }).fill('Kümmel e2e');
	await absetzen(page);
	await knopf('Fertig').click();
	await expect(page.getByText('Schlecht zu lesen war: Kümmel.')).toBeVisible();
	await knopf('Fertig').click();
	await page.waitForURL(/\/rezepte\/[0-9a-f-]+$/);
	await bereit(page);
	await loeschen(page, id);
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
	// Die Adresse wechselt vor der Ansicht, und der Editor hat mehrere davon.
	await expect(page.locator('.text')).toHaveCount(1);
	await expect(page.locator('.text')).toContainText('Alles ganz fein schneiden.');
	await expect(page.getByRole('timer')).toBeVisible();

	await knopf('Beenden').click();
	await absetzen(page);
	await knopf('Bearbeiten').click();
	await expect(satz).toHaveValue('Alles ganz fein schneiden.');
	await bereit(page);
	await page.getByRole('button', { name: 'Zurück: Aufnahme' }).click();
	await page.waitForURL(`**/rezepte/${id}/aufnehmen`);
	await bereit(page);
	await knopf('Weiter').click();
	await page.getByRole('textbox', { name: 'Name' }).fill('Feines e2e');
	await absetzen(page);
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

test('Ein Entwurf mit Namen und ohne Schritte: „Abbrechen“ fragt, und der Name bleibt', async ({ page }) => {
	test.slow();
	const knopf = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
	await oeffnen(page, '/rezepte');
	await knopf('Neues Rezept').click();
	await expect(page.getByRole('textbox', { name: 'Name des Rezepts' })).toBeVisible();
	await bereit(page);
	const id = page.url().split('/').at(-2)!;
	await page.getByRole('textbox', { name: 'Name des Rezepts' }).fill('Sonntagsbrot e2e');
	await still(page);
	await knopf('Mehr').click();
	await page.getByRole('menuitem', { name: 'Beim Kochen aufnehmen' }).click();
	await page.waitForURL(`**/rezepte/${id}/aufnehmen`);
	await bereit(page);

	await knopf('Abbrechen').click();
	await expect(knopf('Entwurf löschen')).toBeVisible();
	await knopf('Hier bleiben').click();
	await knopf('Kneten').click();
	await knopf('Beenden').click();
	await knopf('Weiter').click();
	await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Sonntagsbrot e2e');
	await absetzen(page);
	await knopf('Fertig').click();
	await page.waitForURL(`**/rezepte/${id}`);
	await expect(page.getByRole('heading', { level: 1, name: 'Sonntagsbrot e2e' })).toBeVisible();
	await loeschen(page, id);
});

test.describe('Unter schlechten Umständen', () => {
	// Sonst antwortet der Service Worker an den abgefangenen Anfragen vorbei.
	test.use({ serviceWorkers: 'block' });
	const knopf = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
	const FOTO = { name: 'teig.png', mimeType: 'image/png', buffer: PIXEL };
	const lesen = (page: Page, id: string) => page.evaluate(async (weg) => (await fetch(weg)).json(), `/rezepte/${id}/dokument`);
	async function beginnen(page: Page): Promise<string> {
		await oeffnen(page, '/rezepte/aufnehmen');
		await page.waitForURL(/\/rezepte\/[0-9a-f-]+\/aufnehmen$/);
		await bereit(page);
		return page.url().split('/').at(-2)!;
	}

	test('Über http und mit einem langsamen Foto: Es bleibt an seinem Schritt, und „Fertig“ wartet', async ({ page }) => {
		test.slow();
		await page.addInitScript(() => {
			delete (Crypto.prototype as any).randomUUID;
			for (const was of ['locks', 'clipboard', 'serviceWorker', 'mediaDevices', 'wakeLock', 'share', 'storage']) delete (Navigator.prototype as any)[was];
			delete (window as any).caches;
			const echt = window.createImageBitmap.bind(window) as (...a: unknown[]) => Promise<ImageBitmap>;
			(window as any).createImageBitmap = async (...a: unknown[]) => (await new Promise((r) => setTimeout(r, 3000)), echt(...a));
		});
		const id = await beginnen(page);
		await knopf(page, 'Schneiden').click();
		await expect(page.locator('.text')).toContainText('Alles schneiden.');
		await page.locator('input[type=file]').setInputFiles(FOTO);
		await expect(page.getByRole('button', { name: 'Schritt mit Foto' })).toBeVisible();
		await knopf(page, 'Schritt fertig').click();
		await knopf(page, 'Kneten').click();
		await knopf(page, 'Beenden').click();
		await knopf(page, 'Weiter').click();
		await page.getByRole('textbox', { name: 'Name' }).fill('Heimnetz e2e');
		await absetzen(page);
		await knopf(page, 'Fertig').click();
		await expect(page.getByRole('heading', { level: 1, name: 'Heimnetz e2e' })).toBeVisible({ timeout: 20_000 });
		expect((await lesen(page, id)).dokument.schritte.map((s: any) => [s.text, !!s.bildId])).toEqual([['Alles schneiden.', true], ['Alles kneten.', false]]);
		await loeschen(page, id);
	});

	test('Nachkochen: „Fertig“ wartet, bis verglichen ist', async ({ page }) => {
		test.slow();
		await oeffnen(page, '/rezepte');
		await page.getByRole('link', { name: /^Pfannkuchen\b/ }).first().click();
		await expect(page.getByRole('heading', { level: 1, name: 'Pfannkuchen' })).toBeVisible();
		await bereit(page);
		await page.getByRole('main').getByRole('link', { name: 'Beim Kochen aufnehmen' }).last().click();
		await page.waitForURL(/\/aufnehmen$/);
		await bereit(page);
		const id = page.url().split('/').at(-2)!;
		await knopf(page, 'Zutat oder Schritt dazu').click();
		await page.getByLabel('Zutat mit Menge').fill('2 TL Zimt');
		await page.getByLabel('Zutat mit Menge').press('Enter');
		await expect(page.locator('.text')).toContainText('2 TL Zimt');
		await still(page);
		// Die Antwort auf „Beenden“ lässt auf sich warten.
		let los = () => {};
		const warten = new Promise<void>((r) => (los = r));
		await page.route('**/aufnehmen/stand', async (r) => (r.request().method() === 'POST' && (await warten), r.continue()));
		await knopf(page, 'Beenden').click();
		await expect(page.getByRole('main').getByText('Wird verglichen …')).toBeVisible();
		await expect(knopf(page, 'Fertig')).toBeDisabled();
		los();
		await expect(page.getByRole('button', { name: /Zimt.*2 TL/ })).toBeVisible();
		await page.unroute('**/aufnehmen/stand');
		await still(page);
		await knopf(page, 'Als Variante').click();
		await page.waitForURL(`**/rezepte/${id}`);
		await expect(page.getByRole('heading', { level: 1, name: 'Pfannkuchen (Variante)' })).toBeVisible();
		await loeschen(page, id);
	});

	test('Ein Foto, das der Server nicht nimmt, bleibt da, bis es jemand entfernt', async ({ page, erwartete_fehler }) => {
		erwartete_fehler.push(/413/);
		const id = await beginnen(page);
		await knopf(page, 'Schneiden').click();
		await page.route('**/aufnehmen/foto?*', (r) => r.fulfill({ status: 413, body: '' }));
		await page.locator('input[type=file]').setInputFiles(FOTO);
		await expect(page.getByRole('main').getByText('Ein Foto ließ sich nicht hochladen. Das ist zu groß.')).toBeVisible();
		await page.unroute('**/aufnehmen/foto?*');
		await still(page);
		await knopf(page, 'Noch einmal').click();
		await expect(page.getByRole('main').getByText('Ein Foto ließ sich nicht hochladen.')).toBeHidden();
		await expect.poll(async () => (await lesen(page, id)).dokument.schritte[0].bildId).toEqual(expect.any(String));
		// Die offene Aufnahme fragte sonst nach dem Rezept, das es nicht mehr gibt.
		await oeffnen(page, '/rezepte');
		await loeschen(page, id);
	});

	test('Jemand löscht das Rezept, während hier ohne Netz weiter aufgenommen wird: „Behalten“ macht daraus wieder eins', async ({ page, context, erwartete_fehler }) => {
		test.slow();
		erwartete_fehler.push(/410|ERR_FAILED|Failed to load|Load failed|access control/);
		const id = await beginnen(page);
		await knopf(page, 'Schneiden').click();
		await expect.poll(async () => (await lesen(page, id)).dokument.schritte.length).toBe(1);
		await page.route('**/aufnehmen/stand', (r) => r.abort());
		await knopf(page, 'Schritt fertig').click();
		await knopf(page, 'Kneten').click();
		await expect(page.getByRole('img', { name: 'Ohne Verbindung' })).toBeVisible();
		const andere = await context.newPage();
		await oeffnen(andere, '/rezepte');
		await andere.evaluate((weg) => fetch(weg, { method: 'DELETE' }), `/rezepte/${id}/dokument`);
		await andere.close();
		await page.unroute('**/aufnehmen/stand');
		await expect(page.getByRole('main').getByText('Das Rezept wurde gelöscht. Deine Aufnahme als neues Rezept behalten?')).toBeVisible({ timeout: 15_000 });
		await still(page);
		await knopf(page, 'Behalten').click();
		await expect(page.locator('.text')).toContainText('Alles kneten.', { timeout: 15_000 });
		await expect(page.locator('.text')).toContainText('Alles schneiden.');
		expect((await lesen(page, id)).dokument.schritte.map((s: any) => s.text)).toEqual(['Alles schneiden.', 'Alles kneten.']);
		await loeschen(page, id);
	});
});

test('Die Aufnahme behält die noch nicht hinzugefügte Zutat beim Abbrechen', async ({ page }) => {
	await oeffnen(page, '/rezepte');
	await page.getByRole('link', { name: 'Beim Kochen aufnehmen' }).filter({ visible: true }).click();
	await page.waitForURL(/\/rezepte\/[0-9a-f-]+\/aufnehmen$/);
	await bereit(page);
	const id = page.url().split('/').at(-2)!;
	await page.getByRole('button', { name: 'Zutat oder Schritt dazu' }).click();
	const blatt = page.getByRole('dialog', { name: 'Und jetzt?' });
	const eingabe = blatt.getByLabel('Zutat mit Menge');
	await eingabe.fill('2 TL Zimt');
	await blatt.getByRole('button', { name: 'Abbrechen' }).click();
	await page.getByRole('button', { name: 'Weiter bearbeiten' }).click();
	await expect(eingabe).toHaveValue('2 TL Zimt');
	await expect(page.locator('dialog[open]')).toHaveCount(1);
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Änderungen verwerfen' }).click();
	await expect(blatt).toBeHidden();
	await loeschen(page, id);
});
