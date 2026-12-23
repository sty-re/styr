/**
 * Einzelne Handgriffe an einem Rezept, für alle, die nicht das ganze
 * Dokument in der Hand haben: Befehle und Assistenten (befehle/rezepte.ts).
 *
 * Jeder liest das Dokument, ändert eine Stelle und sichert es über
 * `dokument_sichern()`. War jemand anderes schneller, liest er neu und
 * versucht es noch zweimal. Deshalb werden Nummern **vorher** zu Ids:
 * Beim zweiten Anlauf kann „Schritt 5“ schon ein anderer sein.
 *
 * Nummern zählen wie Rezeptseite und Kochmodus, also mit den Schritten
 * eingesetzter Rezepte. Ändern lassen sich hier nur die eigenen.
 */
import { angaben_aus_text, schritt_details } from '#lib/schritt_details';
import { falten } from '#lib/eingabe';
import type { EntfaltetesRezept, EntfalteterSchritt } from '#lib/kochseiten';
import { gleiche_einheit } from '#lib/menge';
import { anleitung_lesen } from '#lib/anleitung';
import {
	alle_zutaten,
	neuer_schritt,
	neue_zutat,
	neues_dokument,
	vorgaenger,
	type Rezeptdokument,
	type Rezeptschritt,
	type Zutatzeile
} from '#lib/rezept_dokument';
import { schritt_einfuegen } from '#lib/rezept_bearbeiten';
import { zutaten_lesen } from '#lib/rezept_lesen';
import { satz_lesen } from '#lib/satz_lesen';
import { ablauf_ableiten } from '#lib/verben';
import { ist_uuid } from '#lib/uuid';
import { Fachfehler } from './fehler';
import {
	dokument_lesen,
	dokument_sichern,
	fassung_zurueckholen,
	fassungen_lesen,
	rezept_anlegen,
	type Dokumentstand,
	type Gesichert
} from './rezept_dokument';
import { rezept_entfalten } from './rezept_entfalten';
import { schrittbild_speichern } from './schrittbilder';

/** Assistenten rufen oft mehrere Befehle für dasselbe Rezept zugleich auf. */
const VERSUCHE = 12;
const WEG = () => new Fachfehler('Dieses Rezept gibt es nicht mehr.', 404);
const SCHRITT_WEG = () => new Fachfehler('Diesen Schritt gibt es nicht mehr.', 404);

/** Sichert, und wenn jemand schneller war, noch einmal mit dem neuen Stand. */
async function versuchen(rezeptId: string, sichern: (stand: Dokumentstand) => Promise<Gesichert>): Promise<Dokumentstand> {
	for (let i = 0; i < VERSUCHE; i++) {
		const stand = await dokument_lesen(rezeptId);
		if (!stand) throw WEG();
		const e = await sichern(stand);
		if (e.art === 'fehlt') throw WEG();
		if (e.art === 'gesichert') return e.stand;
		// Zufällig lang, damit sich gleichzeitige Aufrufe nicht im Gleichschritt überholen.
		await new Promise((r) => setTimeout(r, Math.random() * 25 * (i + 1)));
	}
	throw new Fachfehler('Das Rezept ändert gerade jemand anderes. Bitte gleich noch einmal versuchen.', 409);
}

/** Ein Handgriff: `wie` ändert das Dokument, das es bekommt. */
export const rezept_aendern = (rezeptId: string, wer: string | null, wie: (d: Rezeptdokument) => void, { fertig = false } = {}) =>
	versuchen(rezeptId, (stand) => {
		wie(stand.dokument);
		return dokument_sichern(rezeptId, stand.dokument, stand.version, wer, 'bearbeitet', { fertig });
	});

/* --- Finden ----------------------------------------------------------- */

/** Ein Schritt, wie ihn Rezeptseite und Kochmodus zeigen: Nummer ab 1 oder Id. */
export function schritt_finden(r: EntfaltetesRezept, k: string): EntfalteterSchritt {
	const t = k.trim();
	if (ist_uuid(t)) {
		const s = r.schritte.find((x) => x.id === t.toLowerCase());
		if (s) return s;
	} else if (/^\d{1,3}$/.test(t)) {
		const s = r.schritte[Number(t) - 1];
		if (s) return s;
		throw new Fachfehler(`Schritt ${t} gibt es nicht. „${r.titel}“ hat ${r.schritte.length === 1 ? 'einen Schritt' : `${r.schritte.length} Schritte`}.`, 404);
	}
	throw new Fachfehler(`Den Schritt „${k}“ gibt es nicht. Gemeint ist seine Nummer oder ID aus rezepte.zeigen.`, 404);
}

async function gelesen(rezeptId: string) {
	const [r, stand] = [await rezept_entfalten(rezeptId), await dokument_lesen(rezeptId)];
	if (!r || !stand) throw WEG();
	return { r, d: stand.dokument };
}

/** Die Id eines eigenen Schritts. `einsatz`: Eine Nummer mitten in einem eingesetzten Rezept meint dann das ganze. */
function eigener_schritt({ r, d }: { r: EntfaltetesRezept; d: Rezeptdokument }, k: string, einsatz = false): string {
	const direkt = d.schritte.find((s) => s.id === k.trim().toLowerCase());
	if (direkt) return direkt.id;
	const s = schritt_finden(r, k);
	if (!s.aus || einsatz) return s.stelle;
	throw new Fachfehler(
		`Schritt ${r.schritte.indexOf(s) + 1} gehört zum Rezept „${s.aus.titel}“, das hier eingesetzt ist. Ändern lässt er sich dort. Soll das ganze Rezept hier weg, den Schritt mit der ID ${s.stelle} entfernen.`,
		409
	);
}

/** Eine eigene Zutat, nach Id oder Name. Steht sie in mehreren Schritten, nennt der Fehler die Ids. */
function eigene_zutat({ r, d }: { r: EntfaltetesRezept; d: Rezeptdokument }, k: string): string {
	const t = k.trim();
	const alle = alle_zutaten(d);
	const zeile = r.liste.find((z) => z.id === t.toLowerCase());
	const treffer = alle.filter((z) => z.id === t.toLowerCase() || zeile?.teile.includes(z.id) || falten(z.name) === falten(t));
	if (treffer.length === 1) return treffer[0].id;
	if (treffer.length === 0) {
		const fremd = r.schritte.find((s) => s.aus && s.zutaten.some((z) => z.id === t || falten(z.bezeichnung) === falten(t)));
		throw new Fachfehler(
			fremd ? `„${k}“ gehört zum eingesetzten Rezept „${fremd.aus!.titel}“. Ändern lässt es sich dort.` : `Die Zutat „${k}“ hat dieses Rezept nicht.`,
			404
		);
	}
	const wo = (id: string) => {
		const nr = r.schritte.findIndex((s) => s.zutaten.some((z) => z.id === id));
		return nr < 0 ? 'ohne Schritt' : `Schritt ${nr + 1}`;
	};
	const auswahl = treffer.map((z) => ({ id: z.id, name: z.name, zusatz: wo(z.id) }));
	throw new Fachfehler(
		`„${k}“ steht mehrmals im Rezept. Bitte eine ID angeben: ${auswahl.map((a) => `${a.id} (${a.zusatz})`).join(', ')}.`,
		409,
		{ auswahl }
	);
}

const stelle_von = (d: Rezeptdokument, id: string) => {
	const i = d.schritte.findIndex((s) => s.id === id);
	if (i < 0) throw SCHRITT_WEG();
	return i;
};

/* --- Schritte aus Sätzen ----------------------------------------------- */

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

const sekunden = (minuten: number | null) => (minuten === null ? null : Math.max(1, Math.round(minuten * 60)));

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

/* --- Anlegen ------------------------------------------------------------ */

export type Rezeptangabe = {
	titel: string;
	portionen?: number;
	beschreibung?: string | null;
	quelle?: string | null;
	dauer_minuten?: number | null;
	/** Zutatenzeilen wie „250 g Linsen“. Sie kommen an den Schritt, der sie nennt. */
	zutaten?: string[];
	schritte?: (Schrittangabe & { wartet_auf?: number[] | null })[];
	/** Statt `schritte`: die ganze Zubereitung als Text, je Satz ein Schritt. */
	anleitung?: string;
};

/** Ein ganzes Rezept aus dem, was jemand erzählt. Gibt die Id zurück. */
export async function rezept_erzaehlen(a: Rezeptangabe, wer: string | null, entwurf: boolean): Promise<string> {
	if (a.schritte && a.anleitung) throw new Fachfehler('Bitte „schritte“ oder „anleitung“ angeben, nicht beides.');
	const lose = zutaten_lesen(a.zutaten ?? []);
	let d: Rezeptdokument = {
		...neues_dokument(a.titel),
		portionen: a.portionen ?? 4,
		beschreibung: a.beschreibung ?? null,
		quelle: a.quelle ?? null,
		dauer_minuten: a.dauer_minuten ?? null
	};
	if (a.anleitung) {
		const { schritte, zutaten } = anleitung_lesen(a.anleitung, lose);
		d = { ...d, schritte, zutaten };
	} else {
		const schritte = (a.schritte ?? []).map((s) => schritt_aus_satz(s, lose));
		a.schritte?.forEach((s, i) => {
			if (s.wartet_auf === undefined || s.wartet_auf === null) return;
			schritte[i].nach = s.wartet_auf.map((n) => {
				if (!schritte[n - 1] || n === i + 1) throw new Fachfehler(`Schritt ${i + 1} kann nicht auf Schritt ${n} warten.`);
				return schritte[n - 1].id;
			});
		});
		d = { ...d, schritte, zutaten: lose };
	}
	return rezept_anlegen(d, { wer, entwurf });
}

/**
 * Ein Dokument von einem Assistenten: Fehlende Ids vergibt Styr, und
 * `nach` darf Schritte auch mit ihrer Nummer im Dokument nennen. Geprüft
 * wird danach wie immer (`dokument_pruefen()`).
 */
export function dokument_ergaenzen(roh: Record<string, unknown>): Record<string, unknown> {
	type Teil = Record<string, unknown>;
	const teile = (x: unknown) => (Array.isArray(x) ? x : []) as Teil[];
	const mit_id = (x: Teil): Teil => ({ ...x, id: x.id ?? crypto.randomUUID() });
	const schritte = teile(roh.schritte).map((s): Teil => ({ ...mit_id(s), zutaten: teile(s.zutaten).map(mit_id) }));
	for (const [i, s] of schritte.entries())
		if (Array.isArray(s.nach))
			s.nach = s.nach.map((n) => {
				if (!/^\d{1,3}$/.test(String(n))) return n;
				const ziel = schritte[Number(n) - 1];
				if (!ziel || ziel === s) throw new Fachfehler(`Schritt ${i + 1} kann nicht auf Schritt ${n} warten.`);
				return ziel.id;
			});
	return { ...roh, schritte, zutaten: teile(roh.zutaten).map(mit_id) };
}

/** Das ganze Dokument. Ist `version` überholt, nennt der Fehler (409) den Stand, der jetzt gilt. */
export async function dokument_uebernehmen(rezeptId: string, roh: Record<string, unknown>, version: number, wer: string | null, fertig: boolean) {
	const e = await dokument_sichern(rezeptId, dokument_ergaenzen(roh), version, wer, 'bearbeitet', { fertig });
	if (e.art === 'fehlt') throw WEG();
	if (e.art === 'veraltet')
		throw new Fachfehler(
			`Inzwischen hat jemand anderes das Rezept geändert, es ist jetzt Version ${e.stand.version} und nicht mehr ${version}. Nichts wurde gesichert. Bitte mit rezepte.dokument_lesen neu lesen, die Änderung dort eintragen und mit der neuen Version sichern.`,
			409,
			{ version: e.stand.version, dokument: e.stand.dokument }
		);
	return e.stand;
}

/* --- Schritte ändern ---------------------------------------------------- */

/** Fügt einen Schritt ein, vor `vor` oder ans Ende. Gibt seine Id zurück. */
export async function schritt_hinzufuegen(rezeptId: string, a: Schrittangabe, vor: string | undefined, wer: string | null): Promise<string> {
	const ziel = vor === undefined ? null : eigener_schritt(await gelesen(rezeptId), vor, true);
	const id = crypto.randomUUID();
	await rezept_aendern(rezeptId, wer, (d) => {
		const s = { ...schritt_aus_satz(a, d.zutaten), id };
		d.schritte = schritt_einfuegen(d, s, ziel === null ? d.schritte.length : stelle_von(d, ziel)).schritte;
	});
	return id;
}

export type Schrittaenderung = Partial<Omit<Schrittangabe, 'zutaten'>> & {
	/** Nummern oder Ids. Leer: auf nichts, null: auf den vorigen. */
	wartet_auf?: string[] | null;
};

export async function schritt_aendern(rezeptId: string, k: string, a: Schrittaenderung, wer: string | null): Promise<void> {
	if (Object.values(a).every((x) => x === undefined)) throw new Fachfehler('Bitte angeben, was sich ändern soll.');
	const stand = await gelesen(rezeptId);
	const id = eigener_schritt(stand, k);
	const nach = a.wartet_auf?.map((n) => eigener_schritt(stand, n, true));
	await rezept_aendern(rezeptId, wer, (d) => {
		const s = d.schritte[stelle_von(d, id)];
		if (a.text !== undefined) {
			// Kam die Zeit aus dem alten Satz, kommt sie jetzt aus dem neuen. Eine entfernte bleibt weg, solange der Satz dieselbe nennt.
			const [alt, neu] = [angaben_aus_text(s.text), angaben_aus_text(a.text)];
			if (neu.dauer_s !== alt.dauer_s && (s.dauer_s === null || s.dauer_s === alt.dauer_s)) s.dauer_s = neu.dauer_s;
			if (s.grad === alt.grad && s.hitze === alt.hitze) [s.grad, s.hitze] = [neu.grad, neu.hitze];
			s.text = a.text;
		}
		if (a.abschnitt !== undefined) s.abschnitt = a.abschnitt;
		if (a.dauer_minuten !== undefined) s.dauer_s = sekunden(a.dauer_minuten);
		if (a.laeuft_allein !== undefined) s.laeuft_allein = a.laeuft_allein;
		if (a.platz !== undefined) s.platz = a.platz;
		if (a.grad !== undefined) s.grad = a.grad;
		if (a.hitze !== undefined) s.hitze = a.hitze;
		if (a.wartet_auf !== undefined) s.nach = nach ?? null;
	});
}

/** Nimmt einen Schritt heraus. Wer auf ihn gewartet hat, wartet danach auf das, worauf er gewartet hat. */
export async function schritt_entfernen(rezeptId: string, k: string, zutaten_behalten: boolean, wer: string | null): Promise<void> {
	const id = eigener_schritt(await gelesen(rezeptId), k);
	await rezept_aendern(rezeptId, wer, (d) => {
		const i = stelle_von(d, id);
		const davor = vorgaenger(d.schritte)[i].map((j) => d.schritte[j].id);
		// Der Nächste wartete stillschweigend auf diesen. Wartete dieser auf etwas anderes als den vorigen, gilt das weiter.
		const naechster = d.schritte[i + 1];
		if (d.schritte[i].nach !== null && naechster?.nach === null) naechster.nach = davor;
		for (const s of d.schritte) if (s.nach?.includes(id)) s.nach = [...new Set(s.nach.flatMap((n) => (n === id ? davor : [n])))];
		const [weg] = d.schritte.splice(i, 1);
		if (weg.abschnitt && naechster && naechster.abschnitt === null) naechster.abschnitt = weg.abschnitt;
		if (zutaten_behalten) d.zutaten.push(...weg.zutaten);
	});
}

/** Neue Reihenfolge. Ein eingesetztes Rezept bleibt zusammen, gleich mit welcher seiner Nummern es genannt ist. */
export async function schritte_ordnen(rezeptId: string, reihe: string[], wer: string | null): Promise<void> {
	const stand = await gelesen(rezeptId);
	const ids = [...new Set(reihe.map((k) => eigener_schritt(stand, k, true)))];
	const fehlen = stand.d.schritte.filter((s) => !ids.includes(s.id));
	if (fehlen.length > 0) {
		const nr = (id: string) => stand.r.schritte.findIndex((s) => s.stelle === id) + 1;
		throw new Fachfehler(`In der Reihenfolge ${fehlen.length === 1 ? 'fehlt Schritt' : 'fehlen die Schritte'} ${fehlen.map((s) => nr(s.id) || s.id).join(', ')}. Bitte alle nennen.`);
	}
	await rezept_aendern(rezeptId, wer, (d) => {
		// Was inzwischen dazukam, bleibt am Ende.
		d.schritte = [...ids.flatMap((id) => d.schritte.find((s) => s.id === id) ?? []), ...d.schritte.filter((s) => !ids.includes(s.id))];
	});
}

/** Setzt ein anderes Rezept ein, `faktor` mal oder für so viele Portionen. Gibt die Id des Schritts zurück. */
export async function rezept_einsetzen(
	rezeptId: string,
	anderes: string,
	{ faktor, portionen, vor, abschnitt }: { faktor?: number; portionen?: number; vor?: string; abschnitt?: string },
	wer: string | null
): Promise<string> {
	if (faktor !== undefined && portionen !== undefined) throw new Fachfehler('Bitte „faktor“ oder „portionen“ angeben, nicht beides.');
	const [stand, innen] = [await gelesen(rezeptId), await dokument_lesen(anderes)];
	if (!innen) throw new Fachfehler('Das Rezept zum Einsetzen gibt es nicht.', 404);
	if (innen.entwurf) throw new Fachfehler('Das Rezept zum Einsetzen ist noch ein Entwurf.');
	const ziel = vor === undefined ? null : eigener_schritt(stand, vor, true);
	const mal = portionen === undefined ? (faktor ?? 1) : Number((portionen / innen.dokument.portionen).toFixed(4));
	const s = neuer_schritt({ abschnitt: abschnitt ?? null, unterrezept: { id: anderes, faktor: mal } });
	await rezept_aendern(rezeptId, wer, (d) => {
		d.schritte = schritt_einfuegen(d, s, ziel === null ? d.schritte.length : stelle_von(d, ziel)).schritte;
	});
	return s.id;
}

/* --- Zutaten ändern ----------------------------------------------------- */

/** „500 g Mehl“, an einen Schritt oder ohne. Gibt die Id zurück. */
export async function zutat_hinzufuegen(
	rezeptId: string,
	eingabe: string,
	{ schritt, skaliert, ersatz }: { schritt?: string; skaliert?: boolean; ersatz?: string },
	wer: string | null
): Promise<string> {
	const [z] = zutaten_lesen([eingabe]);
	if (!z.name) throw new Fachfehler('Bitte etwas eintragen.');
	const ziel = schritt === undefined ? null : eigener_schritt(await gelesen(rezeptId), schritt);
	const neu = { ...z, skaliert: skaliert ?? true, ersatz: ersatz ?? null };
	await rezept_aendern(rezeptId, wer, (d) => {
		(ziel === null ? d.zutaten : d.schritte[stelle_von(d, ziel)].zutaten).push(neu);
	});
	return neu.id;
}

export type Zutataenderung = Partial<Pick<Zutatzeile, 'name' | 'menge' | 'einheit' | 'skaliert' | 'ersatz'>> & {
	/** Nummer oder Id; null: gehört zu keinem Schritt. */
	schritt?: string | null;
};

/** Alle Listen, in denen Zutaten stehen: je Schritt eine, dahinter die ohne Schritt. */
const listen = (d: Rezeptdokument) => [...d.schritte.map((s) => s.zutaten), d.zutaten];
function herausnehmen(d: Rezeptdokument, id: string): { z: Zutatzeile; aus: Zutatzeile[]; i: number } {
	for (const aus of listen(d)) {
		const i = aus.findIndex((z) => z.id === id);
		if (i >= 0) return { z: aus.splice(i, 1)[0], aus, i };
	}
	throw new Fachfehler('Diese Zutat gibt es nicht mehr.', 404);
}

export async function zutat_aendern(rezeptId: string, k: string, { schritt, ...a }: Zutataenderung, wer: string | null): Promise<void> {
	if (schritt === undefined && Object.values(a).every((x) => x === undefined)) throw new Fachfehler('Bitte angeben, was sich ändern soll.');
	const stand = await gelesen(rezeptId);
	const id = eigene_zutat(stand, k);
	const ziel = schritt === undefined || schritt === null ? null : eigener_schritt(stand, schritt);
	await rezept_aendern(rezeptId, wer, (d) => {
		const { z, aus, i } = herausnehmen(d, id);
		const neu: Zutatzeile = { ...z, ...Object.fromEntries(Object.entries(a).filter(([, x]) => x !== undefined)) };
		// Ein anderer Name ist ein anderes Lebensmittel; `dokument_sichern()` sucht es.
		if (a.name !== undefined && a.name !== z.name) neu.lebensmittelId = null;
		if (schritt === undefined) aus.splice(i, 0, neu);
		else (ziel === null ? d.zutaten : d.schritte[stelle_von(d, ziel)].zutaten).push(neu);
	});
}

export async function zutat_entfernen(rezeptId: string, k: string, wer: string | null): Promise<void> {
	const id = eigene_zutat(await gelesen(rezeptId), k);
	await rezept_aendern(rezeptId, wer, (d) => void herausnehmen(d, id));
}

/* --- Fotos und Fassungen ------------------------------------------------ */

/** Legt das Foto ab und macht es zum Titelbild. Das bisherige bleibt, solange eine Fassung es nennt. */
export async function titelbild_setzen(rezeptId: string, daten: Uint8Array, typ: string, wer: string | null): Promise<void> {
	const bildId = ist_uuid(rezeptId) ? await schrittbild_speichern(rezeptId, daten, typ) : null;
	if (!bildId) throw WEG();
	await rezept_aendern(rezeptId, wer, (d) => void (d.bildId = bildId));
}
/** Nimmt das Titelbild weg, das jetzt da ist. Kommt inzwischen ein neues, bleibt das. */
export async function titelbild_abnehmen(rezeptId: string, wer: string | null): Promise<void> {
	const gesehen = (await dokument_lesen(rezeptId))?.dokument.bildId ?? null;
	await rezept_aendern(rezeptId, wer, (d) => {
		if (d.bildId === gesehen) d.bildId = null;
	});
}

/** Legt das Foto ab und hängt es an den Schritt. */
export async function schrittbild_setzen(rezeptId: string, k: string, daten: Uint8Array, typ: string, wer: string | null): Promise<void> {
	const id = eigener_schritt(await gelesen(rezeptId), k);
	const bildId = await schrittbild_speichern(rezeptId, daten, typ);
	if (!bildId) throw WEG();
	await rezept_aendern(rezeptId, wer, (d) => void (d.schritte[stelle_von(d, id)].bildId = bildId));
}

/** Nimmt das Foto vom Schritt. Gelöscht wird es erst, wenn auch keine Fassung es mehr nennt. */
export async function schrittbild_abnehmen(rezeptId: string, k: string, wer: string | null): Promise<void> {
	const stand = await gelesen(rezeptId);
	const id = eigener_schritt(stand, k);
	if (!stand.d.schritte.find((s) => s.id === id)?.bildId) throw new Fachfehler('Dieser Schritt hat kein Foto.', 404);
	await rezept_aendern(rezeptId, wer, (d) => void (d.schritte[stelle_von(d, id)].bildId = null));
}

/** Eine Fassung nach Nummer oder Id. */
export async function fassung_finden(rezeptId: string, k: string) {
	const alle = await fassungen_lesen(rezeptId);
	const t = k.trim().toLowerCase();
	const f = alle.find((x) => x.id === t || String(x.nr) === t);
	if (!f) throw new Fachfehler(`Die Fassung „${k}“ gibt es nicht.${alle.length > 0 ? ` Es gibt: ${alle.map((x) => x.nr).join(', ')}.` : ' Dieses Rezept hat noch keine.'}`, 404);
	return f;
}

export const fassung_wieder_nehmen = (rezeptId: string, fassungId: string, wer: string | null) =>
	versuchen(rezeptId, (stand) => fassung_zurueckholen(rezeptId, fassungId, stand.version, wer));
