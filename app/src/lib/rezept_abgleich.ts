/**
 * Zwei Stände desselben Rezepts zusammenführen (2026-12-23), wenn zwei
 * Leute gleichzeitig daran schreiben oder ein Gerät ohne Netz war.
 *
 * Verglichen wird mit dem Stand, von dem beide ausgingen. Hat nur einer
 * etwas geändert, gilt das. Haben beide denselben Schritt (oder dieselbe
 * Angabe am Rezept) verschieden geändert, ist das `streit`: Dann
 * entscheidet, wer aufruft. Das Ergebnis ist auch dann brauchbar, mein
 * Stand gewinnt darin Feld für Feld. Damit zieht der Editor nach dem
 * Sichern nach, was der Server ergänzt hat.
 */
import { hat_kreis, vorgaenger, type Rezeptdokument, type Rezeptschritt, type Zutatzeile } from './rezept_dokument';

/** Inhaltlich gleich. Bei Zutaten mit Lebensmittel zählt der Name nicht: Den gibt das Lebensmittel vor. */
export function gleich(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
	if (Array.isArray(a) || Array.isArray(b))
		return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => gleich(x, b[i]));
	const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
	const ohne_name = typeof x.lebensmittelId === 'string' && x.lebensmittelId === y.lebensmittelId;
	const felder = new Set([...Object.keys(x), ...Object.keys(y)]);
	if (ohne_name) felder.delete('name');
	return [...felder].every((f) => gleich(x[f], y[f]));
}

/** Text und Leeres so, wie der Server es ablegt. Sonst gälte ein Leerzeichen am Ende als Änderung. */
export function geputzt(d: Rezeptdokument): Rezeptdokument {
	const t = (x: string | null) => x?.trim() || null;
	const zutat = (z: Zutatzeile): Zutatzeile => ({ ...z, name: z.name.trim(), einheit: t(z.einheit), ersatz: t(z.ersatz) });
	return {
		...d,
		titel: d.titel.trim(),
		beschreibung: t(d.beschreibung),
		quelle: t(d.quelle),
		schritte: d.schritte.map((s) => ({ ...s, abschnitt: t(s.abschnitt), text: s.text.trim(), platz: t(s.platz), hitze: t(s.hitze), zutaten: s.zutaten.map(zutat) })),
		zutaten: d.zutaten.map(zutat)
	};
}

type MitId = { id: string };
type Streit = { ja: boolean };

/** Feld für Feld: Was ich geändert habe, gilt, sonst der andere. */
function felder<T extends object>(basis: T | undefined, meins: T, fremd: T, streit: Streit, je_feld: Partial<Record<keyof T, (b: any, m: any, f: any) => unknown>> = {}): T {
	if (gleich(meins, fremd)) return fremd;
	if (basis && gleich(meins, basis)) return fremd;
	if (basis && gleich(fremd, basis)) return meins;
	streit.ja = true;
	const aus = { ...fremd };
	for (const f of Object.keys(meins) as (keyof T)[]) {
		const eigene = je_feld[f];
		if (eigene) aus[f] = eigene(basis?.[f], meins[f], fremd[f]) as T[keyof T];
		else if (!basis || !gleich(meins[f], basis[f])) aus[f] = meins[f];
	}
	return aus;
}

function listen<T extends MitId>(
	basis: readonly T[],
	meins: readonly T[],
	fremd: readonly T[],
	streit: Streit,
	verbinden: (b: T | undefined, m: T, f: T) => T
): T[] {
	const [b, m, f] = [basis, meins, fremd].map((l) => new Map(l.map((x) => [x.id, x])));
	const bleibt = new Map<string, T>();
	for (const id of new Set([...m.keys(), ...f.keys()])) {
		const [alt, mein, fremdes] = [b.get(id), m.get(id), f.get(id)];
		if (mein && fremdes) bleibt.set(id, verbinden(alt, mein, fremdes));
		else if (!alt) bleibt.set(id, (mein ?? fremdes)!);
		else if (mein && !gleich(mein, alt)) {
			// Der andere hat gelöscht, was ich geändert habe.
			streit.ja = true;
			bleibt.set(id, mein);
		} else if (fremdes && !gleich(fremdes, alt)) streit.ja = true;
	}
	/* Reihenfolge: Es führt, wer umsortiert hat. Was nur der andere kennt, kommt hinter seinen Vorgänger. */
	const gemeinsam = (l: readonly T[]) => l.filter((x) => b.has(x.id) && m.has(x.id) && f.has(x.id)).map((x) => x.id);
	const [ob, om, of] = [gemeinsam(basis), gemeinsam(meins), gemeinsam(fremd)].map((l) => l.join());
	if (om !== ob && of !== ob && om !== of) streit.ja = true;
	const [fuehrt, folgt] = om === ob ? [fremd, meins] : [meins, fremd];
	const ids = fuehrt.map((x) => x.id).filter((id) => bleibt.has(id));
	folgt.forEach((x, i) => {
		if (!bleibt.has(x.id) || ids.includes(x.id)) return;
		const davor = folgt.slice(0, i).findLast((y) => ids.includes(y.id));
		ids.splice(davor ? ids.indexOf(davor.id) + 1 : 0, 0, x.id);
	});
	return ids.map((id) => bleibt.get(id)!);
}

export function zusammenfuehren(basis: Rezeptdokument, meins: Rezeptdokument, fremd: Rezeptdokument): { dokument: Rezeptdokument; streit: boolean } {
	if (meins === basis) return { dokument: fremd, streit: false };
	const streit: Streit = { ja: false };
	const zutaten = (b: readonly Zutatzeile[] = [], m: readonly Zutatzeile[], f: readonly Zutatzeile[]) =>
		listen(b, m, f, streit, (x, y, z) => felder(x, y, z, streit));
	const kopf = <K extends 'titel' | 'beschreibung' | 'portionen' | 'dauer_minuten' | 'quelle'>(k: K): Rezeptdokument[K] => {
		if (meins[k] === basis[k]) return fremd[k];
		if (fremd[k] !== basis[k] && fremd[k] !== meins[k]) streit.ja = true;
		return meins[k];
	};
	const dokument: Rezeptdokument = {
		titel: kopf('titel'),
		beschreibung: kopf('beschreibung'),
		portionen: kopf('portionen'),
		dauer_minuten: kopf('dauer_minuten'),
		quelle: kopf('quelle'),
		schritte: listen(basis.schritte, meins.schritte, fremd.schritte, streit, (x, y, z) => felder<Rezeptschritt>(x, y, z, streit, { zutaten })),
		zutaten: zutaten(basis.zutaten, meins.zutaten, fremd.zutaten)
	};
	return { dokument: in_ordnung(dokument, streit), streit: streit.ja };
}

/** Jede Id nur einmal, und niemand wartet auf sich selbst. Beides kann erst durch das Zusammenführen entstehen. */
function in_ordnung(d: Rezeptdokument, streit: Streit): Rezeptdokument {
	const gesehen = new Set<string>();
	const einmal = (liste: Zutatzeile[]) => {
		const neu = liste.filter((z) => !gesehen.has(z.id) && gesehen.add(z.id));
		if (neu.length === liste.length) return liste;
		streit.ja = true;
		return neu;
	};
	const schritte = d.schritte.map((s) => {
		const zutaten = einmal(s.zutaten);
		return zutaten === s.zutaten ? s : { ...s, zutaten };
	});
	const neu = { ...d, schritte, zutaten: einmal(d.zutaten) };
	if (!hat_kreis(vorgaenger(schritte))) return neu;
	streit.ja = true;
	return { ...neu, schritte: schritte.map((s) => (s.nach === null ? s : { ...s, nach: null })) };
}
