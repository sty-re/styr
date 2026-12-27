/** Gemeinsames der Tests zu Kassenbons: ein Bon, der Bestand davor und danach, ein Scan an der Station. */
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, produkt, vorrat } from '#lib/server/db/schema';
import type { BonZeile } from '#lib/kassenbon';
import type { bon_abgleichen, Bon } from '#lib/server/kassenbon';
import { scan_verarbeiten, type ScanEingabe } from '#lib/server/station';

export const z = (nr: number, text: string, mehr: Partial<BonZeile> = {}): BonZeile => ({ nr, text, name: null, vorschlag: null, anzahl: 1, gewicht: null, packung: null, ...mehr });

/** Bestand in Styr: Name → [Menge, Einheit]. Ohne Menge kennt Styr das Lebensmittel nur. */
export async function bestand(was: Record<string, [number, string] | null>): Promise<Record<string, string>> {
	const ids: Record<string, string> = {};
	for (const [name, m] of Object.entries(was)) {
		const [l] = await db.insert(lebensmittel).values({ name, standardEinheit: m?.[1] ?? 'Stück' }).returning();
		ids[name] = l.id;
		if (m) await db.insert(vorrat).values({ lebensmittelId: l.id, menge: m[0], einheit: m[1], ort: 'kueche' });
	}
	return ids;
}
export const im_vorrat = async () =>
	Object.fromEntries(
		(await db.select({ name: lebensmittel.name, menge: vorrat.menge, einheit: vorrat.einheit }).from(vorrat).innerJoin(lebensmittel, eq(vorrat.lebensmittelId, lebensmittel.id)).orderBy(asc(lebensmittel.name))).map((v) => [v.name, `${v.menge} ${v.einheit}`])
	);
export const auf_der_liste = async () =>
	(await db.select({ name: lebensmittel.name, erledigt: einkaufsposten.erledigt }).from(einkaufsposten).innerJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id)).orderBy(asc(lebensmittel.name))).map((p) => `${p.erledigt ? '✓' : ''}${p.name}`);

export const lokal = (d: Date) => ({ tag: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, uhrzeit: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
/** Vor einer Stunde an der Kasse. */
export const vorhin = () => new Date(Date.now() - 3_600_000);
export const bon = (zeilen: BonZeile[], mehr: Partial<Bon> = {}): Bon => ({ beleg: 'kvit:1', laden: 'EDEKA', ...lokal(vorhin()), zeilen, ...mehr });
export const kurz = (p: Awaited<ReturnType<typeof bon_abgleichen>>) => p.map((x) => `${x.nr} ${x.stand}${x.sicher ? '' : '?'} ${x.lebensmittel?.name ?? '–'} ${x.menge ?? '–'} ${x.einheit ?? '–'}${x.schon ? ` (schon ${x.schon})` : ''}`);

export const EINKAUF = [
	z(1, 'JA! H-MILCH 3,5%', { name: 'Milch', anzahl: 2, packung: { menge: 1, einheit: 'l' } }),
	z(2, 'G&G SPAGHETTI', { name: 'Nudeln', vorschlag: 'Spaghetti', anzahl: 2, packung: { menge: 500, einheit: 'g' } }),
	z(3, 'BANANEN LOSE', { name: 'Banane', gewicht: 1.2 }),
	z(4, 'KRUSTENBROT', { name: 'Brot' }),
	z(5, 'ROSEN', { name: 'Blumen' })
];

/** Ein Code an der Station: was ein Scan bucht. */
export async function code(lebensmittelId: string, menge: number, einheit: string, gtin = '04001234567893'): Promise<string> {
	await db.insert(produkt).values({ code: gtin, lebensmittelId, menge, einheit });
	return gtin;
}
let scans = 0;
export const scannen = (gtin: string, mehr: Partial<ScanEingabe> = {}) => scan_verarbeiten({ gtin, schluessel: `bon-scan-${++scans}`, richtung: 'ein', ...mehr });

/** Klein und fest: Jeder Same ergibt immer dieselbe Folge. */
export const wuerfel = (same: number) => () => ((same = Math.imul(same ^ (same >>> 15), 2246822519) ^ Math.imul(same ^ (same >>> 13), 3266489917)), ((same ^= same >>> 16) >>> 0) / 4294967296);
