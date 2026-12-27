/**
 * Kassenbons vom Schrank aus gedacht (lib/server/bon_zeilen.ts): gewürfelte
 * Wochen, in denen Leute einkaufen und einräumen, wie es eben kommt, mit dem
 * Bon, an der Station, über die Liste oder von Hand, gleich, am nächsten Morgen
 * oder halb und halb. Ist ein Einkauf erledigt, steht in Styr, was im Schrank
 * steht.
 *
 * Mehr Wochen: `WUERFE=300 WURF_AB=1000 npx vitest run tests/kassenbon_wochen.test.ts`
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, kauf, vorrat } from '#lib/server/db/schema';
import { einraeumen as liste_einraeumen } from '#lib/server/einraeumen';
import { bon_einraeumen, bon_merken, bon_zuruecknehmen } from '#lib/server/kassenbon';
import { posten_eintragen_mit_id, posten_umschalten } from '#lib/server/liste';
import { buchen, zuruecknehmen } from '#lib/server/vorrat';
import { leeren } from './hilfe';
import { bestand, bon, code, lokal, scannen, wuerfel, z } from './kassenbon_hilfe';

beforeEach(leeren);
afterEach(() => void vi.useRealTimers());

const STUNDE = 3_600_000;
const MORGENS = ['morgens', 'abends_und_morgens'];
const wochen = Array.from({ length: Number(process.env.WUERFE ?? 12) }, (_, i) => i + 1 + Number(process.env.WURF_AB ?? 0));

it.each(wochen)('Woche %i: In Styr steht, was im Schrank steht', async (same) => {
	const w = wuerfel(same * 32452843);
	const zwischen = (a: number, b: number) => a + w() * Math.max(0, b - a);
	const oft = (anteil: number) => w() < anteil;
	const aus = <T>(l: T[]): T => l[Math.floor(w() * l.length)];

	vi.useFakeTimers({ now: new Date('2026-11-02T06:00:00'), toFake: ['Date'] });
	const { Milch } = await bestand({ Milch: [0, 'l'] });
	const gtin = await code(Milch, 1, 'l');
	const in_styr = async () => (await db.select().from(vorrat).where(eq(vorrat.lebensmittelId, Milch)))[0].menge;
	const von_hand = async (menge: number) => buchen({ vorratId: (await db.select().from(vorrat))[0].id, menge, quelle: 'hand', zeitpunkt: new Date() });
	const milch = (nr: number, text: string, l: number) => z(nr, text, { name: 'Milch', anzahl: l, packung: { menge: 1, einheit: 'l' } });
	// Eine Sorte ist schon bestätigt, die anderen kennt Styr noch nicht.
	await bon_merken(bon([milch(1, 'MILCH', 1)], { beleg: 'kvit:0' }), 1, { lebensmittel: 'Milch', menge: '1 l' });

	/** Sechs Einkäufe, manchmal zwei an einem Tag. Der nächste beginnt erst, wenn vom Morgen nichts mehr im Flur steht. */
	const einkaeufe: { kasse: number; wie: string; erste: number; neue: number }[] = [];
	for (let ab = new Date('2026-11-03T08:00:00').getTime(); einkaeufe.length < 6; ) {
		const tag = new Date(ab + aus([0, 0, 1, 1, 2, 3]) * 24 * STUNDE);
		tag.setHours(8 + Math.floor(w() * 12), Math.floor(w() * 60), 0, 0);
		if (tag.getTime() < ab) continue;
		const [erste, neue] = [1 + Math.floor(w() * 4), Math.floor(w() * 3)];
		// Über Nacht liegen bleibt, was am Nachmittag oder Abend kam, manches bis zum nächsten Nachmittag.
		const wie = aus(['niemand', 'station', 'teils', 'liste', 'hand', ...(neue ? ['rest_von_hand', 'rest_von_hand'] : []), ...(tag.getHours() >= 12 ? [...MORGENS, ...MORGENS] : []), ...(tag.getHours() >= 15 ? ['nachmittags'] : [])]);
		einkaeufe.push({ kasse: tag.getTime(), wie, erste, neue });
		ab = MORGENS.includes(wie) ? new Date(tag).setHours(36, 0, 0, 0) : tag.getTime() + (wie === 'nachmittags' ? 25 : 6.5) * STUNDE;
	}

	let schrank = 0;
	const tagebuch: string[] = [];
	const plan: { am: number; was: string; tun: () => Promise<unknown> }[] = [];
	const erledigt: { von: number; bis: number }[] = [];
	const alles_erledigt = (am: number) => erledigt.every((x) => x.von > am || x.bis <= am);

	for (const [n, { kasse, wie, erste, neue }] of einkaeufe.entries()) {
		const i = n + 1;
		const menge = erste + neue;
		const davor = einkaeufe[n - 1]?.kasse ?? kasse - 24 * STUNDE;
		/** So viele Stunden, bis wieder jemand einkauft. */
		const zeit = ((einkaeufe[i]?.kasse ?? kasse + 72 * STUNDE) - kasse) / STUNDE - 1;
		const eigene: typeof plan = [];
		const um = (stunden: number, was: string, tun: () => Promise<unknown>) => eigene.push({ am: kasse + stunden * STUNDE, was: `${was} (Einkauf ${i})`, tun });

		// Ohne Bon nur, wenn der vorige Einkauf ganz erledigt ist: Sonst weiß niemand, was wozu gehört.
		const mit_bon = !['station', 'morgens', 'nachmittags', 'liste', 'hand'].includes(wie) || !alles_erledigt(kasse) || oft(0.8);
		const bon_um = oft(0.6) ? zwischen(0.6, 4) : zwischen(5, 60);
		// Kassenuhren gehen ein paar Minuten falsch.
		const an_der_kasse = lokal(new Date(kasse + zwischen(-5, 5) * 60_000));
		const b = bon([milch(1, 'MILCH', erste), ...(neue ? [milch(2, `MILCH SORTE ${i}`, neue)] : [])], { beleg: `kvit:${i}`, ...an_der_kasse });

		// Von Hand räumt niemand aus dem Wagen, dort bliebe es liegen. Ohne Bon muss es auf der Liste gestanden haben, sonst sieht es aus wie der Einkauf vom Vortag.
		// Und was erst am nächsten Nachmittag kommt, sieht ohne Liste aus wie ein neuer.
		const liste = ['liste', 'nachmittags'].includes(wie) || (!mit_bon && wie !== 'hand') ? 'abgehakt' : ['hand', 'rest_von_hand'].includes(wie) ? 'nichts' : aus(['nichts', 'abgehakt', ...(bon_um < zeit ? ['offen'] : [])]);
		if (liste !== 'nichts') {
			const was = wie !== 'liste' && oft(0.3) ? 'Milch' : `${menge} l Milch`;
			let posten = '';
			um(-zwischen(0.6, (kasse - davor) / STUNDE - 2), `„${was}“ auf die Liste`, async () => {
				posten = (await posten_eintragen_mit_id(was, undefined))!.id;
				await db.update(einkaufsposten).set({ hinzugefuegtAm: new Date() }).where(eq(einkaufsposten.id, posten));
			});
			if (liste === 'abgehakt')
				um(oft(0.7) ? -zwischen(0.05, 0.5) : zwischen(0.1, 0.4), 'abgehakt', async () => {
					await posten_umschalten(posten, null, true);
					await db.update(kauf).set({ gekauftAm: new Date() }).where(eq(kauf.postenId, posten));
				});
		}

		const geraet = oft(0.8) ? 'station' : 'kamera';
		const scans = (ab: number, wie_viele: number) => {
			const packungen: number[] = oft(0.5) ? Array(wie_viele).fill(1) : [wie_viele];
			packungen.forEach((l, x) => um(ab + x / 60, `Scan ${l}`, () => scannen(gtin, { faktor: l, geraet })));
			if (oft(0.2)) um(ab + 0.4, 'Scan zu viel, gleich zurück', async () => zuruecknehmen(((await scannen(gtin, { geraet })) as { buchung: { id: string } }).buchung.id));
		};
		const abends = () => zwischen(0.5, 5);
		const morgens = () => (new Date(kasse).setHours(24 + 6, 0, 0, 0) - kasse) / STUNDE + zwischen(0, 5.4);
		if (wie === 'station') scans(abends(), menge);
		if (wie === 'teils') scans(abends(), 1 + Math.floor(w() * menge));
		if (wie === 'morgens') scans(morgens(), menge);
		if (wie === 'nachmittags') scans(zwischen((new Date(kasse).setHours(36, 30, 0, 0) - kasse) / STUNDE, 23), menge);
		if (wie === 'abends_und_morgens') {
			const erst = Math.floor(w() * menge);
			if (erst) scans(Math.min(abends(), (new Date(kasse).setHours(23, 0, 0, 0) - kasse) / STUNDE), erst);
			scans(morgens(), menge - erst);
		}
		// Ehe der nächste Einkauf im Wagen liegt, sonst räumte sie den gleich mit ein.
		if (wie === 'liste') um(zwischen(0.5, zeit), 'Liste eingeräumt', () => liste_einraeumen(undefined));
		const hand_um = abends();
		if (wie === 'hand') um(hand_um, `von Hand ${menge}`, () => von_hand(menge));

		const einraeumen = () => bon_einraeumen(b);
		if (wie === 'rest_von_hand') {
			um(0.3, 'Bestätigtes von selbst', () => bon_einraeumen(b, { nur_sichere: true }));
			um(hand_um, `von Hand ${neue}`, () => von_hand(neue));
			um(zwischen(6, 40), 'den Rest vom Bon', einraeumen);
		} else if (mit_bon) {
			um(wie === 'hand' ? Math.max(bon_um, hand_um + 0.1) : bon_um, 'Bon', async () => {
				await einraeumen();
				if (oft(0.7)) return;
				tagebuch.push('  zurück und noch einmal');
				await bon_zuruecknehmen(b.beleg);
				await einraeumen();
			});
		}
		plan.push({ am: kasse, was: `gekauft: ${menge} l, ${wie}, Liste ${liste}`, tun: async () => (schrank += menge) }, ...eigene);
		erledigt.push({ von: kasse, bis: Math.max(kasse, ...eigene.map((e) => e.am)) });
	}
	const ende = einkaeufe[5].kasse + 60 * STUNDE;
	for (let i = 0; i < 14; i++) {
		const am = zwischen(einkaeufe[0].kasse, ende);
		// Getrunken, und ab und zu bringt jemand etwas mit, aber nicht gerade, während jemand an der Kasse steht.
		const n = i < 12 ? -1 : 1;
		if (n > 0 && einkaeufe.some((e) => e.kasse > am && e.kasse - am < STUNDE)) continue;
		plan.push({
			am,
			was: n < 0 ? 'getrunken' : 'geschenkt, von Hand 1',
			tun: async () => {
				if (n < 0 ? (await in_styr()) < 1 || schrank < 1 : !alles_erledigt(am)) return;
				if (n > 0) await von_hand(1);
				else await buchen({ vorratId: (await db.select().from(vorrat))[0].id, menge: -1, quelle: 'station', zeitpunkt: new Date() });
				schrank += n;
			}
		});
	}

	for (const e of plan.sort((x, y) => x.am - y.am)) {
		vi.setSystemTime(e.am);
		await e.tun();
		tagebuch.push(`${new Date(e.am).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} ${e.was} → Styr ${await in_styr()}, Schrank ${schrank}`);
		if (alles_erledigt(e.am)) expect(await in_styr(), tagebuch.join('\n')).toBe(schrank);
	}
});
