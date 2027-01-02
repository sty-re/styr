/**
 * Kochmodus zu zweit und unter Zeitdruck (2026-12-27): Was passiert, wenn
 * jemand schneller tippt, als die Seite blättert, wenn schon jemand anderes
 * kocht und wenn jemand mittendrin geht. Das zweite Gerät ist hier eine
 * Anfrage an dieselbe Adresse, an die der Kochmodus schickt.
 */
import { bereit, expect, oeffnen, still, test } from './hilfen';
import type { Page } from '@playwright/test';

const GERAET = '00000000-0000-4000-8000-000000000002';

async function rezept_oeffnen(page: Page, name: string) {
	await oeffnen(page, '/heute');
	const { rezepte } = await (await page.request.get('/api/v1/rezepte')).json();
	const id = rezepte.find((r: { name: string }) => r.name === name).id as string;
	await oeffnen(page, `/rezepte/${id}`);
	return id;
}
const modus = (page: Page, name: string) => page.getByRole('dialog', { name: `Kochmodus: ${name}` });
const kochen = (page: Page) => page.getByRole('button', { name: 'Kochen', exact: true }).click();
const oben_fertig = (page: Page, name: string) => modus(page, name).getByRole('button', { name: 'Fertig', exact: true }).first().click();

/** Das andere Gerät. */
function anderes(page: Page, id: string) {
	let sitzung: string | null = null;
	const senden = async (n: object) => {
		const r = await page.request.post(`/rezepte/${id}/kochen`, { data: { geraet: GERAET, sitzung, ...n } });
		const { stand } = await r.json();
		sitzung = stand?.sitzung ?? sitzung;
		return stand;
	};
	return {
		stand: (mehr: object = {}) => senden({ art: 'abgleichen', version: null, seite: 0, haken: [], timer: [], ...mehr }),
		gehen: () => senden({ art: 'gehen' })
	};
}

test('ein Doppeltipp auf „Weiter“ blättert zum letzten Schritt und beendet das Kochen nicht', async ({ page }) => {
	await rezept_oeffnen(page, 'Pfannkuchen');
	await kochen(page);
	const m = modus(page, 'Pfannkuchen');
	const knopf = (await m.getByRole('button', { name: 'Los geht’s' }).boundingBox())!;
	const [x, y] = [knopf.x + knopf.width / 2, knopf.y + knopf.height / 2];
	await page.mouse.click(x, y);
	await page.waitForTimeout(180);
	await page.mouse.click(x, y);
	await expect(m.getByText('Schritt 1 von 1')).toBeVisible();
	await page.waitForTimeout(300);
	await expect(m).toBeVisible();
	await oben_fertig(page, 'Pfannkuchen');
	await expect(m).toBeHidden();
});

test('kocht schon jemand für eine andere Zahl, wird gefragt', async ({ page }) => {
	const id = await rezept_oeffnen(page, 'Pfannkuchen');
	const b = anderes(page, id);
	await b.stand({ portionen: 4 });
	await oeffnen(page, `/rezepte/${id}?portionen=8`);
	await kochen(page);
	const m = modus(page, 'Pfannkuchen');
	const frage = page.getByRole('dialog', { name: 'Es wird schon für 4 Portionen gekocht.' });
	await expect(frage).toBeVisible();
	await frage.getByRole('button', { name: 'Bei 4 bleiben' }).click();
	await expect(frage).toBeHidden();
	await expect(m.getByText('Für 4 Portionen')).toBeVisible();
	await expect(m.getByRole('button', { name: 'Mehl 250 g' })).toBeVisible();
	await oben_fertig(page, 'Pfannkuchen');

	// Beim nächsten Mal umgestellt: für alle.
	await still(page);
	await kochen(page);
	await frage.getByRole('button', { name: 'Auf 8 umstellen' }).click();
	await expect(m.getByText('Für 8 Portionen')).toBeVisible();
	await expect(m.getByRole('button', { name: 'Mehl 500 g' })).toBeVisible();
	expect((await b.stand()).portionen).toBe(8);
	await oben_fertig(page, 'Pfannkuchen');
	await b.gehen();
});

test('wer Portionen tippt und sofort kocht, kocht für diese Zahl, und der Kochmodus bleibt offen', async ({ page }) => {
	await rezept_oeffnen(page, 'Pfannkuchen');
	await page.route('**/__data.json*', async (r) => {
		await new Promise((da) => setTimeout(da, 400));
		await r.continue();
	});
	await page.getByRole('button', { name: 'Mehr Portionen' }).click();
	await page.getByRole('button', { name: 'Mehr Portionen' }).click();
	await kochen(page);
	const m = modus(page, 'Pfannkuchen');
	await expect(m.getByText('Für 6 Portionen')).toBeVisible();
	await expect(m.getByRole('button', { name: 'Mehl 375 g' })).toBeVisible();
	// Eine gebremste Anfrage kann noch unterwegs sein.
	await page.unrouteAll({ behavior: 'wait' });
	await oben_fertig(page, 'Pfannkuchen');
});

test('die Pfeiltasten gehören in „Essen um“ der Uhrzeit, sonst dem Blättern', async ({ page }) => {
	await rezept_oeffnen(page, 'Lasagne');
	await kochen(page);
	const m = modus(page, 'Lasagne');
	await m.getByRole('button', { name: 'Essenszeit wählen' }).click();
	await m.getByLabel('Essen um').focus();
	await page.keyboard.press('ArrowRight');
	await page.waitForTimeout(200);
	await expect(m.getByText('Zuerst bereitstellen')).toBeVisible();
	await m.getByRole('button', { name: 'Fertig', exact: true }).first().focus();
	await page.keyboard.press('ArrowRight');
	await expect(m.getByText('Schritt 1 von 11')).toBeVisible();
	await page.keyboard.press('ArrowLeft');
	await oben_fertig(page, 'Lasagne');
});

test('wer mit der Zurück-Geste geht, lässt das Display nicht an', async ({ page }) => {
	await page.addInitScript(() => {
		let wach = 0;
		Object.defineProperty(Navigator.prototype, 'wakeLock', {
			configurable: true,
			get: () => ({ request: async () => (wach++, { release: async () => void wach--, addEventListener: () => {} }) })
		});
		Object.defineProperty(window, 'wach', { get: () => wach });
	});
	const wach = () => page.evaluate(() => (window as unknown as { wach: number }).wach);
	await rezept_oeffnen(page, 'Pfannkuchen');
	// Innerhalb von Styr dorthin, sonst lädt „Zurück“ die Seite neu und verdeckt, worum es geht.
	const adresse = page.url();
	await oeffnen(page, '/essen');
	await page.evaluate((a) => {
		const link = document.createElement('a');
		link.href = a;
		document.querySelector('main')!.append(link);
		link.click();
	}, adresse);
	await expect(page.getByRole('heading', { level: 1, name: 'Pfannkuchen' })).toBeVisible();
	await still(page);
	await kochen(page);
	await expect(modus(page, 'Pfannkuchen')).toBeVisible();
	await expect.poll(wach).toBe(1);
	await page.goBack();
	await expect(page).toHaveURL(/\/essen$/);
	await expect.poll(wach).toBe(0);
	await bereit(page);
});

test('mitten im Kochen in ein anderes Rezept: Es fängt vorn an, ohne die Haken von vorhin', async ({ page }) => {
	const id = await rezept_oeffnen(page, 'Pfannkuchen');
	await rezept_oeffnen(page, 'Lasagne');
	await kochen(page);
	const lasagne = modus(page, 'Lasagne');
	await lasagne.getByRole('button', { name: /^Zwiebeln/ }).click();
	await lasagne.getByRole('button', { name: 'Los geht’s' }).click();
	await expect(lasagne.getByText('Schritt 1 von 11')).toBeVisible();
	await still(page);
	// So kommt ein Tipp auf „Zeit ist um“ an, wenn Styr schon offen ist (lib/angetippt.ts): ohne Neuladen.
	await page.evaluate((a) => {
		const link = document.createElement('a');
		link.href = a;
		document.querySelector('dialog[open]')!.append(link);
		link.click();
	}, `/rezepte/${id}?kochen=1`);
	const pfannkuchen = modus(page, 'Pfannkuchen');
	await expect(pfannkuchen.getByText('Zuerst bereitstellen')).toBeVisible();
	await still(page);
	const b = anderes(page, id);
	expect(await b.stand()).toMatchObject({ seite: 0, haken: [], timer: [] });
	await b.gehen();
	await oben_fertig(page, 'Pfannkuchen');
	await expect(pfannkuchen).toBeHidden();
});

test('ein laufender Timer überlebt „Fertig“ und steht unter Heute', async ({ page }) => {
	const id = await rezept_oeffnen(page, 'Linsen-Dal');
	await kochen(page);
	const m = modus(page, 'Linsen-Dal');
	await m.getByRole('button', { name: 'Los geht’s' }).click();
	await m.getByRole('button', { name: /Starten/ }).click();
	await page.waitForTimeout(700);
	await m.getByRole('button', { name: 'Fertig', exact: true }).last().click();
	await expect(m).toBeHidden();
	await oeffnen(page, '/heute');
	const kachel = page.getByRole('link', { name: /Linsen-Dal/ }).filter({ hasText: 'Mitkochen' });
	await expect(kachel).toContainText('Der Timer läuft noch');
	await expect(kachel).toContainText(/19:\d\d|20:00/);

	// Aufräumen: den Timer weg, und die Frage nach dem Verbrauch beantworten.
	const b = anderes(page, id);
	const [t] = (await b.stand()).timer;
	const { stand } = await (await page.request.post(`/rezepte/${id}/kochen`, { data: { geraet: GERAET, sitzung: (await b.stand()).sitzung, art: 'timer_weg', id: t.id } })).json();
	expect(stand.timer).toEqual([]);
	await b.gehen();
	const offen = await (await page.request.post(`/rezepte/${id}/verbrauch`, { data: { art: 'oeffnen', neu: false } })).json();
	if (offen.art === 'offen') await page.request.post(`/rezepte/${id}/verbrauch`, { data: { art: 'abbuchen', id: offen.verbrauch.id, posten: [], leer: [] } });
	await oeffnen(page, '/heute');
	await expect(page.getByRole('link', { name: /Linsen-Dal gekocht/ })).toHaveCount(0);
});

/**
 * Verschluckt iOS den Tipp auf eine Mitteilung, bietet Styr sie unten an
 * (lib/angetippt.ts). Nachgebaut ist nur, was der Browser am iPhone und der
 * Server dazu sagen; was der Server sich merkt, prüft tests/angetippt.test.ts.
 */
test.describe('iOS verschluckt den Tipp auf „Zeit ist um“', () => {
	test.use({ serviceWorkers: 'block' });

	test('„Ansehen“ führt in den Kochmodus, das Blatt des alten Rezepts geht zu, und dort bleibt es still', async ({ page }) => {
		await page.addInitScript(() => {
			const dienst = { pushManager: { getSubscription: async () => ({ endpoint: 'https://push.example.org/anna' }) }, getNotifications: async () => [] };
			const nachgebaut = { getRegistration: async () => dienst, register: async () => dienst, ready: Promise.resolve(dienst), addEventListener: () => {}, removeEventListener: () => {} };
			for (const [was, wert] of Object.entries({ standalone: true, maxTouchPoints: 5, serviceWorker: nachgebaut })) Object.defineProperty(navigator, was, { configurable: true, get: () => wert });
		});
		const lasagne = await rezept_oeffnen(page, 'Lasagne');
		await rezept_oeffnen(page, 'Pfannkuchen');
		await page.route('**/push/zuletzt', (r) => r.fulfill({ json: [{ nr: '1', titel: 'Zeit ist um: Lasagne', pfad: `/rezepte/${lasagne}?kochen=1` }] }));
		const weg_und_zurueck = async () => {
			const gefragt = page.waitForResponse('**/push/zuletzt');
			for (const wie of ['hidden', 'visible'])
				await page.evaluate((w) => {
					Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => w });
					document.dispatchEvent(new Event('visibilitychange'));
				}, wie);
			await gefragt;
		};
		const plan = page.getByRole('dialog', { name: 'Auf den Plan' });
		await page.getByRole('button', { name: 'Planen' }).click();
		await expect(plan).toBeVisible();

		await weg_und_zurueck();
		const hinweis = page.getByRole('group', { name: 'Hinweis' }).getByText('Zuletzt gemeldet: „Zeit ist um: Lasagne“');
		await expect(hinweis).toBeVisible();
		await page.getByRole('button', { name: 'Ansehen', exact: true }).click();
		await expect(modus(page, 'Lasagne')).toBeVisible();
		await expect(plan).toBeHidden();

		await weg_und_zurueck();
		await page.waitForTimeout(400);
		await expect(hinweis).toBeHidden();
		await oben_fertig(page, 'Lasagne');
		await expect(modus(page, 'Lasagne')).toBeHidden();
		await expect(plan).toBeHidden();
	});
});
