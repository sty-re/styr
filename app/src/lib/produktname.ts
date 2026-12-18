/**
 * Aus dem Namen von Open Food Facts einen Vorschlag für Styr machen
 * (2026-12-06, styr-intern #66). Reine Funktionen, getestet in
 * tests/station.test.ts.
 *
 * „Bio Tomaten gehackt 400 g“ von der Marke „Gut & Günstig“ soll zu
 * „Tomaten, gehackt“ werden und „Tomaten“ im Vorrat finden. Dafür
 * müssen Marke, Menge und Werbewörter aus dem Namen.
 */
import { falten, menge_zerlegen, treffer_finden, type Bekanntes } from './eingabe';
import { einheit_grundform } from './menge';
import { namensvarianten } from './mehrzahl';

/** Wörter, die nichts über die Ware sagen. Klein geschrieben. */
const WERBEWOERTER = new Set([
	'bio',
	'classic',
	'klassisch',
	'original',
	'premium',
	'fein',
	'feine',
	'feiner',
	'extra',
	'neu',
	'beste',
	'bester',
	'gourmet',
	'deluxe',
	'natur',
	'pur',
	'regional',
	'family',
	'familienpackung',
	'xxl',
	'vorratspackung',
	'markenqualität',
	'qualität',
	'ja!',
	'gut',
	'günstig',
	'&'
]);

/** Einheiten, die sich aus „500 g“ lesen lassen und für den Vorrat taugen. */
const MASSE = new Set(['g', 'kg', 'ml', 'l']);

/** Maßeinheiten in Produktnamen, kurz und ausgeschrieben. */
const MASS_WORT = 'kg|g|ml|cl|l|liter|litre|gramm|gr|kilogramm|kilo|milliliter';

export type Packung = { menge: number; einheit: string } | null;

/**
 * `quantity` von Open Food Facts ist freier Text: „500 g“, „6 x 1 l“,
 * „40 Stück“, „1L“. Nur was sich eindeutig lesen lässt, kommt zurück;
 * „6 x 1 l“ ist ein Multipack und zählt als 6 Packungen.
 */
export function packung_lesen(text: string | null | undefined): Packung {
	if (!text) return null;
	const t = text.toLowerCase().replace(',', '.').trim();
	const mal = t.match(/^(\d+)\s*[x×]\s*/);
	if (mal) return { menge: Number(mal[1]), einheit: 'Packung' };
	const { menge, einheit } = menge_zerlegen(t.split(/[(/;]/)[0]);
	if (menge === null || !(menge > 0)) return null;
	if (einheit === null) return { menge, einheit: 'Stück' };
	const e = einheit_grundform(einheit);
	if (MASSE.has(e) || e === 'Stück' || e === 'stück' || e === 'stk') return { menge, einheit: e === 'stk' || e === 'stück' ? 'Stück' : e };
	return null;
}

/**
 * Name ohne Marke, Menge und Werbewörter. „Gut & Günstig Bio Tomaten
 * gehackt 400 g“ → „Tomaten gehackt“. Leer, wenn nichts übrig bleibt.
 */
export function name_bereinigen(bezeichnung: string, marke: string | null = null): string {
	let t = ` ${bezeichnung.replace(/\s+/g, ' ').trim()} `;
	for (const m of (marke ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
		t = t.replace(new RegExp(`\\s${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s`, 'ig'), ' ');
	}
	// Mengenangaben: „400 g“, „1,5l“, „6 x 1 l“, „40 Stück“, auch ausgeschrieben
	// („1 Liter“, 2026-12-06: Coca-Cola wurde sonst zum Lebensmittel „1 Liter“).
	t = t.replace(new RegExp(`\\s\\d+\\s*[x×]\\s*\\d+[.,]?\\d*\\s*(${MASS_WORT})(?=\\s|$)`, 'gi'), ' ');
	t = t.replace(new RegExp(`\\s\\d+[.,]?\\d*\\s*(${MASS_WORT}|stück|stk|st\\.?|pcs|pc)(?=\\s|$)`, 'gi'), ' ');
	t = t.replace(/[%]+/g, ' ');
	const woerter = t
		.split(' ')
		.map((w) => w.replace(/^[„"'(]+|[“"'),.]+$/g, ''))
		.filter((w) => w && !WERBEWOERTER.has(w.toLowerCase()));
	const rest = woerter.join(' ').trim();
	// Bleibt nur eine Zahl oder gar nichts, heißt die Ware wie die Marke („Coca-Cola“).
	if (/[\p{L}]{2,}/u.test(rest)) return rest;
	return (marke ?? '').split(',')[0].trim();
}

/**
 * Vorschläge aus dem, was Styr schon kennt: erst das ganze bereinigte
 * Wort, dann jedes Wort einzeln mit Ein- und Mehrzahl („Tomaten“ findet
 * „Tomate“). Höchstens `anzahl`, ohne Doppelte.
 */
export function vorschlaege_finden(
	bereinigt: string,
	bekannte: readonly (Bekanntes & { id: string })[],
	anzahl = 4
): (Bekanntes & { id: string })[] {
	if (!bereinigt) return [];
	const raus: (Bekanntes & { id: string })[] = [];
	const nehmen = (l: Bekanntes & { id: string }) => {
		if (!raus.some((r) => r.id === l.id)) raus.push(l);
	};

	const gefaltet = falten(bereinigt);
	for (const l of bekannte) if (falten(l.name) === gefaltet) nehmen(l);

	const woerter = bereinigt.split(/[\s,]+/).filter((w) => w.length >= 3);
	for (const w of woerter) {
		const formen = [w.toLowerCase(), ...namensvarianten(w)];
		for (const l of bekannte) {
			if (formen.includes(l.name.toLowerCase())) nehmen(l);
		}
	}
	for (const w of [bereinigt, ...woerter]) {
		for (const t of treffer_finden(w, bekannte, anzahl)) {
			const l = bekannte.find((b) => b.name === t.name);
			if (l) nehmen(l);
		}
	}
	return raus.slice(0, anzahl);
}

/** „Tomaten gehackt“ → „Tomaten, gehackt“: der Name, den ein neues Lebensmittel bekäme. */
export function neuer_name(bereinigt: string): string {
	const w = bereinigt.split(' ').filter(Boolean);
	if (w.length === 0) return '';
	const erstes = w[0].charAt(0).toUpperCase() + w[0].slice(1);
	if (w.length === 1) return erstes;
	// Kleingeschriebene Beschreibung hinter dem Hauptwort mit Komma, wie im Konzept.
	const rest = w.slice(1).join(' ');
	return /^[a-zäöüß]/.test(w[1]) ? `${erstes}, ${rest}` : `${erstes} ${rest}`;
}

/** `quantity` von Open Food Facts für die Anzeige: „6pcs“ → „6 Stück“. */
export function packung_zeigen(text: string): string {
	return text.replace(/(\d)\s*(pcs|pc|pieces|stk)\b\.?/gi, '$1 Stück').replace(/(\d)(g|kg|ml|l)\b/gi, '$1 $2');
}
