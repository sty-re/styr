/**
 * Ein Schritt, wie man ihn erzählt oder wie er in einem Kochbuch steht:
 * ein Satz, dazu vielleicht Zutaten aus der Liste. Benutzt von den
 * Befehlen (lib/server/rezept_handgriffe.ts) und beim Lesen von Fotos und
 * freiem Text (lib/gelesen.ts).
 */
import { falten } from './eingabe';
import { gleiche_einheit } from './menge';
import { neue_zutat, neuer_schritt, type Rezeptschritt, type Zutatzeile } from './rezept_dokument';
import { zutaten_lesen } from './rezept_lesen';
import { satz_lesen } from './satz_lesen';
import { schritt_details } from './schritt_details';
import { ablauf_ableiten } from './verben';

/** Ein Schritt, wie man ihn erzählt. Was fehlt, liest Styr aus dem Satz. */
export type Schrittangabe = {
	text: string;
	zutaten?: string[];
	abschnitt?: string | null;
	dauer_minuten?: number | null;
	laeuft_allein?: boolean;
	platz?: string | null;
	grad?: number | null;
	hitze?: string | null;
};

export const sekunden = (minuten: number | null) => (minuten === null ? null : Math.max(1, Math.round(minuten * 60)));

/** Was der Haushalt schon als Zutat ohne Schritt eingetragen hat, soll nicht doppelt dastehen. */
function von_den_losen_nehmen(z: Zutatzeile, lose: Zutatzeile[]): Zutatzeile {
	const i = lose.findIndex((l) => falten(l.name) === falten(z.name) && (l.menge === null || z.menge === null || gleiche_einheit(l.einheit, z.einheit)));
	if (i < 0) return z;
	const l = lose[i];
	if (l.menge !== null && z.menge !== null && l.menge > z.menge) {
		l.menge = Number((l.menge - z.menge).toFixed(3));
		return z;
	}
	lose.splice(i, 1);
	return z.menge === null ? l : { ...l, menge: z.menge, einheit: z.einheit };
}

/**
 * Aus einem Satz wird ein Schritt: „800 g Tomaten dazugeben, 45 Minuten
 * köcheln“ bringt Zutat, Zeit und Platz mit. `lose` sind die Zutaten des
 * Rezepts ohne Schritt; was der Satz davon nennt, wandert in den Schritt.
 */
export function schritt_aus_satz(a: Schrittangabe, lose: Zutatzeile[]): Rezeptschritt {
	const g = satz_lesen(a.text);
	const genannt = zutaten_lesen(a.zutaten ?? []);
	const zutaten = [
		// Ausdrücklich angegeben schlägt aus dem Satz gelesen.
		...g.zutaten.filter((z) => !genannt.some((x) => falten(x.name) === falten(z.name))).map((z) => neue_zutat(z)),
		...genannt
	].map((z) => von_den_losen_nehmen(z, lose));
	const im_satz = new Set(schritt_details(g.text, lose.map((z) => ({ ...z, bezeichnung: z.name }))).zutaten.map((z) => z.id));
	for (const z of lose.filter((l) => im_satz.has(l.id) && !zutaten.some((x) => falten(x.name) === falten(l.name)))) {
		zutaten.push(z);
		lose.splice(lose.indexOf(z), 1);
	}
	const dauer_s = a.dauer_minuten === undefined ? g.dauer_s : sekunden(a.dauer_minuten);
	const ablauf = ablauf_ableiten(g.text, g);
	return neuer_schritt({
		text: g.text,
		abschnitt: a.abschnitt ?? null,
		dauer_s,
		laeuft_allein: a.laeuft_allein ?? (dauer_s !== null && ablauf.laeuft_allein),
		platz: a.platz === undefined ? ablauf.platz : a.platz,
		grad: a.grad === undefined ? g.grad : a.grad,
		hitze: a.hitze === undefined ? g.hitze : a.hitze,
		zutaten
	});
}
