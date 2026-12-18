import { afterEach, describe, expect, it, vi } from 'vitest';
import { seite_davor } from '../src/lib/seite_davor';

const u = (pfad: string) => new URL(pfad, 'https://styr.test');

function browser(pfade: string[], index: number) {
	vi.stubGlobal('navigation', {
		entries: () => pfade.map((p) => ({ url: u(p).href })),
		currentEntry: { index }
	});
}

afterEach(() => vi.unstubAllGlobals());

describe('Seite davor (2026-12-13)', () => {
	it('nimmt nach einem Zurück den Eintrag davor, nicht die verlassene Seite', () => {
		browser(['/heute', '/einstellungen', '/einstellungen/mitteilungen', '/einstellungen/kalender'], 2);
		expect(seite_davor(u('/einstellungen/kalender'))).toBe('/einstellungen');
	});

	it('behält die Suche der Seite davor', () => {
		browser(['/rezepte?q=dal', '/rezepte/1'], 1);
		expect(seite_davor(u('/rezepte?q=dal'))).toBe('/rezepte?q=dal');
	});

	it('kennt am Anfang des Verlaufs keine Seite davor', () => {
		browser(['/einstellungen/kalender'], 0);
		expect(seite_davor(u('/heute'))).toBeNull();
	});

	it('nimmt ohne Navigation API die zuletzt gezeigte Seite', () => {
		vi.stubGlobal('navigation', undefined);
		expect(seite_davor(u('/liste'))).toBe('/liste');
		expect(seite_davor(null)).toBeNull();
	});
});
