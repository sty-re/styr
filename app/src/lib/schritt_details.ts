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
import { ZAHL_IM_TEXT, zahl_lesen } from './eingabe';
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
const ZAHL = String.raw`(${ZAHL_IM_TEXT}|${Object.keys(ZAHLWORT).join('|')})`;
const EINHEIT = String.raw`(Sekunden|Sekunde|Sek\.?|Minuten|Minute|Min\.?|min\.?|Stunden|Stunde|Std\.?)`;
const ZEIT_MUSTER = new RegExp(
	// Nicht mitten in einer Zahl beginnen: Aus „1/2 Stunde“ würden sonst zwei Stunden.
	String.raw`(?<![\p{L}\d]|\d[/.,])(?:${ZAHL}(?:\s*(?:–|-|bis)\s*${ZAHL})?\s*${EINHEIT}|(?:(?:eine?r?n?)\s+)?(halbe?n?|anderthalb|eineinhalb)\s+(Stunden?))(?![\p{L}])`,
	'giu'
);

const zahl = (t: string): number => ZAHLWORT[klein(t)] ?? zahl_lesen(t) ?? NaN;

function faktor(einheit: string): number {
	const e = klein(einheit);
	if (e.startsWith('sek')) return 1;
	if (e.startsWith('st')) return 3600;
	return 60;
}
const KURZ: Record<number, string> = { 1: 'Sek.', 60: 'Min.', 3600: 'Std.' };
/** Stunden auf die Minute genau: „1/3 Stunde“ sind 20 Minuten und nicht 19,8. */
const in_sekunden = (n: number, f: number) => (f === 3600 ? Math.round(n * 60) * 60 : Math.round(n * f));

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

/** Länger ist kein Satz in einem Rezept (lib/rezept_dokument.ts, `HOECHSTENS.text`). Eine fremde Seite kann trotzdem einen haben, und der rechnete sonst sekundenlang. */
const ANFANG = 4000;

/** `davor`: der Text bis zu dieser Zeit. */
function zeiten_finden(ganz: string): (Zeit & { davor: string })[] {
	const text = ganz.slice(0, ANFANG);
	const aus: (Zeit & { davor: string })[] = [];
	for (const m of text.matchAll(ZEIT_MUSTER)) {
		const davor = text.slice(0, m.index);
		if (m[4]) {
			const s = /^halb/i.test(m[4]) ? 1800 : 5400;
			aus.push({ text: dauer_text(s), sekunden: s, davor });
			continue;
		}
		const f = faktor(m[3]);
		const [a, b] = [zahl(m[1]), m[2] ? zahl(m[2]) : NaN];
		const von = in_sekunden(a, f);
		if (!Number.isFinite(von) || von <= 0 || von > 48 * 3600) continue;
		// Bei „10–15 Minuten“ läuft der Timer bis zur ersten Zahl: dann nachsehen.
		aus.push({ text: b > a ? `${zahl_zeigen(a)}–${zahl_zeigen(b)} ${KURZ[f]}` : dauer_text(von), sekunden: von, davor });
	}
	return aus;
}
const zeiten_lesen = (text: string): Zeit[] => zeiten_finden(text).map(({ text, sekunden }) => ({ text, sekunden }));

const ALLE = /(?<!\p{L})alle\s+(?:(?:ca\.|etwa)\s+)?$/iu;
const NACH = /(?<!\p{L})nach\s+(?:(?:ca\.|etwa|rund)\s+)?$/iu;
/** Länger nimmt ein Rezept keinen Schritt an (lib/rezept_dokument.ts). */
const DAUER_HOECHSTENS_S = 30 * 86_400;

/**
 * Wie lange ein Schritt dauert. Mehrere Zeiten zählen zusammen. Was
 * währenddessen geschieht, zählt nicht dazu: „40 Minuten köcheln, alle 10
 * Minuten umrühren“, „30 Minuten backen, nach 15 Minuten wenden“.
 */
function dauer_lesen(text: string): number | null {
	const alle = zeiten_finden(text);
	const zaehlt = alle.filter(
		(z, i) =>
			!(ALLE.test(z.davor) && alle.some((x) => !ALLE.test(x.davor))) &&
			!(NACH.test(z.davor) && alle.slice(0, i).some((x) => x.sekunden >= z.sekunden))
	);
	const summe = zaehlt.reduce((s, z) => s + z.sekunden, 0);
	return summe > 0 && summe <= DAUER_HOECHSTENS_S ? Math.max(1, Math.round(summe)) : null;
}

/* --- Hitze ----------------------------------------------------------- */

const TEMPERATUR = /(?<!\d)(\d{2,3})\s*(?:°\s*C?|Grad(?:\s*Celsius)?)(?![\p{L}])/giu;
const STUFE = /(?<![\p{L}])(starke|hohe|mittlere|schwache|niedrige|kleine|milde|sanfte)[rn]?\s+Hitze/giu;
const OFENART = /umluft|heißluft|ober-?\s*(?:\/|und)\s*unterhitze|(?<!\p{L})o\s*\/\s*u\b/giu;

type Stelle = { von: number; bis: number };
const stelle = (m: RegExpExecArray): Stelle => ({ von: m.index, bis: m.index + m[0].length });

/** Wie eng Temperatur und Betriebsart beieinanderstehen, am Text dazwischen. Unendlich: Sie haben nichts miteinander zu tun. */
function fern(text: string, grad: Stelle, art: Stelle): number {
	const davor = grad.bis <= art.von;
	const zwischen = davor ? text.slice(grad.bis, art.von) : text.slice(art.bis, grad.von);
	if (!davor && /^\s*:\s*$/.test(zwischen)) return 0;
	if (/^\s*$/.test(zwischen)) return davor ? 1 : 2;
	// „180 Grad (Umluft)“, aber nicht „200 Grad (Umluft 180 Grad)“.
	if (/^\s*\(\s*$/.test(zwischen)) return davor && /^\s*\)/.test(text.slice(art.bis)) ? 1 : 5;
	if (/^\s+(?:bei|mit|auf|ca\.)\s+$/i.test(zwischen)) return 3;
	return /^\s*[,/–-]\s*$/.test(zwischen) ? 4 : Infinity;
}

/**
 * Welche Betriebsart zu welcher Temperatur gehört: „180 °C Ober-/Unterhitze
 * (160 °C Umluft)“, „200 Grad (Umluft 180 Grad)“, „E-Herd: 200 °C/Umluft: 175
 * °C“. Jede Art gehört zu der Temperatur, an der sie steht. Steht keine an
 * einer und ist es nur eine („Im Umluftofen bei 160 °C“), gilt sie für alle.
 */
function ofenarten(text: string, grade: readonly Stelle[]): (string | null)[] {
	const arten = [...text.matchAll(OFENART)].map((m) => ({ art: /luft/i.test(m[0]) ? 'Umluft' : 'Ober-/Unterhitze', ...stelle(m) }));
	const aus: { art: string; fern: number }[] = [];
	for (const a of arten) {
		const zu = grade.map((g) => fern(text, g, a));
		const nah = Math.min(...zu);
		const i = zu.indexOf(nah);
		if (nah < (aus[i]?.fern ?? Infinity)) aus[i] = { art: a.art, fern: nah };
	}
	// Nur eine Art, und sie steht an der ersten Temperatur oder an keiner: Dann gilt sie auch danach.
	const eine = new Set(arten.map((a) => a.art)).size === 1 || grade.length === 1;
	const sonst = eine && (aus[0] || !aus.some(Boolean)) ? (arten[0]?.art ?? null) : null;
	return grade.map((_, i) => aus[i]?.art ?? sonst);
}

function hitze_lesen(ganz: string): Hitze[] {
	const text = ganz.slice(0, ANFANG);
	const aus: Hitze[] = [];
	const grade = [...text.matchAll(TEMPERATUR)].filter((m) => Number(m[1]) >= 30 && Number(m[1]) <= 300);
	const arten = ofenarten(text, grade.map(stelle));
	grade.forEach((m, i) => {
		const [grad, art] = [Number(m[1]), arten[i]];
		aus.push(art ? { text: `${grad} °C ${art}`, grad, art } : { text: `${grad} °C`, grad });
	});
	for (const m of text.matchAll(STUFE)) {
		const stufe = klein(m[1]);
		const t = `${stufe} Hitze`;
		if (!aus.some((h) => h.text === t)) aus.push({ text: t });
	}
	return aus;
}

/* --- Angaben am Schritt ---------------------------------------------- */

export type Schrittangaben = { dauer_s: number | null; grad: number | null; hitze: string | null };

/** Was ein Satz über Zeit und Hitze sagt, als Felder eines Schritts. */
export function angaben_aus_text(text: string): Schrittangaben {
	const hitze = hitze_lesen(text);
	const ofen = hitze.find((h) => h.grad !== undefined);
	return {
		dauer_s: dauer_lesen(text),
		grad: ofen?.grad ?? null,
		hitze: ofen ? (ofen.art ?? null) : (hitze[0]?.text ?? null)
	};
}

/** Zählt hoch, wenn Styr Sätze anders liest als bisher. Steht am Rezept (`rezept.lesart`). */
export const LESART = 2;
/** Nur in solchen Sätzen las Styr bis zum 2026-12-27 etwas anderes. Die meisten Schritte sind damit gleich fertig. */
const ANDERS_GELESEN = /\d\/\d|(?<!\p{L})(?:alle|nach)(?!\p{L})|luft|unterhitze/iu;

/**
 * Ein Schritt aus einem Rezept, das zuletzt mit der ersten Lesart gesichert
 * wurde. Bis zum 2026-12-27 landete an einem Schritt die Summe aller Zeiten,
 * aus „1/2 Stunde“ zwei Stunden, und zu jeder Temperatur die eine
 * Betriebsart, die irgendwo im Satz stand. Steht dort genau das, hat es
 * niemand so eingestellt, und es gilt, was im Satz steht. Beim nächsten
 * Sichern steht es richtig da, und was jemand danach einstellt, bleibt.
 */
export function berichtigt<T extends Pick<Schrittangaben, 'dauer_s' | 'grad' | 'hitze'> & { text: string }>(s: T): T {
	if ((s.dauer_s === null && s.hitze === null) || !ANDERS_GELESEN.test(s.text)) return s;
	const jetzt = angaben_aus_text(s.text);
	const frueher_s = zeiten_lesen(s.text.replace(/\d+\/(?=\d)/g, '')).reduce((summe, z) => summe + z.sekunden, 0);
	const frueher_art = /umluft|heißluft/i.test(s.text) ? 'Umluft' : /ober-?\s*(?:\/|und)\s*unterhitze|o\s*\/\s*u\b/i.test(s.text) ? 'Ober-/Unterhitze' : null;
	return {
		...s,
		dauer_s: s.dauer_s !== null && s.dauer_s === frueher_s ? (jetzt.dauer_s ?? s.dauer_s) : s.dauer_s,
		hitze: s.hitze !== null && s.grad !== null && s.grad === jetzt.grad && s.hitze === frueher_art ? jetzt.hitze : s.hitze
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
	const im_satz = zeiten_lesen(s.text);
	const zeiten = s.dauer_s === null ? [] : s.dauer_s === t.dauer_s ? im_satz : [{ text: dauer_text(s.dauer_s), sekunden: s.dauer_s }];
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
