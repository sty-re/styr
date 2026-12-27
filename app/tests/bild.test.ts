/** Fotos verkleinern (lib/bild.ts), mit einer Leinwand aus Pappe. */
import { afterEach, expect, it, vi } from 'vitest';
import { bild_verkleinern } from '#lib/bild';

afterEach(() => vi.unstubAllGlobals());

it('malt ein durchsichtiges Bild auf weißen Grund, sonst würde er schwarz', async () => {
	const gemalt: string[] = [];
	const stift = {
		fillStyle: '',
		fillRect: (...r: number[]) => gemalt.push(`${stift.fillStyle} ${r.join()}`),
		drawImage: () => gemalt.push('Bild')
	};
	const leinwand = { width: 0, height: 0, getContext: () => stift, toBlob: (f: (b: Blob) => void) => f(new Blob(['x'])) };
	vi.stubGlobal('createImageBitmap', async () => ({ width: 3200, height: 1600, close: () => {} }));
	vi.stubGlobal('document', { createElement: () => leinwand });
	await bild_verkleinern(new Blob(['png']) as File);
	expect(gemalt).toEqual(['#fff 0,0,1600,800', 'Bild']);
});
