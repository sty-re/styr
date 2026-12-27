/**
 * Handgriffe am Rezeptdokument (2026-12-23), für den Editor
 * (lib/rezept_editor.svelte.ts): einfügen, verschieben, teilen,
 * verbinden, Zutaten setzen. Jeder nimmt ein Dokument und gibt ein neues
 * zurück; was sich nicht ändert, bleibt dasselbe Objekt. So genügt fürs
 * Rückgängig der alte Stand.
 *
 * Wer worauf wartet (`nach`), bleibt dabei heil: Auf einen gelöschten
 * Schritt wartet niemand mehr, sondern auf das davor.
 */
import { falten } from './eingabe';
import { ablauf_ableiten, satz_bauen, verb_des_satzes, type Verb } from './verben';
import { HOECHSTENS, hat_kreis, neuer_schritt, vorgaenger, type Rezeptdokument, type Rezeptschritt, type Zutatzeile } from './rezept_dokument';
import { satz_lesen, stelle_danach } from './satz_lesen';
import { menge_im_satz_umstellen, mengen_hinten, mengen_mitziehen, mit_menge_im_satz } from './satz_mengen';
import { mengen_aus_satz } from './satz_zutaten';
import { angaben_aus_text, angaben_im_text, schritt_details } from './schritt_details';
import { neue_id } from './uuid';

const mit_schritten = (d: Rezeptdokument, schritte: Rezeptschritt[]): Rezeptdokument => ({ ...d, schritte });
export const stelle_von = (d: Rezeptdokument, id: string) => d.schritte.findIndex((s) => s.id === id);

/** Nichts eingetragen: Beim Weitergehen verschwindet so ein Schritt wieder. */
export const ist_leer = (s: Rezeptschritt) =>
	!s.text.trim() && !s.abschnitt && s.zutaten.length === 0 && s.bildId === null && !s.unterrezept && s.dauer_s === null && s.grad === null && !s.hitze;

export const rezept_leer = (d: Rezeptdokument) =>
	!d.titel.trim() && !d.beschreibung && !d.quelle && d.bildId === null && d.zutaten.length === 0 && d.schritte.every(ist_leer);

/* --- Worauf ein Schritt wartet --------------------------------------- */

const gleiche_menge = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Schreibt die Vorgänger zurück, so knapp wie möglich: Wer nur auf den vorigen wartet, braucht keine Angabe. */
export function warten_setzen(schritte: Rezeptschritt[], vor: readonly string[][]): Rezeptschritt[] {
	return schritte.map((s, i) => {
		const ids = [...new Set(vor[i])].filter((id) => id !== s.id);
		const nach = i > 0 && ids.length === 1 && ids[0] === schritte[i - 1].id ? null : i === 0 && ids.length === 0 ? null : ids;
		return nach === s.nach || (nach && s.nach && nach.length === s.nach.length && nach.every((x, j) => x === s.nach![j])) ? s : { ...s, nach };
	});
}
export const warten_auf = (schritte: readonly Rezeptschritt[]): string[][] => vorgaenger(schritte).map((v) => v.map((j) => schritte[j].id));

/** Nach dem Umsortieren: Ein Schritt wartet nur auf Schritte, die vor ihm stehen. */
function warten_richten(schritte: Rezeptschritt[]): Rezeptschritt[] {
	const stelle = new Map(schritte.map((s, i) => [s.id, i]));
	return schritte.map((s, i) => {
		if (!s.nach || s.nach.length === 0) return s;
		const davor = s.nach.filter((id) => (stelle.get(id) ?? Infinity) < i);
		return davor.length === s.nach.length ? s : { ...s, nach: davor.length > 0 ? davor : null };
	});
}

/** Läuft Schritt `i` gleichzeitig mit dem vorigen, warten also beide auf dasselbe? */
export function ist_gleichzeitig(schritte: readonly Rezeptschritt[], i: number): boolean {
	if (i <= 0 || !schritte[i] || schritte[i].nach === null) return false;
	const vor = vorgaenger(schritte);
	return gleiche_menge(vor[i], vor[i - 1]);
}

/** Die Schritte bis `bis`, die nebeneinander laufen. Einer allein ist seine eigene Gruppe. */
function nebeneinander(schritte: readonly Rezeptschritt[], bis: number): string[] {
	let von = bis;
	while (ist_gleichzeitig(schritte, von)) von--;
	return schritte.slice(von, bis + 1).map((s) => s.id);
}

/**
 * „Gleichzeitig mit dem vorigen“ an oder aus. Der Schritt danach wartet
 * dann auf alle, die nebeneinander laufen: Gemischt wird, wenn Nudeln und
 * Soße fertig sind.
 */
export function gleichzeitig_setzen(d: Rezeptdokument, id: string, an: boolean): Rezeptdokument {
	const i = stelle_von(d, id);
	if (i <= 0 || ist_gleichzeitig(d.schritte, i) === an) return d;
	const { schritte } = d;
	const vor = warten_auf(schritte);
	const gruppe = (bis: number) => nebeneinander(schritte, bis);
	const danach = schritte[i + 1] && !ist_gleichzeitig(schritte, i + 1) ? i + 1 : null;
	if (an) {
		const alle = [...gruppe(i - 1), id];
		vor[i] = [...vor[i - 1]];
		if (danach !== null && vor[danach].every((x) => alle.includes(x))) vor[danach] = alle;
	} else {
		const alle = gruppe(i);
		vor[i] = alle.filter((x) => x !== id);
		if (danach !== null && alle.every((x) => vor[danach].includes(x))) vor[danach] = [...vor[danach].filter((x) => !alle.includes(x)), id];
	}
	return mit_schritten(d, warten_setzen(schritte, vor));
}

/* --- Schritte -------------------------------------------------------- */

export function schritt_aendern(d: Rezeptdokument, id: string, teil: Partial<Rezeptschritt>): Rezeptdokument {
	return mit_schritten(d, d.schritte.map((s) => (s.id === id ? { ...s, ...teil } : s)));
}

/**
 * Fügt einen Schritt ein. Kommt er hinter Schritte, die nebeneinander
 * laufen, wartet er auf alle davon, und wer bisher auf sie wartete, wartet
 * auf ihn.
 */
export function schritt_einfuegen(d: Rezeptdokument, schritt: Rezeptschritt, stelle: number): Rezeptdokument {
	const i = Math.min(Math.max(0, stelle), d.schritte.length);
	const schritte = [...d.schritte];
	schritte.splice(i, 0, schritt);
	// Mitten in einer Gruppe bleibt, was da ist.
	const gruppe = schritt.nach === null && i > 0 && !ist_gleichzeitig(d.schritte, i) ? nebeneinander(d.schritte, i - 1) : [];
	if (gruppe.length < 2) return mit_schritten(d, schritte);
	const vor = warten_auf(d.schritte);
	vor.splice(i, 0, gruppe);
	const danach = vor[i + 1];
	if (danach && gruppe.every((x) => danach.includes(x))) vor[i + 1] = [...danach.filter((x) => !gruppe.includes(x)), schritt.id];
	return mit_schritten(d, warten_setzen(schritte, vor));
}

/** Der erste Schritt eines Abschnitts geht woandershin: Seine Überschrift bleibt beim nächsten, sonst stünde der Rest unter der falschen. */
function ueberschrift_lassen(schritte: Rezeptschritt[], i: number): Rezeptschritt[] {
	const { abschnitt } = schritte[i];
	const danach = schritte[i + 1];
	if (!abschnitt || !danach || danach.abschnitt) return schritte;
	return schritte.with(i, { ...schritte[i], abschnitt: null }).with(i + 1, { ...danach, abschnitt });
}

/** Entfernt Schritte. Was auf einen davon wartete, wartet danach auf das davor. */
export function schritt_entfernen(d: Rezeptdokument, id: string): Rezeptdokument {
	const i = stelle_von(d, id);
	if (i < 0) return d;
	const vor = warten_auf(d.schritte);
	const statt = vor[i];
	const neu = vor.map((v) => (v.includes(id) ? v.flatMap((x) => (x === id ? statt : [x])) : v));
	return mit_schritten(d, warten_setzen(ueberschrift_lassen(d.schritte, i).filter((_, j) => j !== i), neu.filter((_, j) => j !== i)));
}

/** Holt einen gelöschten Schritt zurück. Ist er schon wieder da, ändert sich nichts: Eine Id gibt es nur einmal. */
export function schritt_zurueckholen(d: Rezeptdokument, schritt: Rezeptschritt, stelle: number): Rezeptdokument {
	if (stelle_von(d, schritt.id) >= 0) return d;
	const neu = schritt_einfuegen(d, schritt, stelle);
	const danach = neu.schritte[stelle_von(neu, schritt.id) + 1];
	// Seine Überschrift hatte inzwischen der nächste.
	return schritt.abschnitt && danach?.abschnitt === schritt.abschnitt ? schritt_aendern(neu, danach.id, { abschnitt: null }) : neu;
}

export function schritt_verschieben(d: Rezeptdokument, von: number, nach: number): Rezeptdokument {
	const ziel = Math.min(Math.max(0, nach), d.schritte.length - 1);
	if (von === ziel || !d.schritte[von]) return d;
	const schritte = [...ueberschrift_lassen(d.schritte, von)];
	schritte.splice(ziel, 0, ...schritte.splice(von, 1));
	return mit_schritten(d, warten_richten(schritte));
}

export function schritt_verdoppeln(d: Rezeptdokument, id: string): { dokument: Rezeptdokument; id: string } | null {
	const i = stelle_von(d, id);
	if (i < 0) return null;
	const s = d.schritte[i];
	const kopie: Rezeptschritt = {
		...s,
		id: neue_id(),
		abschnitt: null,
		nach: null,
		zutaten: s.zutaten.map((z) => ({ ...z, id: neue_id() }))
	};
	return { dokument: schritt_einfuegen(d, kopie, i + 1), id: kopie.id };
}

const satz_anfang = (t: string) => t.charAt(0).toLocaleUpperCase('de') + t.slice(1);
const nennt = (text: string, z: Zutatzeile) =>
	schritt_details(text, [{ id: z.id, bezeichnung: z.name, menge: z.menge, einheit: z.einheit }]).zutaten.length > 0;

/**
 * Teilt einen Schritt an der Stelle im Satz. Zutaten, Zeit und Hitze gehen
 * dorthin, wo der Text sie nennt; das Foto bleibt vorn. `getippt` sind die beiden
 * Hälften, wie sie vor dem Lesen dastanden: „Form fetten, | 200 g Butter rühren“.
 */
export function schritt_teilen(d: Rezeptdokument, id: string, stelle: number, getippt?: [string, string]): { dokument: Rezeptdokument; id: string } | null {
	const i = stelle_von(d, id);
	const s = d.schritte[i];
	if (!s || s.unterrezept) return null;
	const vorn = s.text.slice(0, stelle).replace(/[\s,;]+$/, '');
	const hinten = satz_anfang(s.text.slice(stelle).replace(/^[\s,;.]+/, '').replace(/^(?:und|dann|danach)\s+(?:dann\s+)?/i, ''));
	if (!vorn.trim() || !hinten) return null;
	const a = angaben_aus_text(vorn);
	const b = angaben_aus_text(hinten);
	const zeit_vorn = a.dauer_s !== null && b.dauer_s === null;
	const hitze_vorn = (a.grad !== null || a.hitze !== null) && b.grad === null && b.hitze === null;
	const beide_zeiten = a.dauer_s !== null && b.dauer_s !== null;
	const zutaten_vorn: Zutatzeile[] = [];
	const zutaten_hinten: Zutatzeile[] = [];
	const [davor, dahinter] = getippt ?? [vorn, hinten];
	const mit = mengen_hinten(s.zutaten, satz_lesen(davor), satz_lesen(dahinter));
	for (const z of s.zutaten) {
		const menge = mit.get(z.id);
		if (menge !== undefined && menge < z.menge!) {
			zutaten_vorn.push({ ...z, menge: Math.round((z.menge! - menge) * 1000) / 1000, gemessen: null });
			zutaten_hinten.push({ ...z, id: neue_id(), menge, gemessen: null });
		} else if (menge !== undefined || (!nennt(vorn, z) && nennt(hinten, z))) zutaten_hinten.push(z);
		else zutaten_vorn.push(z);
	}
	const teil = (text: string, zeit: number | null, hitze: boolean): Partial<Rezeptschritt> => {
		const h = { grad: hitze ? s.grad : null, hitze: hitze ? s.hitze : null };
		return { text, dauer_s: zeit, ...h, ...ablauf_ableiten(text, h) };
	};
	const neu = neuer_schritt({
		...teil(hinten, beide_zeiten ? b.dauer_s : zeit_vorn ? null : s.dauer_s, !hitze_vorn),
		zutaten: zutaten_hinten
	});
	const vorne: Rezeptschritt = {
		...s,
		...teil(vorn, beide_zeiten ? a.dauer_s : zeit_vorn ? s.dauer_s : null, hitze_vorn),
		zutaten: zutaten_vorn
	};
	const vor = warten_auf(d.schritte).map((v) => v.map((x) => (x === id ? neu.id : x)));
	vor.splice(i + 1, 0, [id]);
	const schritte = [...d.schritte];
	schritte.splice(i, 1, vorne, neu);
	return { dokument: mit_schritten(d, warten_setzen(schritte, vor)), id: neu.id };
}

/**
 * Enter mitten im Satz. Gelesen wird er noch im Ganzen, sonst wüsste „das
 * restliche Mehl“ in der zweiten Hälfte nicht, wovon. `vorher` ist der Satz,
 * bevor jemand darin getippt hat, null: Es hat niemand getippt.
 */
export function satz_teilen(d: Rezeptdokument, id: string, stelle: number, vorher: string | null): { dokument: Rezeptdokument; id: string } | null {
	const gelesen = vorher === null ? d : satz_uebernehmen(d, id, vorher);
	const [getippt, danach] = [d, gelesen].map((x) => x.schritte[stelle_von(x, id)]?.text ?? '');
	if (getippt === danach) return schritt_teilen(gelesen, id, stelle);
	return schritt_teilen(gelesen, id, stelle_danach(getippt, danach, stelle), [getippt.slice(0, stelle), getippt.slice(stelle)]);
}

/** Zwei Sätze hintereinander, dazwischen ein Punkt. */
function saetze_verbinden(a: string, b: string): { vorn: string; text: string } {
	const [vorn, hinten] = [a.trim(), b.trim()];
	const naht = !vorn || !hinten ? '' : /[.!?:]$/.test(vorn) ? ' ' : '. ';
	return { vorn: vorn + naht, text: vorn + naht + hinten };
}

export const verbindbar = (d: Rezeptdokument, id: string) => {
	const i = stelle_von(d, id);
	if (i <= 0 || d.schritte[i].unterrezept || d.schritte[i - 1].unterrezept) return false;
	// Zu lang nimmt der Server das ganze Rezept nicht mehr an.
	return saetze_verbinden(d.schritte[i - 1].text, d.schritte[i].text).text.length <= HOECHSTENS.text;
};

/** Haben beide ein Foto? Einer davon passt nur an den verbundenen Schritt, das muss jemand entscheiden. */
export function zwei_fotos(d: Rezeptdokument, id: string): boolean {
	const i = stelle_von(d, id);
	return i > 0 && d.schritte[i].bildId !== null && d.schritte[i - 1].bildId !== null;
}

/** Verbindet einen Schritt mit dem davor. `stelle` ist, wo im neuen Satz der zweite beginnt. `foto`: welches bleibt, wenn beide eins haben. */
export function schritt_verbinden(d: Rezeptdokument, id: string, foto: 'vorn' | 'hinten' = 'vorn'): { dokument: Rezeptdokument; id: string; stelle: number } | null {
	if (!verbindbar(d, id)) return null;
	const i = stelle_von(d, id);
	const a = d.schritte[i - 1];
	const b = d.schritte[i];
	let saetze = saetze_verbinden(a.text, b.text);
	const zutaten = [...a.zutaten];
	let [mit_a, mit_b] = [a.text, b.text];
	for (const z of b.zutaten) {
		const j = zutaten.findIndex((x) => falten(x.name) === falten(z.name) && x.einheit === z.einheit && x.menge !== null && z.menge !== null);
		if (j >= 0) {
			[mit_a, mit_b] = [mit_menge_im_satz(mit_a, zutaten[j]), mit_menge_im_satz(mit_b, z)];
			zutaten[j] = { ...zutaten[j], menge: Math.round((zutaten[j].menge! + z.menge!) * 1000) / 1000 };
		} else zutaten.push(z);
	}
	const mit_mengen = saetze_verbinden(mit_a, mit_b);
	if (mit_mengen.text.length <= HOECHSTENS.text) saetze = mit_mengen;
	const { vorn, text } = saetze;
	const eins: Rezeptschritt = {
		...a,
		text,
		dauer_s: a.dauer_s === null && b.dauer_s === null ? null : (a.dauer_s ?? 0) + (b.dauer_s ?? 0),
		laeuft_allein: b.text.trim() ? b.laeuft_allein : a.laeuft_allein,
		platz: b.platz ?? a.platz,
		grad: b.grad ?? a.grad,
		hitze: b.grad !== null || b.hitze ? b.hitze : a.hitze,
		bildId: foto === 'vorn' ? (a.bildId ?? b.bildId) : (b.bildId ?? a.bildId),
		zutaten
	};
	const vor = warten_auf(d.schritte).map((v) => v.map((x) => (x === id ? a.id : x)));
	vor.splice(i, 1);
	const schritte = [...ueberschrift_lassen(d.schritte, i)];
	schritte.splice(i - 1, 2, eins);
	return { dokument: mit_schritten(d, warten_setzen(schritte, vor)), id: a.id, stelle: vorn.length };
}

/* --- Satz und Zutaten ------------------------------------------------ */

const namen = (s: Pick<Rezeptschritt, 'zutaten'>) => s.zutaten.map((z) => z.name);

/** Andere Zutaten am Schritt: Ein Satz, den Styr gebaut hat, wächst mit. */
function mit_zutaten(s: Rezeptschritt, zutaten: Zutatzeile[]): Rezeptschritt {
	const verb = verb_des_satzes(s.text, namen(s));
	return { ...s, zutaten, text: verb ? satz_bauen(verb, namen({ zutaten })) : s.text };
}

export function verb_setzen(s: Rezeptschritt, verb: Verb): Rezeptschritt {
	return { ...s, text: satz_bauen(verb, namen(s)), platz: verb.platz, laeuft_allein: verb.laeuft_allein };
}

const maskiert = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
const ganzes_wort = (name: string) => new RegExp(String.raw`(?<![\p{L}\d])${maskiert(name)}(?![\p{L}\d])`, 'gu');
const nennungen = (text: string, name: string) => text.match(ganzes_wort(name))?.length ?? 0;

/** Setzt oder ergänzt eine Zutat, am Schritt oder (`null`) am Rezept. */
export function zutat_setzen(d: Rezeptdokument, schrittId: string | null, z: Zutatzeile): Rezeptdokument {
	const einsetzen = (liste: Zutatzeile[]) => (liste.some((x) => x.id === z.id) ? liste.map((x) => (x.id === z.id ? z : x)) : [...liste, z]);
	if (schrittId === null) return { ...d, zutaten: einsetzen(d.zutaten) };
	return mit_schritten(
		d,
		d.schritte.map((s) => {
			if (s.id !== schrittId) return s;
			const alt = s.zutaten.find((x) => x.id === z.id);
			const neu = mit_zutaten(s, einsetzen(s.zutaten));
			if (!alt || neu.text !== s.text) return neu;
			// Der Satz ist von Hand. Nennt er die alte Menge, widerspräche er jetzt der Zeile.
			if (alt.menge !== null && (alt.menge !== z.menge || alt.einheit !== z.einheit)) neu.text = menge_im_satz_umstellen(neu.text, alt, z, s.zutaten);
			// Umbenannt: Das eine Wort zieht mit. Nur ganz, aus „Eiweiß“ soll nicht „Eierweiß“ werden.
			if (alt.name && alt.name !== z.name && nennungen(neu.text, alt.name) === 1) neu.text = neu.text.replace(ganzes_wort(alt.name), () => z.name);
			return neu;
		})
	);
}

export function zutat_entfernen(d: Rezeptdokument, schrittId: string | null, id: string): Rezeptdokument {
	if (schrittId === null) return { ...d, zutaten: d.zutaten.filter((z) => z.id !== id) };
	return mit_schritten(d, d.schritte.map((s) => (s.id === schrittId ? mit_zutaten(s, s.zutaten.filter((z) => z.id !== id)) : s)));
}

/** Eine Zutat ohne Schritt wandert an einen, oder zurück. */
export function zutat_umhaengen(d: Rezeptdokument, z: Zutatzeile, von: string | null, nach: string | null): Rezeptdokument {
	return zutat_setzen(zutat_entfernen(d, von, z.id), nach, z);
}

/**
 * Jemand verlässt den Satz. Getippte Mengen werden Zutaten, eine Zeit und
 * die Hitze werden Zeilen. `vorher` ist der Satz beim Betreten: Was da
 * schon stand, wird nicht noch einmal gelesen.
 */
export function satz_uebernehmen(d: Rezeptdokument, id: string, vorher: string): Rezeptdokument {
	const s = d.schritte[stelle_von(d, id)];
	if (!s || s.unterrezept || s.text.trim() === vorher.trim()) return d;
	const mitgezogen = mengen_mitziehen(s.zutaten, satz_lesen(vorher), satz_lesen(s.text));
	const { zutaten, lassen } = mengen_aus_satz(mitgezogen.zutaten, satz_lesen(s.text, vorher), vorher, mitgezogen);
	const g = satz_lesen(s.text, vorher, lassen);
	const alt = angaben_aus_text(vorher);
	const neu: Rezeptschritt = { ...s, text: g.text, zutaten };
	if (g.dauer_s !== alt.dauer_s && g.dauer_s !== null) neu.dauer_s = g.dauer_s;
	if (g.grad !== alt.grad || g.hitze !== alt.hitze) {
		if (g.grad !== null || g.hitze !== null) Object.assign(neu, { grad: g.grad, hitze: g.hitze });
	}
	return mit_schritten(d, d.schritte.map((x) => (x.id === id ? ablauf_nachziehen(s, vorher, neu) : x)));
}

/** Platz und „läuft von allein“ folgen dem Satz, solange sie niemand selbst gestellt hat. */
function ablauf_nachziehen(alt: Rezeptschritt, alter_text: string, neu: Rezeptschritt): Rezeptschritt {
	const bisher = ablauf_ableiten(alter_text, alt);
	const von_selbst = (alt.platz === bisher.platz && alt.laeuft_allein === bisher.laeuft_allein) || (alt.platz === null && !alt.laeuft_allein);
	return von_selbst ? { ...neu, ...ablauf_ableiten(neu.text, neu) } : neu;
}

/** Zeit am Schritt umgestellt: Steht sie auch im Satz, zieht sie dort mit. */
export function zeit_setzen(d: Rezeptdokument, id: string, dauer_s: number | null): Rezeptdokument {
	const s = d.schritte[stelle_von(d, id)];
	return s ? schritt_aendern(d, id, { dauer_s, text: angaben_im_text(s.text, s, { dauer_s, grad: s.grad }) }) : d;
}

export function hitze_setzen(d: Rezeptdokument, id: string, h: { grad: number | null; hitze: string | null }): Rezeptdokument {
	const s = d.schritte[stelle_von(d, id)];
	if (!s) return d;
	const neu = { ...s, ...h, text: angaben_im_text(s.text, s, { dauer_s: s.dauer_s, grad: h.grad }) };
	return mit_schritten(d, d.schritte.map((x) => (x.id === id ? ablauf_nachziehen(s, s.text, neu) : x)));
}

/**
 * Der Server hat Zutaten einem Lebensmittel zugeordnet, das etwas anders
 * heißt („Zwiebel“ → „Zwiebeln“). Sätze, die Styr gebaut hat, nennen
 * danach den neuen Namen.
 */
export function saetze_nachziehen(vorher: Rezeptdokument, nachher: Rezeptdokument): Rezeptdokument {
	const alte = new Map(vorher.schritte.map((s) => [s.id, s]));
	let anders = false;
	const schritte = nachher.schritte.map((s) => {
		const alt = alte.get(s.id);
		if (!alt || alt.text !== s.text || namen(alt).join() === namen(s).join()) return s;
		const verb = verb_des_satzes(alt.text, namen(alt));
		if (!verb) return s;
		anders = true;
		return { ...s, text: satz_bauen(verb, namen(s)) };
	});
	return anders ? mit_schritten(nachher, schritte) : nachher;
}

/* --- Im Zeitplan ziehen ---------------------------------------------- */

/** So nah gilt ein Ende als „gerade fertig geworden“. */
const SPIEL_S = 150;

/**
 * Ein Schritt wird im Zeitplan an eine andere Zeit gezogen. Er wartet
 * danach auf das, was dort gerade fertig wird, und was gleich darauf
 * beginnt, wartet auf ihn. `lage` ist der Plan, wie er auf dem Schirm
 * stand. Geht es nicht auf, bleibt alles, wie es war.
 */
export function im_plan_einhaengen(
	d: Rezeptdokument,
	id: string,
	von_s: number,
	lage: readonly { id: string; von_s: number; bis_s: number }[]
): Rezeptdokument {
	const i = stelle_von(d, id);
	const eigene = lage.find((l) => l.id === id);
	if (i < 0 || !eigene) return d;
	const bis_s = von_s + eigene.bis_s - eigene.von_s;
	const vor = warten_auf(d.schritte);
	const bisher = vor[i];
	const ohne = vor.map((v) => (v.includes(id) ? v.flatMap((x) => (x === id ? bisher : [x])) : v));

	const andere = lage.filter((l) => l.id !== id);
	const fertig = andere.filter((l) => l.bis_s <= von_s + SPIEL_S);
	const zuletzt = Math.max(...fertig.map((l) => l.bis_s));
	ohne[i] = fertig.filter((l) => l.bis_s >= zuletzt - SPIEL_S).map((l) => l.id);

	const spaeter = andere.filter((l) => l.von_s >= bis_s - SPIEL_S && !ohne[i].includes(l.id));
	const zuerst = Math.min(...spaeter.map((l) => l.von_s));
	for (const l of spaeter) if (l.von_s <= zuerst + SPIEL_S) ohne[stelle_von(d, l.id)].push(id);

	const schritte = warten_setzen(d.schritte, ohne);
	return hat_kreis(vorgaenger(schritte)) ? d : mit_schritten(d, schritte);
}
