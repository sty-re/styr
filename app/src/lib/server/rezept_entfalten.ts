/**
 * Ein Rezept zum Kochen (2026-12-23): Schritte und Zutaten flach, Rezepte
 * im Rezept an ihrer Stelle eingesetzt, Mengen auf die Portionen
 * umgerechnet. Kochmodus, Waage, Bedarf, „Was kann ich kochen“, Verbrauch
 * und Schnittstelle lesen Rezepte nur hierüber; das Dokument selbst
 * (lib/server/rezept_dokument.ts) braucht nur, wer es bearbeitet.
 *
 * **Ids kommen einmal vor**, auch wenn dasselbe Rezept zweimal
 * drinsteckt: Was aus einem Unterrezept kommt, bekommt eine Id aus dem
 * Weg dorthin. Sie ist bei jedem Aufruf dieselbe, daran hängen Haken und
 * Timer, und so lang wie jede andere (die Waage hat nur dafür Platz).
 *
 * Ein Schritt, der für ein anderes Rezept steht, wird durch dessen
 * Schritte ersetzt. Hat er selbst Text, Zutaten oder ein Foto, folgt er
 * danach als eigene Seite.
 */
import { createHash } from 'node:crypto';
import { alle_zutaten, hat_kreis, vorgaenger, type Rezeptschritt, type Zutatzeile } from '#lib/rezept_dokument';
import { einheit_grundform } from '#lib/menge';
import { text_umrechnen, zutat_umrechnen } from '#lib/portionen';
import type { EntfalteterSchritt, EntfaltetesRezept, EntfalteteZutat, Listenzutat } from '#lib/kochseiten';
import type { Ablaufschritt } from '#lib/zeitplan';
import { db } from './db';
import { HOECHSTENS_TIEF, dokumente_lesen, type Dokumentstand } from './rezept_dokument';
import type { Abfrage } from './vorrat';

type Bestand = Map<string, Dokumentstand>;

/** Eine UUID, die nur von `text` abhängt. */
function uuid_aus(text: string): string {
	const h = createHash('sha256').update(text).digest('hex');
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

type Teil = {
	schritte: EntfalteterSchritt[];
	zutaten: EntfalteteZutat[];
	/** Womit es beginnt und endet, als Ids: Daran hängt, was davor und danach kommt. */
	anfang: string[];
	ende: string[];
};
const NICHTS: Teil = { schritte: [], zutaten: [], anfang: [], ende: [] };
const einmal = (ids: string[]) => [...new Set(ids)];

function aufklappen(bestand: Bestand, stand: Dokumentstand, faktor: number, weg: string[], titel: string | null): Teil {
	const { schritte, zutaten } = stand.dokument;
	const kennung = (id: string) => (titel === null ? id : uuid_aus([...weg, id].join('/')));
	const zutat = (z: Zutatzeile): EntfalteteZutat => ({
		id: kennung(z.id),
		lebensmittelId: z.lebensmittelId,
		bezeichnung: z.name || 'Ohne Namen',
		menge: zutat_umrechnen(z, faktor).menge,
		einheit: z.einheit,
		skaliert: z.skaliert,
		ersatz: z.ersatz
	});

	const feste = alle_zutaten(stand.dokument).filter((z) => !z.skaliert);
	/** Welche Mengen im Satz fest sind: die eigenen, und die anderer Schritte nur, wo dieselbe Zutat hier nicht mitrechnet. */
	const fest = (s: Rezeptschritt) =>
		feste.filter((z) => s.zutaten.includes(z) || !s.zutaten.some((x) => x.skaliert && (x.lebensmittelId ? x.lebensmittelId === z.lebensmittelId : x.name === z.name)));
	const teile = schritte.map((s): Teil => {
		const anderes = s.unterrezept ? bestand.get(s.unterrezept.id) : undefined;
		const name = anderes ? anderes.dokument.titel || 'Ohne Titel' : null;
		const innen =
			anderes && !weg.includes(anderes.id) && weg.length <= HOECHSTENS_TIEF * 2
				? aufklappen(bestand, anderes, faktor * s.unterrezept!.faktor, [...weg, s.id, anderes.id], name)
				: NICHTS;
		for (const x of innen.schritte) x.stelle = s.id;
		const erster = innen.schritte[0];
		if (erster) erster.abschnitt = [s.abschnitt, name, erster.abschnitt].filter(Boolean).join(': ');

		const eigenes = !!s.text || s.zutaten.length > 0 || s.bildId !== null;
		// Ein leerer Schritt ist keine Seite; ein Rezept ohne Schritte bleibt wenigstens mit seinem Namen stehen.
		if (!eigenes && (erster || (!name && s.dauer_s === null))) return innen;
		const seite: EntfalteterSchritt = {
			id: kennung(s.id),
			rezeptId: stand.id,
			aus: titel === null ? null : { id: stand.id, titel },
			stelle: s.id,
			abschnitt: erster ? null : s.abschnitt,
			text: text_umrechnen(s.text || (erster ? '' : (name ?? '')), faktor, fest(s)),
			dauer_s: s.dauer_s,
			laeuft_allein: s.laeuft_allein,
			platz: s.platz,
			grad: s.grad,
			hitze: s.hitze,
			nach: innen.ende,
			bildId: s.bildId,
			bildTyp: s.bildId ? (stand.bildtypen[s.bildId] ?? null) : null,
			zutaten: s.zutaten.map(zutat)
		};
		return {
			schritte: [...innen.schritte, seite],
			zutaten: [...innen.zutaten, ...seite.zutaten],
			anfang: erster ? innen.anfang : [seite.id],
			ende: [seite.id]
		};
	});

	let vor = vorgaenger(schritte);
	if (hat_kreis(vor)) vor = schritte.map((_, i) => (i > 0 ? [i - 1] : []));
	/** Wo aufhört, worauf Schritt i wartet. Leere Schritte reichen durch. */
	const davor = (i: number): string[] => einmal(vor[i].flatMap((j) => (teile[j].schritte.length > 0 ? teile[j].ende : davor(j))));
	const je_id = new Map(teile.flatMap((t) => t.schritte).map((s) => [s.id, s]));
	teile.forEach((t, i) => {
		const ids = davor(i);
		for (const id of t.anfang) je_id.get(id)!.nach = ids;
	});

	const alle = [...je_id.values()];
	const erwartet = new Set(alle.flatMap((s) => s.nach));
	return {
		schritte: alle,
		zutaten: [...teile.flatMap((t) => t.zutaten), ...zutaten.map(zutat)],
		anfang: alle.filter((s) => s.nach.length === 0).map((s) => s.id),
		ende: alle.filter((s) => !erwartet.has(s.id)).map((s) => s.id)
	};
}

/**
 * Dieselbe Zutat in derselben Einheit wird eine Zeile. „Etwas Öl“ und
 * „2 EL Öl“ bleiben zwei, sonst ginge eins davon unter.
 */
function zusammenzaehlen(zutaten: EntfalteteZutat[]): Listenzutat[] {
	const zeilen = new Map<string, Listenzutat>();
	for (const z of zutaten) {
		const was = z.lebensmittelId ?? `frei:${z.bezeichnung.toLowerCase()}`;
		const schluessel = `${was}|${einheit_grundform(z.einheit)?.toLowerCase() ?? ''}|${z.menge === null}`;
		const da = zeilen.get(schluessel);
		if (!da) {
			zeilen.set(schluessel, { ...z, teile: [z.id] });
			continue;
		}
		da.teile.push(z.id);
		da.id = uuid_aus(da.teile.join('+'));
		if (da.menge !== null) da.menge = Math.round((da.menge + z.menge!) * 1000) / 1000;
		da.ersatz ??= z.ersatz;
	}
	return [...zeilen.values()];
}

function entfalten(bestand: Bestand, id: string, portionen?: number | null): EntfaltetesRezept | null {
	const stand = bestand.get(id);
	if (!stand) return null;
	const im_rezept = stand.dokument.portionen > 0 ? stand.dokument.portionen : 1;
	const fuer = portionen ?? im_rezept;
	const { schritte, zutaten } = aufklappen(bestand, stand, fuer / im_rezept, [id], null);
	return {
		id,
		titel: stand.dokument.titel || 'Ohne Titel',
		portionen: fuer,
		dauer_minuten: stand.dokument.dauer_minuten,
		schritte,
		zutaten,
		liste: zusammenzaehlen(zutaten)
	};
}

/** Die Rezepte und alles, was in ihnen steckt. */
async function bestand_lesen(ids: string[], q: Abfrage): Promise<Bestand> {
	const bestand: Bestand = new Map();
	let fehlt = einmal(ids);
	while (fehlt.length > 0) {
		for (const s of await dokumente_lesen(fehlt, q)) bestand.set(s.id, s);
		const naechste = [...bestand.values()].flatMap((s) => s.dokument.schritte.flatMap((x) => x.unterrezept?.id ?? []));
		const gesucht = new Set(fehlt);
		fehlt = einmal(naechste).filter((id) => !bestand.has(id) && !gesucht.has(id));
	}
	return bestand;
}

/** Ein Rezept, für `portionen` oder wie es dasteht. null, wenn es das nicht gibt. */
export async function rezept_entfalten(id: string, portionen?: number | null, q: Abfrage = db): Promise<EntfaltetesRezept | null> {
	return entfalten(await bestand_lesen([id], q), id, portionen);
}

/** Mehrere auf einmal, in der Reihenfolge der Wünsche. Was es nicht gibt, ist null. */
export async function rezepte_entfalten(
	wuensche: { id: string; portionen?: number | null }[],
	q: Abfrage = db
): Promise<(EntfaltetesRezept | null)[]> {
	const bestand = await bestand_lesen(
		wuensche.map((w) => w.id),
		q
	);
	return wuensche.map((w) => entfalten(bestand, w.id, w.portionen));
}

/** Was der Zeitplan im Editor von einem eingesetzten Rezept braucht, je Rezept. */
export async function ablauf_von(ids: string[]): Promise<Record<string, Ablaufschritt[]>> {
	const alle = await rezepte_entfalten(ids.map((id) => ({ id })));
	return Object.fromEntries(
		alle.flatMap((r, i) =>
			r ? [[ids[i], r.schritte.map(({ id, dauer_s, laeuft_allein, platz, nach }) => ({ id, dauer_s, laeuft_allein, platz, nach }))]] : []
		)
	);
}

/** Alle fertigen Rezepte, je Id. Entwürfe fehlen. */
export async function alle_entfalten(): Promise<Map<string, EntfaltetesRezept>> {
	const bestand: Bestand = new Map((await dokumente_lesen(null)).map((s) => [s.id, s]));
	return new Map([...bestand.values()].filter((s) => !s.entwurf).map((s) => [s.id, entfalten(bestand, s.id)!]));
}
