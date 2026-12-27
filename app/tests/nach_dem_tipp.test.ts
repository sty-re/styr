import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Ein Fenster, das nur Zeiger kennt. */
const horcher = new Map<string, (e: { button: number }) => void>();
const zeiger = (art: string, button = 0) => horcher.get(art)!({ button });

describe('Nach dem Tipp', () => {
	let nach_dem_tipp: (tun: () => void) => void;
	let ganz_markieren: (e: never) => void;
	beforeEach(async () => {
		vi.useFakeTimers();
		vi.resetModules();
		horcher.clear();
		vi.stubGlobal('window', globalThis);
		vi.stubGlobal('addEventListener', (art: string, tun: (e: { button: number }) => void) => horcher.set(art, tun));
		({ nach_dem_tipp, ganz_markieren } = await import('#lib/nach_dem_tipp'));
		return () => {
			vi.useRealTimers();
			vi.unstubAllGlobals();
		};
	});

	it('wartet, solange gedrückt ist, und kommt erst nach dem Klick', () => {
		const tun = vi.fn();
		zeiger('pointerdown');
		nach_dem_tipp(tun);
		vi.runAllTimers();
		expect(tun).not.toHaveBeenCalled();
		zeiger('pointerup');
		// Der Klick kommt noch im selben Zug.
		expect(tun).not.toHaveBeenCalled();
		vi.runAllTimers();
		expect(tun).toHaveBeenCalledTimes(1);
		zeiger('pointerdown');
		zeiger('pointerup');
		vi.runAllTimers();
		expect(tun).toHaveBeenCalledTimes(1);
	});
	it('wartet auf keinen Finger, wenn keiner da ist, und wird aus dem Tipp ein Rollen, geht es auch weiter', () => {
		const tun = vi.fn();
		nach_dem_tipp(tun);
		vi.runAllTimers();
		zeiger('pointerdown');
		nach_dem_tipp(tun);
		zeiger('pointercancel');
		vi.runAllTimers();
		zeiger('pointerdown', 2);
		nach_dem_tipp(tun);
		vi.runAllTimers();
		expect(tun).toHaveBeenCalledTimes(3);
	});
	it('markiert die Zahl nach dem Loslassen noch einmal, aber nicht, wenn schon jemand tippt', () => {
		const feld = { value: '180', select: vi.fn() };
		vi.stubGlobal('document', { activeElement: feld });
		const antippen = () => {
			zeiger('pointerdown');
			ganz_markieren({ currentTarget: feld } as never);
			zeiger('pointerup');
		};
		antippen();
		vi.runAllTimers();
		expect(feld.select).toHaveBeenCalledTimes(2);
		antippen();
		feld.value = '2';
		vi.runAllTimers();
		expect(feld.select).toHaveBeenCalledTimes(3);
	});
});
