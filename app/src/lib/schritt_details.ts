/**
 * Was in einem Kochschritt steckt (2026-12-06, Entwurf „A“).
 *
 * Styr kennt die Zutaten des Rezepts. Steht eine davon im Schritt,
 * wird sie im Text hervorgehoben und steht mit ihrer Menge darunter –
 * beim Rühren muss niemand zur Zutatenliste hochscrollen. Dazu kommen
 * Zeiten („10 Minuten“, für den Timer im Kochmodus) und Hitze
 * („180 °C Umluft“, „mittlere Hitze“). Wie die Termine in
 * `termine.ts`: Styr liest mit, getippt wird weiter freier Text.
 *
 * Zutaten erkennt es nur an großgeschriebenen Wörtern – im Deutschen
 * sind das die Hauptwörter. So wird „salzen“ nicht zum Salz. Gefunden
 * wird auch Einzahl/Mehrzahl (`namensvarianten`), ein Wortanfang
 * („Knoblauchzehen“ zu Knoblauch) und das Ende eines Namens
 * („Tomaten“ zu Dosentomaten). Lieber eine Marke zu wenig als eine
 * falsche.
 */
import { namensvarianten } from './mehrzahl';
import { einheit_fuer, zahl_zeigen } from './menge';

export type SchrittZutat = {
	id: string;
	bezeichnung: string;
	menge: number | null;
	einheit: string | null;
};

export type Textteil = { text: string; zutat: boolean };
export type Zeit = { text: string; sekunden: number };
/** `grad` und `art` nur bei einer Ofentemperatur („180 °C Umluft“), nicht bei „mittlere Hitze“. */
export type Hitze = { text: string; grad?: number; art?: string };

export type SchrittDetails = {
	teile: Textteil[];
	zutaten: SchrittZutat[];
	zeiten: Zeit[];
	hitze: Hitze[];
};

const klein = (t: string) => t.toLocaleLowerCase('de');
const WORT = /\p{L}+/gu;

/** Alle Schreibweisen, unter denen eine Zutat im Text stehen kann. */
function formen(bezeichnung: string): { woerter: string[]; phrasen: string[] } {
	const woerter = new Set<string>();
	const phrasen = new Set<string>();
	// Freitext wie „Salz, Pfeffer“ oder „Salz und Pfeffer“: jeder Teil für sich.
	for (const teil of bezeichnung.split(/,|\bund\b|\boder\b|\//)) {
		const t = klein(teil.replace(/\(.*?\)/g, '').trim());
		if (!t) continue;
		const ws = t.match(WORT) ?? [];
		if (ws.length === 0) continue;
		if (ws.length > 1) phrasen.add(ws.join(' '));
		// Das letzte Wort trägt den Namen: „Rote Linsen“ → „Linsen“.
		const kern = ws[ws.length - 1];
		if (ws.length === 1 || kern.length >= 4) {
			woerter.add(kern);
			for (const v of namensvarianten(kern)) woerter.add(v);
		}
	}
	return { woerter: [...woerter], phrasen: [...phrasen] };
}

function passt(wort: string, form: string): boolean {
	if (wort === form) return true;
	// Wortanfang: „Knoblauchzehen“, „Zwiebelwürfel“.
	if (form.length >= 4 && wort.startsWith(form) && wort.length - form.length <= 7) return true;
	// Namensende: „Tomaten“ bei Dosentomaten, „Spinat“ bei Blattspinat.
	if (wort.length >= 4 && form.length > wort.length && form.endsWith(wort)) return true;
	return false;
}

/* --- Zeiten ---------------------------------------------------------- */

const ZAHLWORT: Record<string, number> = {
	ein: 1, eine: 1, einer: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6,
	sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12, fünfzehn: 15, zwanzig: 20, dreißig: 30
};
const ZAHL = String.raw`(\d+(?:[.,]\d+)?|${Object.keys(ZAHLWORT).join('|')})`;
const EINHEIT = String.raw`(Sekunden|Sekunde|Sek\.?|Minuten|Minute|Min\.?|min\.?|Stunden|Stunde|Std\.?)`;
const ZEIT_MUSTER = new RegExp(
	String.raw`(?<![\p{L}\d])(?:${ZAHL}(?:\s*(?:–|-|bis)\s*${ZAHL})?\s*${EINHEIT}|(?:(?:eine?r?n?)\s+)?(halbe?n?|anderthalb|eineinhalb)\s+(Stunden?))(?![\p{L}])`,
	'giu'
);

function zahl(t: string): number {
	const k = klein(t);
	return k in ZAHLWORT ? ZAHLWORT[k] : Number(k.replace(',', '.'));
}

function faktor(einheit: string): number {
	const e = klein(einheit);
	if (e.startsWith('sek')) return 1;
	if (e.startsWith('st')) return 3600;
	return 60;
}

/** 600 → „10 Min.“, 5400 → „1 Std. 30 Min.“, 30 → „30 Sek.“, 100 → „1 Min. 40 Sek.“ Ab zehn Minuten zählen Sekunden nicht mehr. */
export function dauer_text(sekunden: number): string {
	sekunden = Math.round(sekunden);
	if (sekunden < 60) return `${sekunden} Sek.`;
	if (sekunden < 600 && sekunden % 60 > 0) return `${Math.floor(sekunden / 60)} Min. ${sekunden % 60} Sek.`;
	const minuten = Math.round(sekunden / 60);
	if (minuten < 60) return `${minuten} Min.`;
	const h = Math.floor(minuten / 60);
	const m = minuten % 60;
	return m === 0 ? `${h} Std.` : `${h} Std. ${m} Min.`;
}

/** Der Text ohne seine Zeiten: „5 Minuten anbraten“ → „anbraten“. */
export const ohne_zeiten = (text: string): string => text.replace(ZEIT_MUSTER, ' ').replace(/\s+/g, ' ').trim();

function zeiten_lesen(text: string): Zeit[] {
	const aus: Zeit[] = [];
	for (const m of text.matchAll(ZEIT_MUSTER)) {
		if (m[4]) {
			const s = /^halb/i.test(m[4]) ? 1800 : 5400;
			aus.push({ text: dauer_text(s), sekunden: s });
			continue;
		}
		const f = faktor(m[3]);
		const von = zahl(m[1]) * f;
		const bis = m[2] ? zahl(m[2]) * f : null;
		if (!Number.isFinite(von) || von <= 0 || von > 48 * 3600) continue;
		// Bei „10–15 Minuten“ läuft der Timer bis zur ersten Zahl: dann nachsehen.
		const text_ = bis && bis > von ? `${dauer_text(von).replace(/ (Sek|Min|Std)\.$/, '')}–${dauer_text(bis)}` : dauer_text(von);
		aus.push({ text: text_, sekunden: von });
	}
	return aus;
}

/* --- Hitze ----------------------------------------------------------- */

const TEMPERATUR = /(?<!\d)(\d{2,3})\s*(?:°\s*C?|Grad(?:\s*Celsius)?)(?![\p{L}])/giu;
const STUFE = /(?<![\p{L}])(starke|hohe|mittlere|schwache|niedrige|kleine|milde|sanfte)[rn]?\s+Hitze/giu;
const OFENART: [RegExp, string][] = [
	[/umluft|heißluft/i, 'Umluft'],
	[/ober-?\s*(?:\/|und)\s*unterhitze|o\s*\/\s*u\b/i, 'Ober-/Unterhitze']
];

function hitze_lesen(text: string): Hitze[] {
	const aus: Hitze[] = [];
	const art = OFENART.find(([m]) => m.test(text))?.[1];
	for (const m of text.matchAll(TEMPERATUR)) {
		const grad = Number(m[1]);
		if (grad < 30 || grad > 300) continue;
		aus.push(art ? { text: `${grad} °C ${art}`, grad, art } : { text: `${grad} °C`, grad });
	}
	for (const m of text.matchAll(STUFE)) {
		const stufe = klein(m[1]);
		const t = `${stufe} Hitze`;
		if (!aus.some((h) => h.text === t)) aus.push({ text: t });
	}
	return aus;
}

/* --- Angaben am Schritt ---------------------------------------------- */

export type Schrittangaben = { dauer_s: number | null; grad: number | null; hitze: string | null };

/** Was ein Satz über Zeit und Hitze sagt, als Felder eines Schritts. Mehrere Zeiten zählen zusammen. */
export function angaben_aus_text(text: string): Schrittangaben {
	const zeiten = zeiten_lesen(text);
	const hitze = hitze_lesen(text);
	const ofen = hitze.find((h) => h.grad !== undefined);
	return {
		dauer_s: zeiten.length > 0 ? Math.max(1, Math.round(zeiten.reduce((summe, z) => summe + z.sekunden, 0))) : null,
		grad: ofen?.grad ?? null,
		hitze: ofen ? (ofen.art ?? null) : (hitze[0]?.text ?? null)
	};
}

/**
 * Zeiten und Hitze zum Anzeigen. Es gelten die Felder des Schritts, wie im
 * Zeitplan: Wer die Zeit entfernt, bekommt auch keine Uhr mehr. Sagen sie
 * dasselbe wie der Satz, kommt beides aus dem Satz: Dort steht es genauer
 * („3–4 Min.“, zwei Zeiten in einem Satz sind zwei Uhren).
 */
export function zeit_und_hitze(s: Schrittangaben & { text: string }): Pick<SchrittDetails, 'zeiten' | 'hitze'> {
	const t = angaben_aus_text(s.text);
	const zeiten =
		s.dauer_s === null ? [] : s.dauer_s === t.dauer_s ? zeiten_lesen(s.text) : [{ text: dauer_text(s.dauer_s), sekunden: s.dauer_s }];
	if (s.grad === null && s.hitze === null) return { zeiten, hitze: [] };
	if (s.grad === t.grad && s.hitze === t.hitze) return { zeiten, hitze: hitze_lesen(s.text) };
	const eigene: Hitze =
		s.grad === null
			? { text: s.hitze! }
			: { text: [`${s.grad} °C`, s.hitze].filter(Boolean).join(' '), grad: s.grad, ...(s.hitze ? { art: s.hitze } : {}) };
	return { zeiten, hitze: [eigene] };
}

/**
 * Jemand stellt Zeit oder Temperatur am Schritt um: Steht genau die alte
 * Angabe im Satz, zieht sie mit („45 Minuten köcheln“ → „50 Minuten
 * köcheln“). Sonst stünden zwei Zeiten nebeneinander.
 */
export function angaben_im_text(text: string, alt: Pick<Schrittangaben, 'dauer_s' | 'grad'>, neu: Pick<Schrittangaben, 'dauer_s' | 'grad'>): string {
	if (neu.dauer_s !== null && neu.dauer_s !== alt.dauer_s) {
		const treffer = [...text.matchAll(ZEIT_MUSTER)];
		if (treffer.length === 1 && !treffer[0][2] && zeiten_lesen(text)[0]?.sekunden === alt.dauer_s)
			text = text.replace(ZEIT_MUSTER, dauer_wort(neu.dauer_s));
	}
	if (neu.grad !== null && neu.grad !== alt.grad) {
		const treffer = [...text.matchAll(TEMPERATUR)];
		if (treffer.length === 1 && Number(treffer[0][1]) === alt.grad) text = text.replace(TEMPERATUR, (t) => t.replace(/^\d+/, String(neu.grad)));
	}
	return text;
}

/** 600 → „10 Minuten“, 5400 → „90 Minuten“, 3600 → „1 Stunde“: für den Satz. */
function dauer_wort(s: number): string {
	const mit = (n: number, eins: string, viele: string) => `${zahl_zeigen(n)} ${n === 1 ? eins : viele}`;
	if (s % 3600 === 0) return mit(s / 3600, 'Stunde', 'Stunden');
	if (s % 60 === 0) return mit(s / 60, 'Minute', 'Minuten');
	return mit(s, 'Sekunde', 'Sekunden');
}

/* --- Zusammen -------------------------------------------------------- */

export function schritt_details(text: string, zutaten: SchrittZutat[]): SchrittDetails {
	const markiert: { von: number; bis: number; zutat: SchrittZutat }[] = [];
	const belegt = (von: number, bis: number) => markiert.some((x) => von < x.bis && bis > x.von);
	const klein_text = klein(text);

	for (const z of zutaten) {
		const { woerter, phrasen } = formen(z.bezeichnung);
		// Mehrere Wörter zuerst („Rote Linsen“), dann einzelne.
		for (const p of phrasen) {
			let i = klein_text.indexOf(p);
			while (i >= 0) {
				const davor = text.charAt(i - 1);
				const danach = text.charAt(i + p.length);
				if (!/\p{L}/u.test(davor) && !/\p{L}/u.test(danach) && !belegt(i, i + p.length)) {
					markiert.push({ von: i, bis: i + p.length, zutat: z });
				}
				i = klein_text.indexOf(p, i + p.length);
			}
		}
		for (const m of text.matchAll(WORT)) {
			const wort = m[0];
			const von = m.index ?? 0;
			if (wort.charAt(0) === wort.charAt(0).toLocaleLowerCase('de')) continue;
			if (belegt(von, von + wort.length)) continue;
			const w = klein(wort);
			if (woerter.some((f) => passt(w, f))) markiert.push({ von, bis: von + wort.length, zutat: z });
		}
	}

	markiert.sort((a, b) => a.von - b.von);
	const teile: Textteil[] = [];
	let pos = 0;
	for (const m of markiert) {
		if (m.von > pos) teile.push({ text: text.slice(pos, m.von), zutat: false });
		teile.push({ text: text.slice(m.von, m.bis), zutat: true });
		pos = m.bis;
	}
	if (pos < text.length) teile.push({ text: text.slice(pos), zutat: false });

	const gesehen = new Set<string>();
	const gefunden: SchrittZutat[] = [];
	for (const m of markiert) {
		if (gesehen.has(m.zutat.id)) continue;
		gesehen.add(m.zutat.id);
		gefunden.push(m.zutat);
	}

	return { teile, zutaten: gefunden, zeiten: zeiten_lesen(text), hitze: hitze_lesen(text) };
}

/**
 * Zahl, Einheit und Name getrennt, für die großen Zahlen im Kochmodus:
 * „500“ „g“ „Möhren“, „2“ – „Zucchini“ (Stück fällt weg), ohne Menge
 * nur der Name.
 */
export function zutat_teile(z: SchrittZutat): { zahl: string | null; einheit: string | null; name: string } {
	if (z.menge === null) return { zahl: null, einheit: null, name: z.bezeichnung };
	const ohne = !z.einheit || z.einheit === 'Stück' || z.einheit === 'Stk.';
	return { zahl: zahl_zeigen(z.menge), einheit: ohne ? null : einheit_fuer(z.menge, z.einheit!), name: z.bezeichnung };
}

/** „500 g Möhren“, „2 Zucchini“ (Stück fällt weg), „Lasagneplatten“. */
export function zutat_marke(z: SchrittZutat): string {
	const t = zutat_teile(z);
	return [t.zahl, t.einheit, t.name].filter(Boolean).join(' ');
}
