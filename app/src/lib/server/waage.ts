/**
 * Die Küchenwaage (2026-12-18, docs/waage.md): was sie zeigt und was sie
 * meldet. Gegenstück zur Firmware im Repo styr-waage, Vorlage ist dort
 * `docs/schnittstelle.md`.
 *
 * **Der Stand** ist für alle Waagen derselbe: die zuletzt geänderte
 * Kochsitzung (lib/server/kochen.ts) mit der Seite, den Zutaten dieser
 * Seite in g und kg und den Timern, dazu der Auftrag vom Telefon und die
 * bereitliegende Firmware. Er wird neu gebaut, wenn sich die Kochsitzung,
 * der Auftrag oder die Firmware ändert, und geht nur hinaus, wenn sich
 * mehr als die Restzeiten geändert hat. `nr` zählt dabei hoch; sie
 * beginnt bei den Sekunden seit 2026, damit sie nach einem Neustart nicht
 * kleiner ist als vorher (die Waage verwirft kleinere Nummern).
 *
 * Seiten und Zutaten zählt `lib/kochseiten.ts`, genau wie der Kochmodus.
 * Ein Ziel in Gramm gibt es nur für g und kg: Styr rechnet keine
 * Einheiten um.
 *
 * **Meldungen** der Waage: Blättern und Abhaken gehen als Handlung in
 * die Kochsitzung (`geraet_handlung()`), ohne Person. Gewichte bleiben im
 * Speicher und gehen als Signal `waage` an die Telefone. Eine Meldung mit
 * derselben `id` zählt einmal.
 *
 * **Kochen starten** („Entdecken“, lib/server/waage_rezepte.ts): Die
 * Meldung `kochen` beginnt die Sitzung wie „Kochen“ im Kochmodus, ohne
 * Person (`geraet_beginnen()`); eine laufende Sitzung desselben Rezepts
 * wird fortgesetzt. Danach trägt der Stand sie unter `kochen`. Die
 * Meldung `beenden` beendet sie für alle wie „Beenden“ am Telefon, aber
 * ohne „Verbraucht“: Gemerkt, dass gekocht wurde, wird nicht.
 *
 * **Vorrat:** Ein Auftrag („Mit der Waage wiegen“) gilt für alle Waagen
 * im Haus und verfällt zwei Minuten nach dem letzten Gewicht. Übernommen
 * wird über `gewicht_uebernehmen()`: Das Gewicht wird der neue Bestand,
 * gebucht wird der Unterschied über `buchen()`. Ein Angebot ohne Auftrag
 * steht fünf Minuten bereit und bucht nichts.
 *
 * **Aufnehmen** (2026-12-23, lib/server/aufnahme.ts, waage_aufnahme.ts):
 * Läuft eine Aufnahme, trägt der Stand sie unter `aufnahme`, samt Namen
 * für das, was gerade liegt. Sie geht dem Kochen vor: Die Telefone zeigen
 * im Kochmodus solange kein Gewicht. `kochen` bleibt im Stand, für Waagen,
 * deren Firmware `aufnahme` noch nicht kennt.
 *
 * Alles andere im Speicher des einen Prozesses, wie das Mitkochen: Ein Gewicht
 * von vor einem Neustart ist wertlos.
 */
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { lebensmittel, rezept, vorrat } from './db/schema';
import { abgehakt, seite_inhalt, seitenzahl, ziel_gramm, zu_wiegen } from '#lib/kochseiten';
import { geplante_portionen } from './essensplan';
import { rezept_entfalten } from './rezept_entfalten';
import { geraet_beenden, geraet_beginnen, geraet_handlung, neueste_sitzung } from './kochen';
import { melden, zuhoeren } from './live';
import { fuers_log } from './log';
import { buchen, vorrat_geaendert, type Gebucht } from './vorrat';
import { firmware_alle, waage_zustand, PLATINEN, waagen_lesen, WaagenFehler } from './waage_geraet';
import { ist_uuid } from '#lib/uuid';
import { aufnahme_bauen, aufnahme_melden, kochen_kuerzen, zu_gross, type Aufnahmestand } from './waage_aufnahme';

/** Auf diese Größe verkleinert Styr die Schrittfotos, wenn die Waage nichts anderes verlangt. */
export const BILD_BREITE = 800;
export const BILD_HOEHE = 480;
const AUFTRAG_MS = 2 * 60_000;
const ANGEBOT_MS = 5 * 60_000;
const IDS_MERKEN_MS = 10 * 60_000;

export type Wiegen = { id: string; name: string; ziel_g: number; erledigt: boolean; gewogen_g?: number };
export type Standinhalt = {
	kochen: {
		rezept: { id: string; titel: string };
		seite: number;
		seiten: number;
		text: string;
		bild?: string;
		wiegen: Wiegen[];
		timer: { id: string; rest_ms: number; laeuft: boolean }[];
	} | null;
	vorrat: { auftrag: string; name: string; bisher_g: number; rest_ms: number } | null;
	/** Bereitliegende Fassung je Platine; jede Waage liest ihre. */
	fassungen: Record<string, string>;
	/** Fehlt, wenn niemand aufnimmt. */
	aufnahme?: Aufnahmestand;
};
export type Stand = { nr: number } & Standinhalt;

type Gewicht = { g: number; stabil: boolean; ueberlast: boolean; wann: number };
type Kanal = { schreiben: (text: string) => void; nr: number };
type Geraet = { id: string; name: string; kanaele: Set<Kanal>; gewicht: Gewicht | null; ids: Map<string, number> };
type Auftrag = {
	id: string;
	vorratId: string;
	name: string;
	bisher_g: number;
	benutzerId: string | null;
	leergewicht_g: number;
	/** Angelegt oder zuletzt ein Gewicht bekommen. */
	zuletzt: number;
};
type Angebot = { id: string; waage: string; g: number; wann: number };

let nr = Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 1000);
let letzter: { nr: number; inhalt: Standinhalt; vergleich: string } | null = null;
/** Was der letzte Stand über das Rezept weiß, für „weiter“ und „gewogen“. `zutaten`: was auf dieser Seite zu wiegen ist. */
let kochinfo: { rezeptId: string; sitzung: string; seite: number; seiten: number; zutaten: Set<string> } | null = null;
const geraete = new Map<string, Geraet>();
/** `sitzung:zutat` → gewogen in g, nur für die Anzeige an der Waage. */
const gewogen = new Map<string, number>();
let auftrag: Auftrag | null = null;
/** Wie der letzte Auftrag endete: Das Telefon schließt danach sein Blatt oder bietet „Noch einmal“ an. */
let auftrag_ende: { id: string; art: 'uebernommen' | 'abgelaufen' | 'abgebrochen'; buchung: string | null } | null = null;
let angebot: Angebot | null = null;
let fassungen_bereit: Record<string, string> | undefined;
let auftrag_wecker: ReturnType<typeof setTimeout> | undefined;
let angebot_wecker: ReturnType<typeof setTimeout> | undefined;
let kochen_abmelden: (() => void) | null = null;
/** Das Gewicht, zu dem die Namen im Stand passen. */
let geraten_g: number | null = null;

function geraet(w: { id: string; name: string }): Geraet {
	let g = geraete.get(w.id);
	if (!g) {
		g = { id: w.id, name: w.name, kanaele: new Set(), gewicht: null, ids: new Map() };
		geraete.set(w.id, g);
	}
	g.name = w.name;
	return g;
}

const verbunden = () => [...geraete.values()].filter((g) => g.kanaele.size > 0);

/* --- Stand bauen ---------------------------------------------------- */

async function kochen_bauen(jetzt: number): Promise<Standinhalt['kochen']> {
	const k = neueste_sitzung(jetzt);
	const r = k ? await rezept_entfalten(k.rezeptId, k.stand.portionen) : null;
	if (!k || !r) {
		kochinfo = null;
		return null;
	}
	const seiten = seitenzahl(r);
	const seite = Math.min(k.stand.seite, seiten - 1);
	const inhalt = seite_inhalt(r, seite);
	const wiegen = zu_wiegen(inhalt);
	const schritt = inhalt.art === 'schritt' ? inhalt.schritt : null;
	const foto = schritt?.bildTyp === 'image/jpeg' ? schritt.bildId : null;
	kochinfo = {
		rezeptId: k.rezeptId,
		sitzung: k.stand.sitzung,
		seite,
		seiten,
		zutaten: new Set(wiegen.map((w) => w.zutat.id))
	};
	return {
		rezept: { id: k.rezeptId, titel: r.titel },
		seite,
		seiten,
		text: schritt?.text || r.titel,
		...(foto ? { bild: `/waage/v1/bild/schritt/${foto}?b=${BILD_BREITE}&h=${BILD_HOEHE}` } : {}),
		wiegen: wiegen.map(({ zutat, ziel_g }) => {
			const erledigt = abgehakt(zutat.id, k.stand.haken, r.liste);
			const g = gewogen.get(`${k.stand.sitzung}:${zutat.id}`);
			return { id: zutat.id, name: zutat.bezeichnung, ziel_g, erledigt, ...(erledigt && g !== undefined ? { gewogen_g: g } : {}) };
		}),
		timer: k.stand.timer.map((t) => ({ id: t.id, rest_ms: t.rest_ms, laeuft: t.laeuft }))
	};
}

async function stand_bauen(jetzt: number): Promise<Standinhalt> {
	fassungen_bereit ??= Object.fromEntries((await firmware_alle()).map((f) => [f.platine, f.fassung]));
	const a = auftrag;
	const inhalt: Standinhalt = {
		kochen: await kochen_bauen(jetzt),
		vorrat: a
			? { auftrag: a.id, name: a.name, bisher_g: a.bisher_g, rest_ms: Math.max(0, a.zuletzt + AUFTRAG_MS - jetzt) }
			: null,
		fassungen: fassungen_bereit
	};
	geraten_g = liegt_g();
	const aufnahme = await aufnahme_bauen(geraten_g, jetzt);
	if (!aufnahme) return inhalt;
	// Beides zusammen muss in den Puffer der Waage passen. Was dort ohnehin abgeschnitten würde, fällt hier weg.
	return zu_gross({ ...inhalt, aufnahme }) ? { ...inhalt, kochen: inhalt.kochen && kochen_kuerzen(inhalt.kochen), aufnahme } : { ...inhalt, aufnahme };
}

/** Was gerade ruhig auf einer Waage liegt, in g. null: nichts. */
function liegt_g(): number | null {
	const g = neuestes_gewicht()?.gewicht;
	return g?.stabil && !g.ueberlast && g.g >= 2 ? g.g : null;
}
const neuestes_gewicht = () => verbunden().filter((g) => g.gewicht).sort((a, b) => b.gewicht!.wann - a.gewicht!.wann)[0];

const ereignis = (nr: number, inhalt: Standinhalt) => `event: stand\ndata: ${JSON.stringify({ nr, ...inhalt })}\n\n`;

async function bauen_und_senden(jetzt = Date.now()) {
	const inhalt = await stand_bauen(jetzt);
	// Rest- und Laufzeiten laufen von selbst, die zählt die Waage selbst weiter.
	const vergleich = JSON.stringify(inhalt, (k, v) => (k === 'rest_ms' || k === 'gelaufen_ms' ? undefined : v));
	if (letzter?.vergleich === vergleich) {
		letzter.inhalt = inhalt;
		return;
	}
	// Gewogen: Die Waage geht auf null und meldet sich dann neu. Bis dahin läge dasselbe noch einmal da.
	const tara = letzter?.inhalt.aufnahme?.tara.nr;
	if (tara !== undefined && inhalt.aufnahme && inhalt.aufnahme.tara.nr !== tara) for (const g of geraete.values()) g.gewicht = null;
	letzter = { nr: ++nr, inhalt, vergleich };
	// Ohne Rezept, Auftrag und Aufnahme schickt die Waage keine Gewichte mehr; das letzte gilt nicht weiter.
	if (!inhalt.kochen && !inhalt.vorrat && !inhalt.aufnahme) for (const g of geraete.values()) g.gewicht = null;
	const text = ereignis(letzter.nr, inhalt);
	for (const g of geraete.values())
		for (const k of g.kanaele) {
			k.nr = letzter.nr;
			k.schreiben(text);
		}
	melden('waage');
}

let kette: Promise<void> = Promise.resolve();
/** Baut den Stand neu und schickt ihn, wenn er sich geändert hat. Der Reihe nach, nie zwei zugleich. */
export function stand_auffrischen(): Promise<void> {
	const lauf = kette.then(() => bauen_und_senden()).catch((e) => console.error('[waage]', fuers_log(e)));
	kette = lauf;
	return lauf;
}

/** Der Stand, wie ihn eine Waage gerade bekäme. */
export async function stand(): Promise<Stand> {
	await stand_auffrischen();
	return { nr: letzter!.nr, ...letzter!.inhalt };
}

/* --- Kanal zur Waage ------------------------------------------------ */

/**
 * Meldet den Kanal einer Waage an (`/waage/v1/live`). Sie bekommt gleich
 * den ganzen Stand und danach jede Änderung. Gibt die Abmeldung zurück.
 */
export function waage_verbinden(w: { id: string; name: string }, schreiben: (text: string) => void): () => void {
	const g = geraet(w);
	const kanal: Kanal = { schreiben, nr: 0 };
	g.kanaele.add(kanal);
	kochen_abmelden ??= zuhoeren((b) => {
		// `rezepte`: Am Entwurf, der aufgenommen wird, schreibt vielleicht jemand im Editor.
		if (b === 'kochen' || b === 'aufnahme' || (b === 'rezepte' && letzter?.inhalt.aufnahme)) void stand_auffrischen();
	});
	void stand_auffrischen().then(() => {
		if (letzter && g.kanaele.has(kanal) && kanal.nr < letzter.nr) {
			kanal.nr = letzter.nr;
			schreiben(ereignis(letzter.nr, letzter.inhalt));
		}
	});
	melden('waage');
	return () => {
		g.kanaele.delete(kanal);
		if (g.kanaele.size === 0) g.gewicht = null;
		if (verbunden().length === 0) {
			kochen_abmelden?.();
			kochen_abmelden = null;
		}
		melden('waage');
	};
}

/* --- Meldungen ------------------------------------------------------ */

export type Antwort = { status: number; body: Record<string, unknown> };
const fehler = (status: number, text: string): Antwort => ({ status, body: { fehler: text } });
const ok = (): Antwort => ({ status: 200, body: { nr: letzter?.nr ?? nr } });

const ganz = (x: unknown, von: number, bis: number): x is number =>
	typeof x === 'number' && Number.isInteger(x) && x >= von && x <= bis;
const ID_MUSTER = /^[0-9a-fA-F]{16}$/;

/* Was in einer Meldung stehen darf. Fehlen kann ein Feld, falsch sein nicht: Aus einem falschen „nur wenn leer“ würde sonst ein Löschen. */
const ein = (hoechstens: number) => (x: unknown) => typeof x === 'string' && x.length <= hoechstens;
const an_aus = (x: unknown) => typeof x === 'boolean';
const ganze = (x: unknown) => Number.isSafeInteger(x);
const eine_id = (x: unknown) => typeof x === 'string' && ist_uuid(x);
const FELDER: Record<string, (x: unknown) => boolean> = {
	stabil: an_aus,
	ueberlast: an_aus,
	laedt: an_aus,
	dazu: an_aus,
	runden: an_aus,
	nur_leer: an_aus,
	akku: ganze,
	rssi: ganze,
	tara_nr: ganze,
	sekunden: ganze,
	menge: (x) => x === null || (typeof x === 'number' && x > 0 && x <= 1_000_000),
	auftrag: (x) => x === null || ein(120)(x),
	fassung: ein(120),
	platine: ein(120),
	name: ein(120),
	titel: ein(120),
	verb: ein(60),
	einheit: ein(40),
	rezept: eine_id,
	schritt: eine_id,
	zutat: eine_id
};

/** Eine Meldung von `POST /waage/v1/melden`. */
export async function meldung(w: { id: string; name: string }, m: unknown, jetzt = Date.now()): Promise<Antwort> {
	if (!m || typeof m !== 'object' || Array.isArray(m)) return fehler(400, 'Unverständlich.');
	const n = m as Record<string, unknown>;
	const falsch = Object.keys(FELDER).find((f) => n[f] !== undefined && !FELDER[f](n[f]));
	if (falsch) return fehler(400, `${falsch} ist nicht zu verstehen.`);
	const g = geraet(w);

	if (n.art === 'gewicht') {
		if (!ganz(n.g, -100_000, 100_000)) return fehler(400, 'g muss eine ganze Zahl sein.');
		if (n.tara_nr !== undefined) {
			// Der Stand nach dem letzten Eintragen ist vielleicht noch in Arbeit.
			await kette;
			const heute = letzter?.inhalt.aufnahme?.tara.nr;
			// Von vor dem Nullstellen, nur spät angekommen: Das Gewicht steht schon da.
			if (heute !== undefined && heute !== n.tara_nr) return ok();
		}
		g.gewicht = { g: n.g, stabil: n.stabil === true, ueberlast: n.ueberlast === true, wann: jetzt };
		if (auftrag) auftrag.zuletzt = jetzt;
		melden('waage');
		// Liegt etwas anderes da, passen auch andere Namen.
		if (letzter?.inhalt.aufnahme) {
			const g = liegt_g();
			if (g !== geraten_g && (g === null || geraten_g === null || Math.abs(g - geraten_g) > Math.max(2, geraten_g * 0.03))) await stand_auffrischen();
		}
		return ok();
	}
	if (n.art === 'zustand') {
		await waage_zustand(w.id, n, new Date(jetzt));
		melden('waage');
		return ok();
	}

	if (typeof n.id !== 'string' || !ID_MUSTER.test(n.id)) return fehler(400, 'Die Meldung braucht eine id aus 16 Hex-Zeichen.');
	for (const [id, wann] of g.ids) if (jetzt - wann > IDS_MERKEN_MS) g.ids.delete(id);
	// Schon einmal angekommen: zählt nicht noch einmal.
	if (g.ids.has(n.id)) return ok();
	g.ids.set(n.id, jetzt);
	try {
		const a = await handeln(g, n, n.id, jetzt);
		if (a.status !== 200) g.ids.delete(n.id);
		return a;
	} catch (e) {
		g.ids.delete(n.id);
		throw e;
	}
}

async function handeln(g: Geraet, n: Record<string, unknown>, id: string, jetzt: number): Promise<Antwort> {
	if (n.art === 'weiter' || n.art === 'zurueck') {
		if (!ganz(n.seite, 0, 999)) return fehler(400, 'seite muss eine ganze Zahl sein.');
		await stand_auffrischen();
		const k = kochinfo;
		// Niemand kocht, oder Styr zeigt schon eine andere Seite: nichts tun, der Stand sagt der Waage, wo es steht.
		if (!k || n.seite !== k.seite) return ok();
		const ziel = n.art === 'weiter' ? k.seite + 1 : k.seite - 1;
		if (ziel < 0 || ziel >= k.seiten) return ok();
		geraet_handlung(k.rezeptId, k.sitzung, { art: 'seite', seite: ziel }, jetzt);
		await stand_auffrischen();
		return ok();
	}

	if (n.art === 'kochen') {
		if (typeof n.rezept !== 'string' || !ist_uuid(n.rezept)) return fehler(400, 'rezept fehlt.');
		const [r] = await db
			.select({ id: rezept.id })
			.from(rezept)
			.where(and(eq(rezept.id, n.rezept), eq(rezept.entwurf, false)));
		if (!r) return fehler(404, 'Dieses Rezept gibt es nicht (mehr).');
		geraet_beginnen(r.id, await geplante_portionen(r.id), jetzt);
		await stand_auffrischen();
		return ok();
	}

	if (n.art === 'beenden') {
		if (typeof n.rezept !== 'string' || !ist_uuid(n.rezept)) return fehler(400, 'rezept fehlt.');
		// Ohne laufende Sitzung gibt es nichts zu beenden; der Stand sagt es der Waage.
		geraet_beenden(n.rezept, `Die Waage „${g.name}“`, jetzt);
		await stand_auffrischen();
		return ok();
	}

	if (n.art === 'gewogen') {
		if (typeof n.zutat !== 'string' || !ganz(n.g, -100_000, 100_000)) return fehler(400, 'zutat und g fehlen.');
		await stand_auffrischen();
		const k = kochinfo;
		if (!k || !k.zutaten.has(n.zutat)) return fehler(409, 'Diese Zutat gehört nicht zur Seite, die gerade gezeigt wird.');
		gewogen.set(`${k.sitzung}:${n.zutat}`, n.g);
		geraet_handlung(k.rezeptId, k.sitzung, { art: 'haken', id: n.zutat, an: true }, jetzt);
		await stand_auffrischen();
		return ok();
	}

	if (n.art === 'angebot') {
		if (!ganz(n.g, 0, 100_000)) return fehler(400, 'g muss eine ganze Zahl ab 0 sein.');
		if (n.auftrag !== undefined && n.auftrag !== null) {
			const a = auftrag;
			if (!a || a.id !== n.auftrag) return fehler(409, 'Diesen Auftrag gibt es nicht mehr. Am Telefon neu starten.');
			const r = await gewicht_uebernehmen({
				vorratId: a.vorratId,
				brutto_g: n.g,
				leergewicht_g: a.leergewicht_g,
				benutzerId: a.benutzerId,
				schluessel: `waage:${a.id}`
			});
			auftrag_beenden(a.id, 'uebernommen', r.art === 'gebucht' && !r.doppelt ? r.buchung.id : null);
			await stand_auffrischen();
			return ok();
		}
		angebot = { id: `${g.id}:${id}`, waage: g.name, g: n.g, wann: jetzt };
		clearTimeout(angebot_wecker);
		angebot_wecker = setTimeout(() => {
			angebot = null;
			melden('waage');
		}, ANGEBOT_MS);
		angebot_wecker.unref?.();
		melden('waage');
		return ok();
	}

	if (typeof n.art === 'string' && n.art.startsWith('aufnahme_')) {
		const a = await aufnahme_melden(n, id, jetzt);
		if (a) {
			await stand_auffrischen();
			return a.status === 200 ? ok() : a;
		}
	}

	return fehler(400, 'Diese Meldung kennt Styr nicht.');
}

/* --- Vorrat: Auftrag, Angebot, Übernehmen ---------------------------- */

export { WaagenFehler };

/** Gramm je Einheit der Zeile: 1 für g, 1000 für kg, sonst null. */
const gramm_je = (einheit: string) => ziel_gramm(1, einheit);

/**
 * „Mit der Waage wiegen“ im Blatt einer Vorratszeile. Ersetzt einen
 * älteren Auftrag. Nur für Zeilen in g oder kg.
 */
export async function auftrag_anlegen(vorratId: string, benutzerId: string | null, jetzt = Date.now()) {
	const [z] = await db
		.select({ menge: vorrat.menge, einheit: vorrat.einheit, name: lebensmittel.name })
		.from(vorrat)
		.innerJoin(lebensmittel, eq(vorrat.lebensmittelId, lebensmittel.id))
		.where(eq(vorrat.id, vorratId));
	if (!z) throw new WaagenFehler('Diese Vorratszeile gibt es nicht mehr.');
	const f = gramm_je(z.einheit);
	if (f === null) throw new WaagenFehler('Wiegen geht nur bei g und kg.');
	auftrag = { id: randomUUID(), vorratId, name: z.name, bisher_g: Math.round(z.menge * f), benutzerId, leergewicht_g: 0, zuletzt: jetzt };
	auftrag_wecker_stellen();
	await stand_auffrischen();
	return auftrag.id;
}

function auftrag_wecker_stellen() {
	clearTimeout(auftrag_wecker);
	if (!auftrag) return;
	auftrag_wecker = setTimeout(
		() => {
			if (!auftrag) return;
			if (Date.now() >= auftrag.zuletzt + AUFTRAG_MS) {
				auftrag_ende = { id: auftrag.id, art: 'abgelaufen', buchung: null };
				auftrag = null;
				void stand_auffrischen();
			} else auftrag_wecker_stellen();
		},
		Math.max(0, auftrag.zuletzt + AUFTRAG_MS - Date.now()) + 50
	);
	auftrag_wecker.unref?.();
}

/** Das Leergewicht, das vor dem Übernehmen abgezogen wird, auch beim Knopf an der Waage. */
export function leergewicht_setzen(auftragId: string, g: number): boolean {
	if (!auftrag || auftrag.id !== auftragId || !Number.isFinite(g) || g < 0 || g > 100_000) return false;
	auftrag.leergewicht_g = Math.round(g);
	melden('waage');
	return true;
}

/** Beendet den Auftrag (Abbrechen, Übernommen). Ohne Id jeden. */
export function auftrag_beenden(
	auftragId?: string,
	art: 'uebernommen' | 'abgebrochen' = 'abgebrochen',
	buchung: string | null = null
): boolean {
	if (!auftrag || (auftragId && auftrag.id !== auftragId)) return false;
	auftrag_ende = { id: auftrag.id, art, buchung };
	auftrag = null;
	clearTimeout(auftrag_wecker);
	void stand_auffrischen();
	return true;
}

/** Ein Angebot ist übernommen oder verworfen. */
export function angebot_verwerfen(id?: string): boolean {
	if (!angebot || (id && angebot.id !== id)) return false;
	angebot = null;
	clearTimeout(angebot_wecker);
	melden('waage');
	return true;
}

export type Uebernommen = Gebucht | { art: 'gleich'; vorher: number };

/**
 * Das gewogene Gewicht wird der neue Bestand der Zeile. Gebucht wird
 * genau der Unterschied über `buchen()`, mit der Quelle `waage` und der
 * Person, die bestätigt hat. Ohne Datum: Mehr wird eine Charge ohne
 * Datum, weniger kommt wie jede Entnahme von der ältesten Charge
 * (lib/server/chargen.ts). Mit `schluessel` bucht derselbe Auftrag nur
 * einmal, gleich ob am Telefon oder am Knopf der Waage übernommen.
 */
export async function gewicht_uebernehmen(e: {
	vorratId: string;
	brutto_g: number;
	leergewicht_g?: number;
	benutzerId: string | null;
	schluessel?: string;
}): Promise<Uebernommen> {
	const leer = e.leergewicht_g ?? 0;
	if (!Number.isFinite(e.brutto_g) || e.brutto_g < 0) throw new WaagenFehler('Kein Gewicht.');
	if (!Number.isFinite(leer) || leer < 0) throw new WaagenFehler('Das Leergewicht ist keine Zahl.');
	const netto_g = Math.max(0, e.brutto_g - leer);
	const ergebnis = await db.transaction(async (tx): Promise<Uebernommen> => {
		const [z] = await tx
			.select({ menge: vorrat.menge, einheit: vorrat.einheit })
			.from(vorrat)
			.where(eq(vorrat.id, e.vorratId))
			.for('update');
		if (!z) throw new WaagenFehler('Diese Vorratszeile gibt es nicht mehr.');
		const f = gramm_je(z.einheit);
		if (f === null) throw new WaagenFehler('Wiegen geht nur bei g und kg.');
		const unterschied = Math.round((netto_g / f - z.menge) * 1000) / 1000;
		if (unterschied === 0) return { art: 'gleich', vorher: z.menge };
		return buchen(
			{ vorratId: e.vorratId, menge: unterschied, quelle: 'waage', benutzerId: e.benutzerId, schluessel: e.schluessel ?? null },
			tx
		);
	});
	vorrat_geaendert();
	return ergebnis;
}

/* --- Für die Telefone ------------------------------------------------ */

/** Was Kochmodus und Vorratsseite von der Waage zeigen (`GET /waage`). */
export function waage_sicht(jetzt = Date.now()) {
	const da = verbunden();
	const mit = neuestes_gewicht();
	const nimmt_auf = letzter?.inhalt.aufnahme;
	const a = auftrag;
	const o = angebot && jetzt - angebot.wann < ANGEBOT_MS ? angebot : null;
	return {
		verbunden: da.length,
		gewicht: mit?.gewicht ? { g: mit.gewicht.g, stabil: mit.gewicht.stabil, ueberlast: mit.gewicht.ueberlast, waage: mit.name } : null,
		/** Nur, solange nichts aufgenommen wird: Dann zeigt die Waage die Aufnahme. */
		kochen: kochinfo && letzter?.inhalt.kochen && !nimmt_auf ? { rezeptId: kochinfo.rezeptId, seite: kochinfo.seite } : null,
		auftrag: a
			? { id: a.id, vorratId: a.vorratId, name: a.name, bisher_g: a.bisher_g, leergewicht_g: a.leergewicht_g, rest_ms: Math.max(0, a.zuletzt + AUFTRAG_MS - jetzt) }
			: null,
		auftrag_ende,
		/** Welche Aufnahme die Waage zeigt, was da liegen könnte, und zu welcher Null das Gewicht gehört. */
		aufnahme: nimmt_auf ? { rezeptId: nimmt_auf.rezept, vorschlaege: nimmt_auf.vorschlaege, tara_nr: nimmt_auf.tara.nr } : null,
		angebot: o ? { id: o.id, g: o.g, waage: o.waage, rest_ms: o.wann + ANGEBOT_MS - jetzt } : null
	};
}
export type WaageSicht = ReturnType<typeof waage_sicht>;

/** Welche Waagen gerade ihren Kanal offen haben, für Einstellungen › Waagen. */
export const verbundene_waagen = () => new Set(verbunden().map((g) => g.id));

/** Firmware hochgeladen oder zurückgezogen: Die Waagen erfahren es im Stand. */
export function firmware_geaendert() {
	fassungen_bereit = undefined;
	return stand_auffrischen();
}

/** Alle Waagen, wie Einstellungen und Befehle sie zeigen: ohne Hashes. */
export async function waagen_zeigen(jetzt = Date.now()) {
	const da = verbundene_waagen();
	return (await waagen_lesen()).map((w) => ({
		id: w.id,
		name: w.name,
		gekoppelt: w.schluesselHash !== null,
		verbunden: da.has(w.id),
		zuletztGesehen: w.zuletztGesehen?.toISOString() ?? null,
		akku: w.akku,
		laedt: w.laedt,
		fassung: w.fassung,
		platine: w.platine ? (PLATINEN[w.platine] ?? w.platine) : null,
		codeOffen: w.koppelBis !== null && w.koppelBis.getTime() > jetzt
	}));
}

/**
 * „Übernehmen“ am Telefon oder als Befehl: `gewicht_uebernehmen()` und
 * danach Auftrag oder Angebot schließen. Mit Auftrag bucht derselbe
 * Auftrag nur einmal, auch wenn der Knopf an der Waage schneller war.
 */
export async function gewogenes_uebernehmen(e: {
	vorratId: string;
	brutto_g: number;
	leergewicht_g: number;
	benutzerId: string | null;
	auftrag?: string | null;
	angebot?: string | null;
}): Promise<{ buchung: string | null; nachher: number }> {
	const { auftrag: a, angebot: o, ...rest } = e;
	const r = await gewicht_uebernehmen({ ...rest, schluessel: a ? `waage:${a}` : o ? `waage:${o}` : undefined });
	const buchung = r.art === 'gebucht' && !r.doppelt ? r.buchung.id : null;
	if (a) auftrag_beenden(a, 'uebernommen', buchung);
	if (o) angebot_verwerfen(o);
	return { buchung, nachher: r.art === 'gebucht' ? r.nachher : r.vorher };
}

/** Nur für die Tests. */
export function waage_vergessen() {
	clearTimeout(auftrag_wecker);
	clearTimeout(angebot_wecker);
	geraete.clear();
	gewogen.clear();
	auftrag = null;
	auftrag_ende = null;
	angebot = null;
	letzter = null;
	kochinfo = null;
	geraten_g = null;
	fassungen_bereit = undefined;
	kochen_abmelden?.();
	kochen_abmelden = null;
}
