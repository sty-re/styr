/**
 * Was eine Fassung von heute unterscheidet (2026-12-23), zum Ansehen vor
 * dem Zurückholen. Gezeigt wird die Fassung; was heute dort steht und
 * beim Zurückholen ginge, ist `weg`, was dazukäme, `dazu`.
 */
import { gleich } from './rezept_abgleich';
import type { Rezeptdokument, Rezeptschritt, Zutatzeile } from './rezept_dokument';
import { menge_zeigen } from './menge';
import { dauer_text } from './schritt_details';

export type Wortteil = { text: string; art: 'gleich' | 'weg' | 'dazu' };
export type Angabe = { name: string; heute: string | null; damals: string | null };
export type Schrittvergleich = {
	id: string;
	art: 'gleich' | 'weg' | 'dazu' | 'anders';
	text: Wortteil[];
	/** Zutaten, Zeit und Hitze. Bei gleichen Schritten leer. */
	angaben: Angabe[];
	unterrezept: string | null;
};

/** Wort für Wort, längste gemeinsame Folge. Sätze sind kurz, das Quadrat ist klein. */
export function worte_vergleichen(heute: string, damals: string): Wortteil[] {
	const [a, b] = [heute, damals].map((t) => t.match(/\S+\s*/g) ?? []);
	const w = (t: string) => t.trim();
	const l = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
	for (let i = a.length - 1; i >= 0; i--)
		for (let j = b.length - 1; j >= 0; j--) l[i][j] = w(a[i]) === w(b[j]) ? l[i + 1][j + 1] + 1 : Math.max(l[i + 1][j], l[i][j + 1]);
	const aus: Wortteil[] = [];
	const dazu = (text: string, art: Wortteil['art']) => {
		const z = aus.at(-1);
		if (z?.art === art) z.text += ` ${w(text)}`;
		else aus.push({ text: w(text), art });
	};
	let [i, j] = [0, 0];
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && w(a[i]) === w(b[j])) {
			dazu(b[j++], 'gleich');
			i++;
		} else if (j >= b.length || (i < a.length && l[i + 1][j] >= l[i][j + 1])) dazu(a[i++], 'weg');
		else dazu(b[j++], 'dazu');
	}
	return aus;
}

const hitze = (s: Rezeptschritt) => (s.grad === null ? s.hitze : [`${s.grad} °C`, s.hitze].filter(Boolean).join(' '));
const menge = (z: Zutatzeile) => menge_zeigen(z.menge, z.einheit) || 'etwas';

export function zutaten_vergleichen(heute: readonly Zutatzeile[], damals: readonly Zutatzeile[]): Angabe[] {
	const h = new Map(heute.map((z) => [z.id, z]));
	const d = new Set(damals.map((z) => z.id));
	return [
		...damals.map((z) => {
			const x = h.get(z.id);
			return { name: z.name, heute: x ? menge(x) : null, damals: menge(z) };
		}),
		...heute.filter((z) => !d.has(z.id)).map((z) => ({ name: z.name, heute: menge(z), damals: null }))
	];
}

type MitFoto = { bildId: string | null };
const foto_zeile = (name: string, heute: MitFoto, damals: MitFoto): Angabe[] =>
	heute.bildId === damals.bildId ? [] : [{ name, heute: null, damals: damals.bildId === null ? 'keins' : 'ein anderes' }];

function schritt_vergleichen(heute: Rezeptschritt | undefined, damals: Rezeptschritt | undefined): Schrittvergleich {
	const s = (damals ?? heute)!;
	if (!heute || !damals) {
		const art = damals ? 'dazu' : 'weg';
		return { id: s.id, art, text: s.text ? [{ text: s.text, art }] : [], angaben: [], unterrezept: s.unterrezept?.id ?? null };
	}
	if (gleich(heute, damals)) return { id: s.id, art: 'gleich', text: [{ text: s.text, art: 'gleich' }], angaben: [], unterrezept: s.unterrezept?.id ?? null };
	const zeile = (name: string, h: string | null, d: string | null) => (h === d ? [] : [{ name, heute: h, damals: d }]);
	const zeit = (x: Rezeptschritt) => (x.dauer_s === null ? null : dauer_text(x.dauer_s));
	return {
		id: s.id,
		art: 'anders',
		text: worte_vergleichen(heute.text, damals.text),
		angaben: [
			...zutaten_vergleichen(heute.zutaten, damals.zutaten).filter((z) => z.heute !== z.damals),
			...zeile('Hitze', hitze(heute), hitze(damals)),
			...zeile('Zeit', zeit(heute), zeit(damals)),
			...foto_zeile('Foto', heute, damals)
		],
		unterrezept: s.unterrezept?.id ?? null
	};
}

/** Die Schritte der Fassung; was es nur heute gibt, steht hinter seinem Vorgänger. */
export function schritte_vergleichen(heute: Rezeptdokument, damals: Rezeptdokument): Schrittvergleich[] {
	const h = new Map(heute.schritte.map((s) => [s.id, s]));
	const d = new Set(damals.schritte.map((s) => s.id));
	const aus = damals.schritte.map((s) => schritt_vergleichen(h.get(s.id), s));
	heute.schritte.forEach((s, i) => {
		if (d.has(s.id)) return;
		const davor = heute.schritte[i - 1]?.id;
		aus.splice(davor ? aus.findIndex((x) => x.id === davor) + 1 : 0, 0, schritt_vergleichen(s, undefined));
	});
	return aus;
}

/** Was sich am Rezept selbst unterscheidet, ohne Name und Beschreibung: Die stehen als Text darüber. */
export function kopf_vergleichen(heute: Rezeptdokument, damals: Rezeptdokument): Angabe[] {
	const zeile = (name: string, h: string | null, d: string | null): Angabe[] => (h === d ? [] : [{ name, heute: h, damals: d }]);
	const minuten = (m: number | null) => (m === null ? null : dauer_text(m * 60));
	return [
		...zeile('Portionen', String(heute.portionen), String(damals.portionen)),
		...zeile('Dauer', minuten(heute.dauer_minuten), minuten(damals.dauer_minuten)),
		...zeile('Quelle', heute.quelle, damals.quelle),
		...foto_zeile('Titelbild', heute, damals)
	];
}
