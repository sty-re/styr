/**
 * Der Abgleich zwischen Plan, Vorrat und Einkaufsliste.
 *
 * Das ist der eigentliche Gewinn der gemeinsamen Tabelle
 * `lebensmittel`: Was in einem geplanten Rezept steht, ist dasselbe
 * Ding wie im Vorrat und auf der Liste. Erst dadurch laesst sich
 * sagen, was fehlt.
 *
 * **Styr bucht nichts ab.** Der Vorrat sagt, was da ist; gekocht wird
 * von Hand abgehakt. Ein Plan ist eine Absicht, kein Beleg – ein
 * Vorrat, der sich selbst leert, stimmt nach zwei Wochen nicht mehr.
 */
import { and, asc, eq, gte, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { db } from './db';
import { einheit_grundform, gleiche_einheit } from '#lib/menge';
import { ablauf_vor } from '#lib/bald';
import { heute_als_text } from '#lib/termine';
import { packungen_lesen } from './bald';
import { einkaufsposten, essensplan, vorrat } from './db/schema';
import { rezepte_entfalten } from './rezept_entfalten';

export type Zustand = 'da' | 'knapp' | 'fehlt' | 'unklar';

export type Bedarf = {
	lebensmittelId: string;
	name: string;
	/** Was die geplanten Rezepte zusammen brauchen. */
	menge: number | null;
	einheit: string | null;
	/** Was im Vorrat liegt – in derselben Einheit, sonst null. */
	vorhanden: number | null;
	zustand: Zustand;
	stehtAufDerListe: boolean;
	/** In welchen Rezepten es vorkommt. */
	rezepte: string[];
};

/**
 * Was am selben Tag gekocht **und abgebucht** ist, braucht nichts mehr.
 * Sonst hielte Styr das Essen gegen den Vorrat, den es eben geleert hat,
 * und schickte einen dafür noch einmal einkaufen (2026-12-14).
 */
const NICHT_ABGEBUCHT = sql`not exists (
	select 1 from gekocht g join vorrat_buchung b on b.gekocht_id = g.id and b.zurueckgenommen_am is null
	where g.rezept_id = ${essensplan.rezeptId}
		and (g.gekocht_am at time zone 'Europe/Berlin')::date = ${essensplan.datum}
)`;

/**
 * Was die Woche braucht, gegen den Vorrat gehalten.
 *
 * Gruppiert wird nach Lebensmittel **und Einheit**: "500 g Mehl" und
 * "1 Packung Mehl" sind nicht zusammenzaehlbar, und so zu tun, als
 * waeren sie es, waere schlimmer als zwei Zeilen.
 */
export async function bedarf_fuer(tage: string[]): Promise<Bedarf[]> {
	if (tage.length === 0) return [];
	const von = tage[0];
	const bis = tage[tage.length - 1];

	const geplant = await db
		.select({ id: essensplan.rezeptId, portionen: essensplan.portionen })
		.from(essensplan)
		.where(and(isNotNull(essensplan.rezeptId), gte(essensplan.datum, von), lte(essensplan.datum, bis), NICHT_ABGEBUCHT))
		.orderBy(asc(essensplan.datum), asc(essensplan.position));

	return gegen_vorrat(await zutaten_von(geplant.map((g) => ({ id: g.id!, portionen: g.portionen }))));
}

/** Für wie viele dieses Rezept heute geplant ist. null: wie im Rezept, oder gar nicht. */
export async function geplante_portionen(rezeptId: string, tag = heute_als_text()): Promise<number | null> {
	const [e] = await db
		.select({ portionen: essensplan.portionen })
		.from(essensplan)
		.where(and(eq(essensplan.rezeptId, rezeptId), eq(essensplan.datum, tag), isNotNull(essensplan.portionen)))
		.orderBy(asc(essensplan.position))
		.limit(1);
	return e?.portionen ?? null;
}

/**
 * Dasselbe für ein einzelnes Rezept, ohne Plan: Was fehlt, wenn ich das
 * koche? Für "Auf den Essensplan" mit "Fehlendes gleich auf die Liste"
 * (2026-12-04). Andere geplante Essen zählen hier bewusst nicht mit –
 * die Wochensicht unter "Essen" bleibt der Ort für die Summe.
 */
export async function bedarf_fuer_rezept(rezept_id: string, portionen?: number | null): Promise<Bedarf[]> {
	return gegen_vorrat(await zutaten_von([{ id: rezept_id, portionen }]));
}

/** Die Zutaten dieser Rezepte mit allem, was in ihnen steckt, umgerechnet auf ihre Portionen. */
async function zutaten_von(rezepte: { id: string; portionen?: number | null }[]): Promise<Zutat[]> {
	return (await rezepte_entfalten(rezepte)).flatMap((r) =>
		(r?.zutaten ?? []).map((z) => ({ ...z, name: z.bezeichnung, rezept: r!.titel }))
	);
}

type Zutat = {
	lebensmittelId: string | null;
	name: string;
	menge: number | null;
	einheit: string | null;
	rezept: string;
};

/** Zutaten zusammenzählen und gegen Vorrat und Liste halten. */
async function gegen_vorrat(zutaten: Zutat[]): Promise<Bedarf[]> {
	if (zutaten.length === 0) return [];

	// Zusammenzaehlen, was dasselbe Ding in derselben Einheit ist.
	const gesammelt = new Map<string, Bedarf>();
	for (const z of zutaten) {
		if (!z.lebensmittelId) continue;
		const schluessel = `${z.lebensmittelId}|${einheit_grundform(z.einheit)?.toLowerCase() ?? ''}`;
		const vorhandener = gesammelt.get(schluessel);
		if (vorhandener) {
			// Eine Zutat ohne Menge ("etwas Salz") macht die Summe nicht
			// kaputt: Sie bleibt unbestimmt.
			vorhandener.menge =
				vorhandener.menge === null || z.menge === null ? null : Math.round((vorhandener.menge + z.menge) * 1000) / 1000;
			if (!vorhandener.rezepte.includes(z.rezept)) vorhandener.rezepte.push(z.rezept);
			continue;
		}
		gesammelt.set(schluessel, {
			lebensmittelId: z.lebensmittelId,
			name: z.name,
			menge: z.menge,
			einheit: z.einheit,
			vorhanden: null,
			zustand: 'fehlt',
			stehtAufDerListe: false,
			rezepte: [z.rezept]
		});
	}

	const ids = [...new Set([...gesammelt.values()].map((b) => b.lebensmittelId))];

	const bestand = await db
		.select({
			lebensmittelId: vorrat.lebensmittelId,
			einheit: vorrat.einheit,
			menge: sql<number>`sum(${vorrat.menge})`
		})
		.from(vorrat)
		.where(inArray(vorrat.lebensmittelId, ids))
		.groupBy(vorrat.lebensmittelId, vorrat.einheit);

	const aufDerListe = await db
		.select({ lebensmittelId: einkaufsposten.lebensmittelId })
		.from(einkaufsposten)
		.where(and(inArray(einkaufsposten.lebensmittelId, ids), eq(einkaufsposten.erledigt, false)));

	const listenIds = new Set(aufDerListe.map((p) => p.lebensmittelId));

	for (const b of gesammelt.values()) {
		b.stehtAufDerListe = listenIds.has(b.lebensmittelId);

		// Nur, was wirklich da ist: Eine Zeile mit 0 ist aufgebraucht und
		// zählt nicht als "da, aber in anderer Einheit" (styr-intern #13). So
		// rechnet auch die Rezeptliste (kochbar.ts).
		const zeilen = bestand.filter((v) => v.lebensmittelId === b.lebensmittelId && Number(v.menge) > 0);
		const gleich = zeilen.filter((v) => gleiche_einheit(v.einheit, b.einheit));
		const passend = gleich.length
			? { menge: gleich.reduce((summe, v) => summe + Number(v.menge), 0) }
			: undefined;

		if (passend) {
			b.vorhanden = Number(passend.menge);
			if (b.menge === null) {
				// Gebraucht wird "etwas" – da ist, was da ist.
				b.zustand = b.vorhanden > 0 ? 'da' : 'fehlt';
			} else if (b.vorhanden >= b.menge) {
				b.zustand = 'da';
			} else if (b.vorhanden > 0) {
				b.zustand = 'knapp';
			} else {
				b.zustand = 'fehlt';
			}
		} else if (zeilen.length > 0) {
			// Da ist etwas, aber in einer anderen Einheit: "1 Packung
			// Mehl" gegen "500 g Mehl". Styr rechnet das nicht um – das
			// waere Raten. Also sagt er es und ueberlaesst die
			// Entscheidung dem Menschen.
			b.zustand = 'unklar';
		} else {
			b.zustand = 'fehlt';
		}
	}

	return [...gesammelt.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Was auf die Einkaufsliste gehoert: fehlt oder reicht nicht. */
export const fehlendes = (bedarf: Bedarf[]) =>
	bedarf.filter((b) => (b.zustand === 'fehlt' || b.zustand === 'knapp') && !b.stehtAufDerListe);

/**
 * Was der Knopf „Einkaufen“ am Rezept sagt (2026-12-14): etwas fehlt,
 * alles ist da, oder der Rest steht schon auf der Liste. `offen` heißt:
 * Styr weiß es nicht sicher (andere Einheit, keine Lebensmittel
 * erfasst) und behauptet deshalb nicht „Alles da“.
 */
export type Einkaufsstand = 'fehlt' | 'da' | 'liste' | 'offen';
export function einkaufsstand(bedarf: Bedarf[]): Einkaufsstand {
	if (fehlendes(bedarf).length > 0) return 'fehlt';
	if (bedarf.some((b) => b.zustand === 'fehlt' || b.zustand === 'knapp')) return 'liste';
	return bedarf.length > 0 && bedarf.every((b) => b.zustand === 'da') ? 'da' : 'offen';
}

/**
 * Traegt das Fehlende ein. Was schon offen auf der Liste steht, wird
 * uebersprungen – zweimal Mehl auf dem Zettel ist kein Gewinn.
 */
export async function auf_die_liste(bedarf: Bedarf[], benutzer_id?: string): Promise<number> {
	const offen = fehlendes(bedarf);
	if (offen.length === 0) return 0;

	await db.insert(einkaufsposten).values(
		offen.map((b) => ({
			lebensmittelId: b.lebensmittelId,
			// Bei "knapp" nur die Luecke, nicht die ganze Menge.
			menge:
				b.menge === null
					? null
					: b.zustand === 'knapp' && b.vorhanden !== null
						? Math.round((b.menge - b.vorhanden) * 100) / 100
						: b.menge,
			einheit: b.einheit,
			hinzugefuegtVon: benutzer_id
		}))
	);

	return offen.length;
}

/**
 * Hinweise im Essensplan (styr-intern #86, 2026-12-18): je Eintrag mit Rezept, ob
 * eine Zutat vor dem geplanten Tag abläuft und am Tag nicht mehr genug
 * Gültiges da ist (`ablauf_vor()` in lib/bald.ts). Schlüssel ist die Id
 * des Eintrags; Einträge ohne Hinweis fehlen.
 */
export async function ablauf_hinweise(
	eintraege: { id: string; rezeptId: string | null; datum: string; portionen?: number | null }[],
	jetzt = new Date()
): Promise<Record<string, string>> {
	const mit_rezept = eintraege.filter((e) => e.rezeptId);
	if (mit_rezept.length === 0) return {};
	const [rezepte, packungen] = await Promise.all([
		rezepte_entfalten(mit_rezept.map((e) => ({ id: e.rezeptId!, portionen: e.portionen }))),
		packungen_lesen()
	]);
	const hinweise: Record<string, string> = {};
	for (const [i, e] of mit_rezept.entries()) {
		const eigene = (rezepte[i]?.liste ?? [])
			.filter((z) => z.lebensmittelId)
			.map((z) => ({ lebensmittelId: z.lebensmittelId!, name: z.bezeichnung, menge: z.menge, einheit: z.einheit }));
		const h = ablauf_vor(eigene, e.datum, packungen.mit_datum, packungen.ohne_datum, jetzt);
		if (h) hinweise[e.id] = h;
	}
	return hinweise;
}
