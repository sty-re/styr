import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, vorrat } from '#lib/server/db/schema';
import { abschnitt_rang, abschnitt_von, abschnitte_bilden, braucht_nachschub, zustand_bestimmen } from '#lib/orte';
import { lagerorte_lesen } from '#lib/server/lagerorte';
import { zaehler, zaehler_namen } from '#lib/server/zaehler';
import { heute_als_text, tage_bis } from '#lib/termine';
import { aktion, leeren } from './hilfe';
import { vorrat_anlegen } from './daten';
import { actions as liste, load as liste_laden } from '../src/routes/liste/+page.server';
import { actions as vorrat_aktionen, load as vorrat_laden } from '../src/routes/vorrat/+page.server';

const ohne_cookie = { cookies: { get: () => undefined } } as any;

beforeEach(leeren);

const offen = () =>
	db
		.select({
			id: einkaufsposten.id,
			name: lebensmittel.name,
			menge: einkaufsposten.menge,
			einheit: einkaufsposten.einheit,
			erledigt: einkaufsposten.erledigt
		})
		.from(einkaufsposten)
		.leftJoin(lebensmittel, eq(lebensmittel.id, einkaufsposten.lebensmittelId));

describe('Einkaufsliste', () => {
	it('trägt Mengen und Einheiten ein', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: '2 Liter Milch' });
		await aktion(liste, 'hinzufuegen', { eingabe: 'ein Karton Eier' });
		await aktion(liste, 'hinzufuegen', { eingabe: 'brot' });

		const zeilen = await offen();
		expect(zeilen.find((z) => z.name === 'Milch')).toMatchObject({ menge: 2, einheit: 'l' });
		expect(zeilen.find((z) => z.name === 'Eier')).toMatchObject({ menge: 1, einheit: 'Karton' });
		expect(zeilen.find((z) => z.name === 'Brot')).toMatchObject({ menge: null });
	});

	it('weist leere und zu lange Eingaben ab', async () => {
		expect(await aktion(liste, 'hinzufuegen', { eingabe: '   ' })).toMatchObject({ status: 400 });
		expect(await aktion(liste, 'hinzufuegen', { eingabe: 'x'.repeat(201) })).toMatchObject({
			status: 400
		});
		expect(await offen()).toHaveLength(0);
	});

	it('hakt ab, nimmt zurück und räumt nur Abgehaktes weg', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Milch' });
		await aktion(liste, 'hinzufuegen', { eingabe: 'Brot' });
		const [milch, brot] = await offen().then((z) => [
			z.find((x) => x.name === 'Milch')!,
			z.find((x) => x.name === 'Brot')!
		]);

		await aktion(liste, 'umschalten', { id: milch.id });
		expect((await offen()).find((z) => z.id === milch.id)!.erledigt).toBe(true);

		await aktion(liste, 'umschalten', { id: milch.id });
		expect((await offen()).find((z) => z.id === milch.id)!.erledigt).toBe(false);

		await aktion(liste, 'umschalten', { id: milch.id });
		await aktion(liste, 'aufraeumen');
		const rest = await offen();
		expect(rest.map((z) => z.id)).toEqual([brot.id]);
	});

	it('meldet 404 für einen unbekannten Posten', async () => {
		const r = await aktion(liste, 'umschalten', { id: '00000000-0000-0000-0000-000000000000' });
		expect(r).toMatchObject({ status: 404 });
	});

	it('sortiert Offenes vor Erledigtes und schlägt Bekanntes vor', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Milch' });
		await aktion(liste, 'hinzufuegen', { eingabe: 'Brot' });
		const [erster] = await offen();
		await aktion(liste, 'umschalten', { id: erster.id });

		const seite: any = await liste_laden({} as any);
		const erledigt = seite.posten.map((p: any) => p.erledigt);
		expect(erledigt).toEqual([...erledigt].sort());
		expect(seite.ist_neu).toBe(false);
		expect(seite.bekannte.map((b: any) => b.name)).toEqual(['Brot', 'Milch']);
	});
});

describe('Vorrat', () => {
	it('addiert dasselbe Lebensmittel am selben Ort, statt eine zweite Zeile anzulegen', async () => {
		await vorrat_anlegen();
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '2 Eier', ort: 'kueche' });

		const eier = await db
			.select({ menge: vorrat.menge, ort: vorrat.ort })
			.from(vorrat)
			.innerJoin(lebensmittel, eq(lebensmittel.id, vorrat.lebensmittelId))
			.where(eq(lebensmittel.name, 'Eier'));
		expect(eier).toEqual([{ menge: 12, ort: 'kueche' }]);
	});

	it('Plus und Minus gehen nie unter null', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '2 Joghurt' });
		const [zeile] = await db.select().from(vorrat);

		await aktion(vorrat_aktionen, 'aendern', { id: zeile.id, schritt: '-1' });
		await aktion(vorrat_aktionen, 'aendern', { id: zeile.id, schritt: '-5' });
		const [danach] = await db.select().from(vorrat);
		expect(danach.menge).toBe(0);
	});

	it('legt Zur-Neige-Gehendes auf die Liste – genau einmal und mit der Lücke bis "voll"', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 Packung Butter' });
		const [zeile] = await db.select().from(vorrat);
		await aktion(vorrat_aktionen, 'bearbeiten', { id: zeile.id, mindestmenge: '2', ort: 'kueche' });

		await aktion(vorrat_aktionen, 'auf_die_liste', { id: zeile.id });
		await aktion(vorrat_aktionen, 'auf_die_liste', { id: zeile.id });

		const liste_ = await offen();
		expect(liste_).toHaveLength(1);
		// Ziel = doppelte Mindestmenge (4), da ist 1 → 3 fehlen.
		expect(liste_[0]).toMatchObject({ name: 'Butter', menge: 3, einheit: 'Packung' });

		const seite: any = await vorrat_laden(ohne_cookie);
		expect(seite.bestand[0].stehtAufDerListe).toBe(true);
	});

	describe('Braucht Nachschub (2026-12-13)', () => {
		const in_tagen = (n: number) => heute_als_text(new Date(Date.now() + n * 86_400_000));
		/** Legt eine Zeile an und setzt Mindestmenge und Haltbarkeit. */
		async function zeile(eingabe: string, ort: string, mindestmenge = '', haltbar_bis = '') {
			const vorher = new Set((await db.select({ id: vorrat.id }).from(vorrat)).map((v) => v.id));
			await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe, ort });
			const neu = (await db.select({ id: vorrat.id }).from(vorrat)).find((v) => !vorher.has(v.id))!;
			await aktion(vorrat_aktionen, 'bearbeiten', { id: neu.id, mindestmenge, haltbar_bis, ort });
			return neu.id;
		}
		const alle = (ids: string[]) =>
			vorrat_aktionen.alle_auf_die_liste({
				request: new Request('http://styr.test/', {
					method: 'POST',
					body: new URLSearchParams(ids.map((id) => ['id', id]))
				}),
				params: {},
				locals: {}
			} as any);

		it('zählt jede Sache einmal, mit derselben Regel wie die Seitenleiste', async () => {
			await zeile('1 Packung Butter', 'kueche', '2', in_tagen(1)); // knapp und bald über
			await zeile('6 Eier', 'kueche', '2', in_tagen(2)); // genug, aber bald über
			await zeile('3 Joghurt', 'kueche', '2', in_tagen(6)); // beides in Ordnung
			await zeile('2 Brot', 'kueche'); // ohne Maßstab

			const seite: any = await vorrat_laden(ohne_cookie);
			const namen = seite.bestand
				.filter((b: any) =>
					braucht_nachschub(
						zustand_bestimmen(b.menge, b.mindestmenge).zustand,
						tage_bis(b.haltbarBis ? new Date(b.haltbarBis) : null),
						b.kategorie
					)
				)
				.map((b: any) => b.name);
			expect(namen).toEqual(['Butter', 'Eier']);
			expect((await zaehler()).vorrat).toBe(2);
		});

		it('lässt Süßigkeiten weg, auch wenn sie alle sind oder ablaufen', async () => {
			await zeile('1 Tafel Schokolade', 'kueche', '3', in_tagen(1));
			const kekse = await zeile('1 Packung Kekse', 'kueche');
			await db.update(vorrat).set({ menge: 0 }).where(eq(vorrat.id, kekse));
			expect((await zaehler()).vorrat).toBe(0);
			expect((await zaehler_namen()).vorrat).toEqual([]);
			expect(braucht_nachschub('leer', null, 'suessigkeiten')).toBe(false);
			expect(braucht_nachschub('leer', null, 'vorratsschrank')).toBe(true);

			// Von Hand geht es weiter.
			await aktion(vorrat_aktionen, 'auf_die_liste', { id: kekse });
			expect((await offen()).map((p) => p.name)).toEqual(['Kekse']);
		});

		it('ändert die Kategorie im Blatt, für jeden Ort des Lebensmittels', async () => {
			const kategorie_von = async (id: string) =>
				(
					await db
						.select({ k: lebensmittel.kategorie })
						.from(vorrat)
						.innerJoin(lebensmittel, eq(lebensmittel.id, vorrat.lebensmittelId))
						.where(eq(vorrat.id, id))
				)[0].k;
			const kueche = await zeile('1 Packung Toffifee', 'kueche', '2');
			const hwr = await zeile('1 Packung Toffifee', 'hwr', '2');
			expect(await kategorie_von(kueche)).toBe('sonstiges');
			expect((await zaehler()).vorrat).toBe(2);

			await aktion(vorrat_aktionen, 'bearbeiten', { id: kueche, mindestmenge: '2', ort: 'kueche', kategorie: 'suessigkeiten' });
			expect(await kategorie_von(hwr)).toBe('suessigkeiten');
			expect((await zaehler()).vorrat).toBe(0);

			// Unbekanntes und Fehlendes lassen sie, wie sie ist.
			await aktion(vorrat_aktionen, 'bearbeiten', { id: kueche, ort: 'kueche', kategorie: 'mond' });
			await aktion(vorrat_aktionen, 'bearbeiten', { id: kueche, ort: 'kueche' });
			expect(await kategorie_von(kueche)).toBe('suessigkeiten');
		});

		it('setzt alle auf einmal auf die Liste, ohne Doppelte', async () => {
			const butter = await zeile('1 Packung Butter', 'kueche', '2');
			const eier = await zeile('1 Eier', 'kueche', '3');
			const eier_hwr = await zeile('1 Eier', 'hwr', '3');
			await aktion(vorrat_aktionen, 'auf_die_liste', { id: butter });

			expect(await alle([butter, eier, eier_hwr, eier])).toMatchObject({ eingetragen: 1 });
			expect((await offen()).map((p) => p.name).sort()).toEqual(['Butter', 'Eier']);
			expect(await alle([butter, eier])).toMatchObject({ eingetragen: 0 });
		});

		it('überspringt Gelöschtes und lehnt Unsinn ab', async () => {
			const butter = await zeile('1 Packung Butter', 'kueche', '2');
			const weg = await zeile('1 Eier', 'kueche', '3');
			await aktion(vorrat_aktionen, 'entfernen', { id: weg });
			expect(await alle([weg, butter])).toMatchObject({ eingetragen: 1 });
			expect(await alle(['quatsch'])).toMatchObject({ status: 400 });
			expect(await alle([])).toMatchObject({ status: 400 });
		});

		it('lässt die Menge offen, wenn genug da ist und es nur abläuft', async () => {
			const mehl = await zeile('1000 g Mehl', 'hwr', '500', in_tagen(1));
			await alle([mehl]);
			expect((await offen())[0]).toMatchObject({ name: 'Mehl', menge: null });
		});
	});

	it('stellt Süßigkeiten in einen eigenen Abschnitt, egal an welchem Ort', async () => {
		expect(abschnitt_von('hwr', 'suessigkeiten')).toBe('suessigkeiten');
		expect(abschnitt_von('hwr', 'vorratsschrank')).toBe('hwr');
		expect(abschnitt_von(null, 'vorratsschrank')).toBe('sonstiges');
		const abschnitte = abschnitte_bilden(await lagerorte_lesen());
		expect(abschnitte.map((a) => a.name)).toEqual(['Vorratsraum', 'Küche', 'Tiefkühler', 'Süßigkeiten', 'Sonstiges']);
		expect(abschnitt_rang(abschnitte, 'unbekannt')).toBe(5);
		// Nach dem Eintragen weiß die Seite, welcher Abschnitt aufgehen muss.
		expect(await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 Tüte Lakritz', ort: 'hwr' })).toMatchObject({
			abschnitt: 'suessigkeiten'
		});
		expect(await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 Brot', ort: 'kueche' })).toMatchObject({
			abschnitt: 'kueche'
		});
	});

	it('merkt sich zugeklappte Orte im Cookie, nur bekannte', async () => {
		const seite: any = await vorrat_laden({
			cookies: { get: (n: string) => (n === 'styr_vorrat_zu' ? 'hwr,quatsch,,tiefkuehler,suessigkeiten' : undefined) }
		} as any);
		expect(seite.zu).toEqual(['hwr', 'tiefkuehler', 'suessigkeiten']);
		expect(((await vorrat_laden(ohne_cookie)) as any).zu).toEqual([]);
	});

	it('Bestand ist nach dem Anlegen vollständig und alphabetisch', async () => {
		await vorrat_anlegen();
		const seite: any = await vorrat_laden(ohne_cookie);
		const namen = seite.bestand.map((b: any) => b.name);
		expect(namen).toHaveLength(12);
		expect(namen).toEqual([...namen].sort((a: string, b: string) => a.localeCompare(b, 'de')));
	});

	it('rechnet keine Einheiten zusammen (Milch 1 l + 500 ml)', async () => {
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '1 l Milch', ort: 'kueche' });
		await aktion(vorrat_aktionen, 'hinzufuegen', { eingabe: '500 ml Milch', ort: 'kueche' });
		const zeilen = await db.select({ menge: vorrat.menge, einheit: vorrat.einheit }).from(vorrat);
		// Entweder zwei Zeilen mit eigener Einheit – oder die Menge bleibt
		// zumindest nicht still 1 + 500 = 501 Liter.
		const summe = zeilen.reduce((s, z) => s + z.menge, 0);
		expect(zeilen.length === 2 || summe !== 501).toBe(true);
	});
});
