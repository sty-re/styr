/** Was einmal für die ganze App am Fenster hängt (routes/+layout.svelte): Beim nächsten Umbau soll es nicht still verschwinden. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const layout = readFileSync('src/routes/+layout.svelte', 'utf8');
const fenster = /<svelte:window([\s\S]*?)\n\/>/.exec(layout)![1];

describe('Am Fenster', () => {
	it('gilt der zweite Klick eines Doppelklicks nur dem, was der erste traf', () => {
		expect(fenster).toMatch(/onclickcapture=\{\(e\) => \{\s*doppelklick\(e\);\s*if \(!e\.defaultPrevented\) tipp_weiterreichen\(e\);/);
		expect(fenster).toMatch(/onpointerdowncapture=\{\(e\) => \{\s*aufgesetzt\(e\);/);
	});

	it('gilt eine gehaltene Taste einmal, noch vor allem anderen', () => {
		expect(fenster).toMatch(/onkeydowncapture=\{\(e\) => \{\s*gehalten\(e\);/);
	});

	it('öffnet der Browser keine Datei, die hineinfällt', () => {
		for (const art of ['ondragover', 'ondrop']) expect(fenster).toContain(`${art}={nicht_oeffnen}`);
	});
});

describe('Der Hinweis', () => {
	const hinweis = readFileSync('src/lib/components/Hinweis.svelte', 'utf8');
	it('zieht in das oberste offene Blatt um, bevor er erscheint, und danach wieder an seinen Platz', () => {
		expect(hinweis).toMatch(/\$effect\.pre\(\(\) => \{\s*if \(!hinweis\.aktuell \|\| !platz\) return;\s*umziehen\(\);/);
		expect(hinweis).toMatch(/&& umziehen\(\)\) nach_vorn\(\);/);
		expect(hinweis).toContain('else heim.after(platz);');
	});
	it('wartet, solange die Maus auf seinem Knopf oder ein Blatt über ihm liegt', () => {
		expect(hinweis).toMatch(/hinweis_halten\(!!knopf_hier\?\.matches\(':hover'\) \|\| oberstes\(\) !== hier\.closest\('dialog'\)\);/);
	});
});
