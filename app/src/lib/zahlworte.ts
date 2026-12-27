/**
 * Gesprochene Mengen als Ziffern: „zweihundertfünfzig Gramm“ wird
 * „250 Gramm“, „eine halbe Zwiebel“ wird „1/2 Zwiebel“. Manche
 * Spracherkennung schreibt Zahlen aus, Styr liest Mengen aber aus Ziffern.
 *
 * „ein“ und „eine“ bleiben: Meist ist es kein Zählen („in einer Pfanne“).
 */
const EINER: Record<string, number> = { ein: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9 };
const BIS_ZWANZIG: Record<string, number> = {
	...EINER, zehn: 10, elf: 11, zwölf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19
};
const ZEHNER: Record<string, number> = { zwanzig: 20, dreißig: 30, dreissig: 30, vierzig: 40, fünfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90 };

/** „fünfundzwanzig“ → 25, „eintausendzweihundert“ → 1200. null: keine Zahl. */
export function wortzahl(wort: string): number | null {
	const w = wort.toLocaleLowerCase('de');
	if (!w) return null;
	if (Object.hasOwn(BIS_ZWANZIG, w)) return BIS_ZWANZIG[w];
	if (Object.hasOwn(ZEHNER, w)) return ZEHNER[w];
	for (const [name, wert] of [['tausend', 1000], ['hundert', 100]] as const) {
		const i = w.indexOf(name);
		if (i < 0) continue;
		const vorn = i === 0 ? 1 : wortzahl(w.slice(0, i));
		const rest = w.slice(i + name.length).replace(/^und/, '');
		const hinten = rest ? wortzahl(rest) : 0;
		return vorn === null || hinten === null || hinten >= wert ? null : vorn * wert + hinten;
	}
	const m = w.match(/^(.+)und(.+)$/);
	return m && Object.hasOwn(EINER, m[1]) && Object.hasOwn(ZEHNER, m[2]) ? EINER[m[1]] + ZEHNER[m[2]] : null;
}

/** „Sieben Eier“, „sieben große Zwiebeln“, „sieben bis acht Minuten“. In „das Mehl sieben und …“ ist es das Verb. */
const GEZAEHLTES = /^\s+(?:bis\s|(?:(?!(?:und|oder|dann|danach|mit|in|im|ins|auf|für|zu|zum|zur|über|unter|durch)\s)\p{Ll}+\s+)?\p{Lu})/u;

const BRUCH: Record<string, string> = { halb: '1/2', viertel: '1/4', dreiviertel: '3/4', drittel: '1/3', achtel: '1/8' };

export function zahlen_aus_worten(text: string): string {
	return (
		text
			// „halbe Stunde“ liest schritt_details.ts als Zeit, das bleibt.
			.replace(/(?<!\p{L})(?:[Ee]ine?[nrs]?\s+)?([Hh]alb|[Vv]iertel|[Dd]reiviertel|[Dd]rittel|[Aa]chtel)(?:e[nrs]?)?(?:\s+(?=\p{Lu})(?!Stunde)|(?=liter))/gu, (_, b: string) => `${BRUCH[b.toLocaleLowerCase('de')]} `)
			.replace(/(?<!\p{L})(?:anderthalb|(\p{L}+)einhalb)(?!\p{L})/giu, (ganz, n?: string) => {
				const zahl = n === undefined ? 1 : wortzahl(n);
				return zahl === null ? ganz : `${zahl},5`;
			})
			.replace(/(?<![\p{L}-])\p{L}+(?![\p{L}-])/gu, (w, wo: number, ganz: string) => {
				const n = wortzahl(w);
				if (n === 7 && !GEZAEHLTES.test(ganz.slice(wo + w.length))) return w;
				return n === null || n === 1 ? w : String(n);
			})
	);
}
