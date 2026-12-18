/**
 * Zahlen in der Seitenleiste (2026-12-05).
 *
 * sidebars.md: Eine Seitenleiste darf zu jedem Eintrag eine Zahl zeigen,
 * wie Mail die ungelesenen. Gezählt wird nur, was eine Handlung
 * verlangt – nie „wie viele Rezepte es gibt“:
 *
 * - Liste: was noch zu kaufen ist,
 * - Vorrat: was knapp, alle oder in zwei Tagen über ist (dieselbe Regel
 *   wie die Unterzeile der Vorratsseite, `braucht_nachschub()`), dazu jeder Code, der im
 *   Eingang der Scanstation auf das Zuordnen wartet (2026-12-06, styr-intern #71),
 *
 * Null wird nicht gezeigt. Die Tab-Leiste am iPhone zeigt keine Zahlen:
 * Dort wären es rote Plaketten, und die stehen für Mitteilungen.
 */
import { asc, count, countDistinct, desc, eq } from 'drizzle-orm';
import { db } from './db';
import { einkaufsposten, lebensmittel, scanEingang, vorrat } from './db/schema';
import { braucht_nachschub, zustand_bestimmen } from '#lib/orte';
import { kategorie_rang } from '#lib/kategorien';
import { tage_bis } from '#lib/termine';

export type Zaehler = {
	liste: number;
	vorrat: number;
	/** Davon im Vorrat: Codes, die im Eingang warten (für die Kacheln unter Heute). */
	eingang: number;
};

export async function zaehler(): Promise<Zaehler> {
	const [[liste], bestand, [eingang]] = await Promise.all([
		db.select({ n: count() }).from(einkaufsposten).where(eq(einkaufsposten.erledigt, false)),
		db
			.select({
				menge: vorrat.menge,
				mindestmenge: vorrat.mindestmenge,
				haltbarBis: vorrat.haltbarBis,
				kategorie: lebensmittel.kategorie
			})
			.from(vorrat)
			.innerJoin(lebensmittel, eq(lebensmittel.id, vorrat.lebensmittelId)),
		db.select({ n: countDistinct(scanEingang.produktId) }).from(scanEingang)
	]);
	const vorrat_n = bestand.reduce((n, b) => {
		const { zustand } = zustand_bestimmen(b.menge, b.mindestmenge);
		return n + (braucht_nachschub(zustand, tage_bis(b.haltbarBis), b.kategorie) ? 1 : 0);
	}, 0);
	return {
		liste: liste?.n ?? 0,
		vorrat: vorrat_n + (eingang?.n ?? 0),
		eingang: eingang?.n ?? 0
	};
}

/**
 * Die Namen zu den beiden Zahlen, für die Kacheln unter Heute
 * (2026-12-13): „10 Sachen auf der Liste“ sagt, wie viel, die Namen
 * sagen, was. Dieselben Regeln wie in `zaehler()`, dieselbe Reihenfolge
 * wie auf der Seite dahinter. Jeder Name nur einmal, auch wenn er an
 * zwei Orten knapp ist.
 */
export async function zaehler_namen(): Promise<{ liste: string[]; vorrat: string[] }> {
	const [posten, bestand] = await Promise.all([
		db
			.select({ name: lebensmittel.name, freitext: einkaufsposten.freitext, kategorie: lebensmittel.kategorie })
			.from(einkaufsposten)
			.leftJoin(lebensmittel, eq(lebensmittel.id, einkaufsposten.lebensmittelId))
			.where(eq(einkaufsposten.erledigt, false))
			.orderBy(desc(einkaufsposten.hinzugefuegtAm)),
		db
			.select({
				name: lebensmittel.name,
				kategorie: lebensmittel.kategorie,
				menge: vorrat.menge,
				mindestmenge: vorrat.mindestmenge,
				haltbarBis: vorrat.haltbarBis
			})
			.from(vorrat)
			.innerJoin(lebensmittel, eq(lebensmittel.id, vorrat.lebensmittelId))
			.orderBy(asc(lebensmittel.name))
	]);
	const rang = (p: (typeof posten)[number]) => kategorie_rang(p.kategorie ?? 'sonstiges');
	const knapp = bestand
		.map((b) => ({ ...b, zustand: zustand_bestimmen(b.menge, b.mindestmenge).zustand }))
		.filter((b) => braucht_nachschub(b.zustand, tage_bis(b.haltbarBis), b.kategorie));
	return {
		liste: [
			...new Set(posten.sort((a, b) => rang(a) - rang(b)).map((p) => p.name ?? p.freitext ?? 'Ohne Namen'))
		],
		// Zuerst, was alle ist, wie in „Braucht Nachschub“.
		vorrat: [
			...new Set([...knapp.filter((b) => b.zustand === 'leer'), ...knapp].map((b) => b.name))
		]
	};
}
