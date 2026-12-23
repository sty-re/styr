/**
 * „ID oder Name“: Wer im Terminal tippt oder einem Assistenten etwas
 * zuruft, kennt keine UUIDs. Ein genauer Name (Groß und klein egal)
 * reicht, solange er eindeutig ist; sonst nennt der Fehler die IDs.
 */
import { eq, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import { benutzer, einkaufsposten, lebensmittel, rezept, station, vorrat, waage } from '../db/schema';
import { Fachfehler } from '../fehler';
import { lagerorte_lesen } from '../lagerorte';
import { menge_zeigen } from '#lib/menge';
import { ist_uuid } from '#lib/uuid';
import { text } from './felder';

type Treffer = { id: string; name: string; zusatz?: string };

function einer(was: string, kennung: string, treffer: Treffer[]): string {
	if (treffer.length === 1) return treffer[0].id;
	if (treffer.length === 0) throw new Fachfehler(`${was} „${kennung}“ gibt es nicht.`, 404);
	const wahl = treffer.slice(0, 20).map(({ id, name, zusatz }) => ({ id, name, ...(zusatz ? { zusatz } : {}) }));
	throw new Fachfehler(
		`„${kennung}“ ist nicht eindeutig. Bitte eine ID angeben: ${wahl.map((t) => `${t.id} (${t.zusatz ?? t.name})`).join(', ')}.`,
		409,
		{ auswahl: wahl }
	);
}

const gleich = (spalte: SQL | typeof lebensmittel.name, k: string) => sql`lower(${spalte}) = ${k.trim().toLowerCase()}`;

export const kennung = (was: string) => text(`${was}: ID oder genauer Name`, { hoechstens: 200 });

export async function posten_id(k: string): Promise<string> {
	if (ist_uuid(k)) return k;
	const name = sql`coalesce(${lebensmittel.name}, ${einkaufsposten.freitext})`;
	const alle = await db
		.select({
			id: einkaufsposten.id,
			name: sql<string>`${name}`,
			erledigt: einkaufsposten.erledigt,
			menge: einkaufsposten.menge,
			einheit: einkaufsposten.einheit
		})
		.from(einkaufsposten)
		.leftJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
		.where(gleich(name, k));
	// Offene gehen vor: „Milch abhaken“ meint nicht die, die schon im Wagen liegt.
	const offen = alle.filter((p) => !p.erledigt);
	return einer(
		'Den Posten',
		k,
		(offen.length > 0 ? offen : alle).map((p) => ({ id: p.id, name: p.name, zusatz: menge_zeigen(p.menge, p.einheit) || undefined }))
	);
}

export async function lebensmittel_id(k: string): Promise<string> {
	if (ist_uuid(k)) return k;
	return einer(
		'Das Lebensmittel',
		k,
		await db.select({ id: lebensmittel.id, name: lebensmittel.name }).from(lebensmittel).where(gleich(lebensmittel.name, k))
	);
}

export async function rezept_id(k: string): Promise<string> {
	if (ist_uuid(k)) return k;
	return einer('Das Rezept', k, await db.select({ id: rezept.id, name: rezept.titel }).from(rezept).where(gleich(sql`${rezept.titel}`, k)));
}

export async function vorrat_id(k: string): Promise<string> {
	if (ist_uuid(k)) return k;
	const orte = await lagerorte_lesen();
	const alle = await db
		.select({ id: vorrat.id, name: lebensmittel.name, menge: vorrat.menge, einheit: vorrat.einheit, ort: vorrat.ort })
		.from(vorrat)
		.innerJoin(lebensmittel, eq(vorrat.lebensmittelId, lebensmittel.id))
		.where(gleich(lebensmittel.name, k));
	return einer(
		'Im Vorrat',
		k,
		alle.map((v) => ({
			id: v.id,
			name: v.name,
			zusatz: `${menge_zeigen(v.menge, v.einheit)}, ${orte.find((o) => o.schluessel === v.ort)?.name ?? 'ohne Ort'}`
		}))
	);
}

export async function person_id(k: string): Promise<string> {
	if (ist_uuid(k)) return k;
	return einer(
		'Die Person',
		k,
		await db
			.select({ id: benutzer.id, name: benutzer.anzeigename, zusatz: benutzer.benutzername })
			.from(benutzer)
			.where(or(gleich(sql`${benutzer.anzeigename}`, k), gleich(sql`${benutzer.benutzername}`, k)))
	);
}

export async function station_id(k: string): Promise<string> {
	if (ist_uuid(k)) return k;
	return einer(
		'Die Station',
		k,
		await db.select({ id: station.id, name: station.name }).from(station).where(gleich(sql`${station.name}`, k))
	);
}

export async function waage_id(k: string): Promise<string> {
	if (ist_uuid(k)) return k;
	return einer('Die Waage', k, await db.select({ id: waage.id, name: waage.name }).from(waage).where(gleich(sql`${waage.name}`, k)));
}

/** Lagerort: Schlüssel oder Name. */
export async function ort_schluessel(k: string): Promise<string> {
	const orte = await lagerorte_lesen();
	const t = k.trim().toLowerCase();
	const o = orte.find((x) => x.schluessel === t) ?? orte.find((x) => x.name.toLowerCase() === t);
	if (!o) throw new Fachfehler(`Den Lagerort „${k}“ gibt es nicht. Bekannt: ${orte.map((x) => x.name).join(', ')}.`, 404);
	return o.schluessel;
}
