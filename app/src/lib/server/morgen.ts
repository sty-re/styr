/**
 * Morgenmitteilung (2026-12-04, Paket C, Muster aus der Erinnerung der
 * Torterei; seit 2026-12-06 aufs Essen umgebaut).
 *
 * Bis 2026-12-06 meldete sie fällige Aufgaben, und die Zahl am
 * App-Symbol zählte sie. Mit den Aufgaben ging beides; entschieden wurde,
 * die Mitteilung aufs Essen umzubauen, statt sie zu streichen.
 *
 * Sie ist je Person und aus, bis man sie selbst einschaltet
 * (Einstellungen › Mitteilungen). Grundsatz aus lib/server/push.ts gilt
 * weiter: Eine App, die ständig klingelt, schaltet man ab. Deshalb:
 *
 * - **Höchstens eine Mitteilung am Morgen**, zur selbst gewählten
 *   Viertelstunde, und nur, wenn heute ein Essen geplant ist. Sie sagt,
 *   was es gibt und was dafür noch fehlt – dieselbe Rechnung wie die
 *   Kachel unter Heute (`bedarf_fuer`).
 * - Ist nichts geplant, kommt nichts. Ein leerer Tag ist kein Anlass.
 * - **Außer etwas läuft heute oder morgen ab** (styr-intern #86, entschieden am
 *   2026-12-18): Das ist ein eigener Anlass, aber keine zweite
 *   Mitteilung. Mit Essen steht es als Zeile „Bald verbrauchen: Lauch
 *   (heute), Quark (morgen)“ darunter, ohne Essen ist es der Titel. Es
 *   zählen Verbrauchsdaten und von Hand eingetragene Daten, nicht das MHD
 *   aus dem Code (`morgen_bald()` in lib/bald.ts).
 *
 * Ein Zeitgeber schaut jede Minute nach. Läuft der Container zur
 * Uhrzeit nicht, kommt die Meldung beim nächsten Blick bis Mitternacht
 * nach. Den Tag vermerkt ein bedingtes UPDATE **vor** dem Versand:
 * Laufen kurz zwei Zeitgeber (Neustart), schickt nur einer.
 */
import { and, asc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from './db';
import { benutzer, essensplan, rezept } from './db/schema';
import { aufzaehlen } from '#lib/aufzaehlen';
import { bedarf_fuer } from './essensplan';
import { an_benutzer, push_bereit, type Mitteilung } from './push';
import { als_jetzt, morgen_bald } from '#lib/bald';
import { packungen_lesen } from './bald';

/** Viertelstunden von 5:00 bis 11:00 – morgens eben. */
export const MORGENZEITEN = Array.from({ length: (11 - 5) * 4 + 1 }, (_, i) => {
	const min = 5 * 60 + i * 15;
	return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
});

/** "07:05" in Berlin, unabhängig von der Zeitzone des Prozesses. */
export function uhrzeit_berlin(jetzt: Date): string {
	return new Intl.DateTimeFormat('de-DE', {
		timeZone: 'Europe/Berlin',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).format(jetzt);
}

/** "2026-12-04" in Berlin. */
export function tag_berlin(jetzt: Date): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(jetzt);
}

/** Was heute auf dem Essensplan steht, Rezeptname oder freier Text. */
export async function essen_am(tag: string): Promise<string[]> {
	const zeilen = await db
		.select({ titel: rezept.titel, freitext: essensplan.freitext })
		.from(essensplan)
		.leftJoin(rezept, eq(rezept.id, essensplan.rezeptId))
		.where(eq(essensplan.datum, tag))
		.orderBy(asc(essensplan.position), asc(essensplan.angelegtAm));
	return zeilen.map((z) => z.titel ?? z.freitext ?? '').filter(Boolean);
}

/** Was für das Essen von heute fehlt, und ob es schon auf der Liste steht. */
export type Fehlt = { name: string; aufDerListe: boolean };

/** Was heute und morgen abläuft (styr-intern #86), Namen. */
export type Bald = { heute: string[]; morgen: string[] };

/** „Lauch (heute), Quark (morgen)“, höchstens drei Namen. */
function bald_zeile(b: Bald): string {
	const alle = [...b.heute.map((n) => `${n} (heute)`), ...b.morgen.map((n) => `${n} (morgen)`)];
	return aufzaehlen(alle, 3);
}

/**
 * "Heute: Linsen-Dal" / "Es fehlt noch: Kokosmilch". `bekannt` sagt, ob
 * das Essen Zutaten hat, die Styr kennt – nur dann darf es "Alles da"
 * heißen. Ohne Essen nur, wenn heute oder morgen etwas abläuft (styr-intern #86):
 * "Heute verbrauchen: Lauch" / "Morgen: Quark".
 */
export function mitteilung_bauen(essen: string[], fehlt: Fehlt[], bekannt: boolean, bald: Bald = { heute: [], morgen: [] }): Mitteilung | null {
	const etwas_bald = bald.heute.length + bald.morgen.length > 0;
	if (essen.length === 0) {
		if (!etwas_bald) return null;
		const [titel, text] =
			bald.heute.length > 0
				? [`Heute verbrauchen: ${aufzaehlen(bald.heute, 3)}`, bald.morgen.length > 0 ? `Morgen: ${aufzaehlen(bald.morgen, 3)}` : undefined]
				: [`Morgen verbrauchen: ${aufzaehlen(bald.morgen, 3)}`, undefined];
		return { titel, text, pfad: '/vorrat', marke: 'styr-morgen' };
	}

	const offen = fehlt.filter((f) => !f.aufDerListe).map((f) => f.name);
	let text: string | undefined;
	if (offen.length > 0) {
		text = `Es fehlt noch: ${aufzaehlen(offen, 3)}`;
	} else if (fehlt.length > 0) {
		text = 'Was fehlt, steht auf der Liste.';
	} else if (bekannt) {
		text = 'Alles da.';
	}
	if (etwas_bald) text = [text, `Bald verbrauchen: ${bald_zeile(bald)}`].filter(Boolean).join('\n');

	return { titel: `Heute: ${essen.join(' · ')}`, text, pfad: '/heute', marke: 'styr-morgen' };
}

/** Die Mitteilung für einen Tag, aus Essensplan und Vorrat. */
async function heutige_mitteilung(tag: string): Promise<Mitteilung | null> {
	const essen = await essen_am(tag);
	const bald = morgen_bald((await packungen_lesen()).mit_datum, als_jetzt(tag));
	if (essen.length === 0) return mitteilung_bauen(essen, [], false, bald);
	const bedarf = await bedarf_fuer([tag]);
	return mitteilung_bauen(
		essen,
		bedarf
			.filter((b) => b.zustand === 'fehlt' || b.zustand === 'knapp')
			.map((b) => ({ name: b.name, aufDerListe: b.stehtAufDerListe })),
		bedarf.some((b) => b.zustand !== 'unklar'),
		bald
	);
}

/**
 * Ein Blick des Zeitgebers. Gibt zurück, wer bedient wurde – für Tests
 * und das Log.
 */
export async function morgen_pruefen(
	jetzt = new Date(),
	senden: (benutzer_id: string, m: Mitteilung) => Promise<number> = an_benutzer
): Promise<{ benutzer: string; zugestellt: number }[]> {
	const tag = tag_berlin(jetzt);
	const uhr = uhrzeit_berlin(jetzt);

	const kandidaten = await db
		.select()
		.from(benutzer)
		.where(
			and(
				eq(benutzer.meldenMorgens, true),
				isNull(benutzer.entferntAm),
				sql`${benutzer.morgensUm} <= ${uhr}`,
				or(isNull(benutzer.morgensGesendetFuer), ne(benutzer.morgensGesendetFuer, tag))
			)
		);

	const ergebnis: { benutzer: string; zugestellt: number }[] = [];
	for (const b of kandidaten) {
		// Erst vermerken, dann senden: Wer den Vermerk nicht bekommt, sendet nicht.
		const vermerkt = await db
			.update(benutzer)
			.set({ morgensGesendetFuer: tag })
			.where(
				and(
					eq(benutzer.id, b.id),
					or(isNull(benutzer.morgensGesendetFuer), ne(benutzer.morgensGesendetFuer, tag))
				)
			)
			.returning({ id: benutzer.id });
		if (vermerkt.length === 0) continue;

		const m = await heutige_mitteilung(tag);
		if (!m) continue;
		const zugestellt = await senden(b.id, m);
		console.log(`[morgen] ${b.benutzername}: ${m.titel}, an ${zugestellt} Gerät(e).`);
		ergebnis.push({ benutzer: b.benutzername, zugestellt });
	}
	return ergebnis;
}

let zeitgeber: ReturnType<typeof setInterval> | undefined;

/** Startet den Zeitgeber einmal je Prozess (hooks.server.ts, `init`). */
export function morgen_starten(): void {
	if (zeitgeber || !push_bereit()) return;
	const blick = () => void morgen_pruefen().catch((e) => console.error('[morgen]', e));
	zeitgeber = setInterval(blick, 60_000);
	zeitgeber.unref?.();
	blick();
}

/** Stoppt den Morgen-Zeitgeber sauber beim Herunterfahren. */
export function morgen_stoppen(): void {
	if (!zeitgeber) return;
	clearInterval(zeitgeber);
	zeitgeber = undefined;
}
