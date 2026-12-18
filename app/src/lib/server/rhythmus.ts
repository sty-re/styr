/**
 * „Bald wieder dran“ (2026-12-04): Was im festen Takt gekauft wird und
 * dessen Takt bald um ist, schlägt die Einkaufsliste unter dem
 * Eingabefeld vor.
 *
 * Grundlage ist `kauf` – eine Zeile je abgehaktem Posten. Gerechnet
 * wird in **Kalendertagen in Berlin**: Zweimal Milch am selben Tag ist
 * ein Einkauf, und „vor 5 Tagen“ soll nicht davon abhängen, um welche
 * Uhrzeit eingekauft wurde.
 *
 * Bewusst einfach und erklärbar, kein Modell:
 * - Rhythmus = Median der letzten sechs Abstände, erst ab drei
 *   Einkaufstagen. Der Median übersteht den einen Urlaub.
 * - Unter zwei Tagen (täglich) oder über 45 Tagen ist es kein Rhythmus,
 *   den eine Liste vorschlagen sollte.
 * - Dran ist es kurz vor Ablauf: einen Tag vorher, bei langen Takten
 *   etwa 15 % vorher.
 * - Ist der letzte Kauf länger her als dreimal der Rhythmus, wird es
 *   wohl nicht mehr gekauft – dann schweigt der Vorschlag.
 */
import { and, eq, gt, inArray } from 'drizzle-orm';
import { db } from './db';
import { einkaufsposten, kauf, lebensmittel } from './db/schema';
import { menge_zeigen } from '#lib/menge';

type Abfrage = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

const TAG = 86_400_000;

/** Kalendertag in Berlin als fortlaufende Zahl. */
export function tag_nummer(d: Date): number {
	const iso = d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
	return Math.round(Date.parse(`${iso}T00:00:00Z`) / TAG);
}

export const MINDEST_EINKAUFSTAGE = 3;

/** Typischer Abstand in Tagen, oder `null`, wenn es (noch) keinen gibt. */
export function rhythmus(tage: number[]): number | null {
	const t = [...new Set(tage)].sort((a, b) => a - b);
	if (t.length < MINDEST_EINKAUFSTAGE) return null;
	const abstaende = t
		.slice(1)
		.map((x, i) => x - t[i])
		.slice(-6)
		.sort((a, b) => a - b);
	const n = abstaende.length;
	const median =
		n % 2 === 1 ? abstaende[(n - 1) / 2] : Math.round((abstaende[n / 2 - 1] + abstaende[n / 2]) / 2);
	if (median < 2 || median > 45) return null;
	return median;
}

/** Ab so vielen Tagen nach dem letzten Kauf ist es dran. */
export const dran_ab = (r: number) => Math.max(1, r - Math.max(1, Math.round(r * 0.15)));

export type Dran = {
	lebensmittelId: string;
	name: string;
	laden: string | null;
	/** Typischer Abstand in Tagen. */
	rhythmus: number;
	/** Tage seit dem letzten Kauf. */
	seit: number;
	/** Was ein Tipp einträgt: mit der Menge vom letzten Mal ("2 l Milch"). */
	eingabe: string;
};

/** Was bald wieder dran ist, das Dringendste zuerst, höchstens acht. */
export async function bald_dran(jetzt = new Date(), q: Abfrage = db): Promise<Dran[]> {
	const seit_wann = new Date(jetzt.getTime() - 400 * TAG);
	const kaeufe = await q
		.select({
			id: kauf.lebensmittelId,
			am: kauf.gekauftAm,
			menge: kauf.menge,
			einheit: kauf.einheit
		})
		.from(kauf)
		.where(gt(kauf.gekauftAm, seit_wann));
	if (kaeufe.length === 0) return [];

	const je = new Map<string, { tage: number[]; letzt: (typeof kaeufe)[number] }>();
	for (const k of kaeufe) {
		const e = je.get(k.id) ?? { tage: [], letzt: k };
		e.tage.push(tag_nummer(k.am));
		if (k.am >= e.letzt.am) e.letzt = k;
		je.set(k.id, e);
	}

	const heute = tag_nummer(jetzt);
	const kandidaten: Omit<Dran, 'name' | 'laden' | 'eingabe'>[] = [];
	for (const [id, { tage }] of je) {
		const r = rhythmus(tage);
		if (r === null) continue;
		const seit = heute - Math.max(...tage);
		if (seit < dran_ab(r) || seit > 3 * r) continue;
		kandidaten.push({ lebensmittelId: id, rhythmus: r, seit });
	}
	if (kandidaten.length === 0) return [];

	const ids = kandidaten.map((k) => k.lebensmittelId);
	const offen = new Set(
		(
			await q
				.select({ id: einkaufsposten.lebensmittelId })
				.from(einkaufsposten)
				.where(and(eq(einkaufsposten.erledigt, false), inArray(einkaufsposten.lebensmittelId, ids)))
		).map((z) => z.id)
	);
	const infos = new Map(
		(
			await q
				.select({
					id: lebensmittel.id,
					name: lebensmittel.name,
					laden: lebensmittel.laden,
					pause: lebensmittel.vorschlagPauseBis
				})
				.from(lebensmittel)
				.where(inArray(lebensmittel.id, ids))
		).map((l) => [l.id, l])
	);

	return kandidaten
		.filter((k) => !offen.has(k.lebensmittelId))
		.filter((k) => {
			const pause = infos.get(k.lebensmittelId)?.pause;
			return !pause || pause <= jetzt;
		})
		.sort((a, b) => b.seit / b.rhythmus - a.seit / a.rhythmus)
		.slice(0, 8)
		.map((k) => {
			const info = infos.get(k.lebensmittelId)!;
			const letzt = je.get(k.lebensmittelId)!.letzt;
			const menge = letzt.menge === null ? '' : menge_zeigen(letzt.menge, letzt.einheit);
			return {
				...k,
				name: info.name,
				laden: info.laden,
				eingabe: menge ? `${menge} ${info.name}` : info.name
			};
		});
}

/**
 * „Diesmal nicht“: für einen Takt nicht mehr vorschlagen. Danach kommt
 * der Vorschlag wieder, falls inzwischen nicht gekauft wurde.
 */
export async function vorschlag_pausieren(lebensmittelId: string, jetzt = new Date(), q: Abfrage = db) {
	const tage = (
		await q.select({ am: kauf.gekauftAm }).from(kauf).where(eq(kauf.lebensmittelId, lebensmittelId))
	).map((k) => tag_nummer(k.am));
	const r = rhythmus(tage) ?? 7;
	await q
		.update(lebensmittel)
		.set({ vorschlagPauseBis: new Date(jetzt.getTime() + r * TAG) })
		.where(eq(lebensmittel.id, lebensmittelId));
}
