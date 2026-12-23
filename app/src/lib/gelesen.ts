/**
 * Ein gelesenes Rezept auf dem Weg ins Rezeptdokument: aus freiem Text
 * (lib/text_lesen.ts) oder aus Fotos und Text mit einem Modell
 * (lib/server/ki_rezept.ts). Beide liefern nur Zeilen und Sätze. Mengen,
 * Einheiten, Zeiten, Hitze und Platz liest immer Styr selbst daraus, nach
 * denselben Regeln wie beim Import einer Webseite.
 */
import { falten } from './eingabe';
import { rezept_leer, satz_uebernehmen, schritt_aendern, schritt_einfuegen, stelle_von } from './rezept_bearbeiten';
import { HOECHSTENS, neuer_schritt, type Rezeptdokument, type Rezeptschritt, type Zutatzeile } from './rezept_dokument';
import { zutaten_lesen } from './rezept_lesen';
import { schritt_aus_satz } from './schritt_aus_satz';
import { zahlen_aus_worten } from './zahlworte';

/** Was dasteht, noch unausgewertet. */
export type Abschrift = {
	titel: string;
	beschreibung?: string | null;
	quelle?: string | null;
	portionen?: number | null;
	dauer_minuten?: number | null;
	/** `schritt`: Stelle des Schritts, zu dem die Zeile gehört. Ohne Angabe der erste, der sie nennt. */
	zutaten: { zeile: string; schritt?: number | null; fraglich?: boolean }[];
	schritte: { text: string; abschnitt?: string | null; fraglich?: boolean }[];
	/** Sind Name oder Portionen unsicher? */
	fraglich?: ('titel' | 'portionen')[];
};

/** Beginnt mit einer Menge, oder ist nur ein Name („Salz“). */
const EIGENE_ZUTAT = /^(?:(?:\d|[½¼¾⅓⅔⅛]|(?:eine?n?|etwas|ca\.|etwa)\s).*\p{Lu}|\p{Lu}[\p{L}-]*$)/u;

/** „500 g Mehl, 1 Würfel Hefe“ und „Salz, Pfeffer“ sind je zwei Zutaten, „1 Zwiebel, fein gewürfelt“ ist eine. */
export function zeile_teilen(zeile: string): string[] {
	const teile = zeile.split(/,(?!\d)|\s\+\s/).map((t) => t.trim()).filter(Boolean);
	return teile.length > 1 && teile.every((t) => EIGENE_ZUTAT.test(t)) ? teile : [zeile];
}

/** `portionen` null: steht nicht da. */
export type Gelesen = Omit<Rezeptdokument, 'portionen' | 'bildId'> & { portionen: number | null };

export function abschrift_auswerten(a: Abschrift): Gelesen {
	const fraglich: string[] = [...(a.fraglich ?? [])];
	const zeilen = a.zutaten.flatMap((z) => zeile_teilen(z.zeile).map((zeile) => ({ ...z, zeile }))).slice(0, HOECHSTENS.zutaten);
	const gelesen = zutaten_lesen(zeilen.map((z) => z.zeile));
	const je_schritt = new Map<number, Zutatzeile[]>();
	let lose: Zutatzeile[] = [];
	zeilen.forEach((z, i) => {
		if (!gelesen[i].name) return;
		if (z.fraglich) fraglich.push(gelesen[i].id);
		const nr = z.schritt ?? null;
		if (nr !== null && a.schritte[nr]) je_schritt.set(nr, [...(je_schritt.get(nr) ?? []), gelesen[i]]);
		else lose.push(gelesen[i]);
	});
	const schritte = a.schritte.slice(0, HOECHSTENS.schritte).map((s, nr): Rezeptschritt => {
		const eigene = je_schritt.get(nr) ?? [];
		// Was zu diesem Schritt gehört, zuerst. Was zu einem anderen gehört, bekommt er gar nicht zu sehen.
		const da = [...eigene, ...lose];
		const schritt = schritt_aus_satz({ text: s.text.slice(0, HOECHSTENS.text), abschnitt: s.abschnitt?.slice(0, HOECHSTENS.titel) || null }, da);
		for (const z of eigene.filter((x) => da.includes(x))) {
			// Der Satz nennt nur einen Teil („100 g vom Mehl“): Zusammen ist es wieder die Zeile aus der Liste.
			const teil = schritt.zutaten.find((x) => falten(x.name) === falten(z.name) && x.einheit === z.einheit);
			if (teil && teil.menge !== null && z.menge !== null) Object.assign(teil, { id: z.id, menge: Number((teil.menge + z.menge).toFixed(3)) });
			else schritt.zutaten.push(z);
		}
		lose = da.filter((z) => !eigene.includes(z));
		if (s.fraglich) fraglich.push(schritt.id);
		return schritt;
	});
	const text = (t: string | null | undefined, hoechstens: number) => t?.trim().slice(0, hoechstens) || null;
	const ids = new Set(['titel', 'portionen', ...schritte.flatMap((s) => [s.id, ...s.zutaten.map((z) => z.id)]), ...lose.map((z) => z.id)]);
	return {
		titel: text(a.titel, HOECHSTENS.titel) ?? '',
		beschreibung: text(a.beschreibung, HOECHSTENS.text),
		quelle: text(a.quelle, HOECHSTENS.name),
		portionen: a.portionen && a.portionen >= 1 && a.portionen <= 99 ? Math.round(a.portionen) : null,
		dauer_minuten: a.dauer_minuten && a.dauer_minuten >= 1 && a.dauer_minuten <= 30 * 1440 ? Math.round(a.dauer_minuten) : null,
		schritte,
		zutaten: lose,
		fraglich: fraglich.filter((x) => ids.has(x))
	};
}

/**
 * Setzt Gelesenes in ein Rezept ein. In ein leeres kommt alles; ist
 * inzwischen etwas da, bleibt es stehen: Schritte und Zutaten kommen dazu,
 * Name und Angaben nur, wo noch nichts steht. `stelle`: vor welchem
 * Schritt, sonst am Ende. `beginn` ist das Rezept, wie es war, als das
 * Lesen anfing: Wer seitdem die Portionen gestellt hat, behält sie.
 */
export function gelesenes_einsetzen(d: Rezeptdokument, g: Gelesen, o: { stelle?: number; beginn?: Rezeptdokument } = {}): Rezeptdokument {
	const leer = rezept_leer(d);
	const vorher = leer ? [] : d.schritte;
	const i = Math.min(o.stelle ?? vorher.length, vorher.length);
	const beginn = o.beginn ?? d;
	const portionen_frei = rezept_leer({ ...beginn, titel: '' }) && beginn.portionen === d.portionen;
	const titel_neu = !d.titel.trim() && !!g.titel;
	const portionen_neu = portionen_frei && (g.portionen !== null || g.fraglich.includes('portionen'));
	const fraglich = g.fraglich.filter((x) => (x === 'titel' ? titel_neu : x === 'portionen' ? portionen_neu : true));
	return {
		...d,
		titel: titel_neu ? g.titel : d.titel,
		beschreibung: d.beschreibung ?? g.beschreibung,
		quelle: d.quelle ?? g.quelle,
		portionen: portionen_neu ? (g.portionen ?? d.portionen) : d.portionen,
		dauer_minuten: d.dauer_minuten ?? (vorher.length === 0 ? g.dauer_minuten : null),
		schritte: vorher.toSpliced(i, 0, ...g.schritte),
		zutaten: [...d.zutaten, ...g.zutaten],
		fraglich: [...new Set([...(d.fraglich ?? []), ...fraglich])]
	};
}

/** Ein gesprochener Satz kommt an diesen Schritt, hinter das, was schon dasteht. Gelesen wird nur das Neue. Gibt es den Schritt noch nicht, entsteht er an der Stelle. */
export function gesprochenes_anhaengen(d: Rezeptdokument, id: string, stelle: number, gesprochen: string): Rezeptdokument {
	if (stelle_von(d, id) < 0) d = schritt_einfuegen(d, neuer_schritt({ id }), stelle);
	const alt = d.schritte[stelle_von(d, id)].text.trim();
	const text = `${alt}${alt && !/[.!?:,;]$/.test(alt) ? '.' : ''} ${zahlen_aus_worten(gesprochen.trim())}`.trim().slice(0, HOECHSTENS.text);
	return satz_uebernehmen(schritt_aendern(d, id, { text }), id, alt);
}
