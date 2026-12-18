/**
 * Morgenmitteilung und Kalender-Abo (Paket C, 2026-12-04). Seit
 * 2026-12-06 meldet der Morgen das Essen statt fälliger Aufgaben.
 *
 * Zeiten sind feste Augenblicke; der Berliner Tag ergibt sich daraus
 * (lib/server/morgen.ts). 2026-12-04 ist ein Freitag, MEZ = UTC+1.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, einkaufsposten, essensplan, lebensmittel, rezept, rezeptZutat, vorrat } from '#lib/server/db/schema';
import type { Mitteilung } from '#lib/server/push';
import { MORGENZEITEN, mitteilung_bauen, morgen_pruefen } from '#lib/server/morgen';
import {
	abo_beenden,
	abo_datei_gilt,
	abo_einrichten,
	abo_erneuern,
	abo_termine,
	ics_bauen,
	ics_falten
} from '#lib/server/kalender_abo';
import { actions as mitteilungen } from '../src/routes/einstellungen/mitteilungen/+page.server';
import { GET as abo_abrufen } from '../src/routes/kalender/abo/[datei]/+server';
import { leeren } from './hilfe';

beforeEach(leeren);

/** Berliner Uhrzeit am 2026-12-04 als Augenblick. */
const um = (hhmm: string, tag = '2026-12-04') => new Date(`${tag}T${hhmm}:00+01:00`);

async function person(name: string, einstellungen: Partial<typeof benutzer.$inferInsert> = {}) {
	const [b] = await db
		.insert(benutzer)
		.values({ oidcSub: `sub-${name}`, benutzername: name, anzeigename: name, ...einstellungen })
		.returning();
	return b;
}

/** Ein Rezept mit einer Zutat, geplant für einen Tag. */
async function geplant(tag: string, titel = 'Linsen-Dal', zutat = { name: 'Kokosmilch', menge: 400, einheit: 'ml' }) {
	const [r] = await db.insert(rezept).values({ titel }).returning();
	const [lm] = await db.insert(lebensmittel).values({ name: zutat.name, kategorie: 'konserven' }).returning();
	await db.insert(rezeptZutat).values({ rezeptId: r.id, lebensmittelId: lm.id, menge: zutat.menge, einheit: zutat.einheit });
	await db.insert(essensplan).values({ datum: tag, rezeptId: r.id });
	return { rezept: r, lebensmittel: lm };
}

/** Ein Postbote, der mitschreibt statt zu senden. */
function postbote() {
	const gesendet: { an: string; m: Mitteilung }[] = [];
	const senden = async (an: string, m: Mitteilung) => {
		gesendet.push({ an, m });
		return 1;
	};
	return { gesendet, senden };
}

describe('Morgenmitteilung', () => {
	it('bietet Viertelstunden von 5 bis 11 Uhr an', () => {
		expect(MORGENZEITEN[0]).toBe('05:00');
		expect(MORGENZEITEN.at(-1)).toBe('11:00');
		expect(MORGENZEITEN).toContain('07:15');
		expect(MORGENZEITEN).toHaveLength(25);
	});

	it('baut Titel und Text aus Essen und dem, was fehlt', () => {
		expect(mitteilung_bauen([], [{ name: 'Milch', aufDerListe: false }], true)).toBeNull();
		expect(mitteilung_bauen(['Linsen-Dal'], [], true)).toEqual({
			titel: 'Heute: Linsen-Dal',
			text: 'Alles da.',
			pfad: '/heute',
			marke: 'styr-morgen'
		});
		// Ohne bekannte Zutaten (freier Text) sagt Styr nichts über den Vorrat.
		expect(mitteilung_bauen(['Essen gehen'], [], false)!.text).toBeUndefined();
		expect(mitteilung_bauen(['Dal', 'Salat'], [{ name: 'Limette', aufDerListe: true }], true)).toMatchObject({
			titel: 'Heute: Dal · Salat',
			text: 'Was fehlt, steht auf der Liste.'
		});
		const viel = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, aufDerListe: name === 'B' }));
		expect(mitteilung_bauen(['Dal'], viel, true)!.text).toBe('Es fehlt noch: A, C, D und 1 mehr');
	});

	it('schickt einmal am Tag, erst ab der gewählten Zeit, mit dem, was fehlt', async () => {
		const ben = await person('ben', { meldenMorgens: true, morgensUm: '07:00' });
		const { lebensmittel: kokos } = await geplant('2026-12-04');
		const { gesendet, senden } = postbote();

		expect(await morgen_pruefen(um('06:59'), senden)).toEqual([]);
		expect(await morgen_pruefen(um('07:00'), senden)).toEqual([{ benutzer: 'ben', zugestellt: 1 }]);
		expect(await morgen_pruefen(um('07:01'), senden)).toEqual([]);
		expect(gesendet).toHaveLength(1);
		expect(gesendet[0].m).toMatchObject({ titel: 'Heute: Linsen-Dal', text: 'Es fehlt noch: Kokosmilch', pfad: '/heute' });

		// Am nächsten Tag wieder: dasselbe Essen, jetzt steht genug im Vorrat.
		await db.insert(essensplan).values({ datum: '2026-12-05', rezeptId: (await db.select().from(rezept))[0].id });
		await db.insert(vorrat).values({ lebensmittelId: kokos.id, menge: 800, einheit: 'ml' });
		await morgen_pruefen(um('07:00', '2026-12-05'), senden);
		expect(gesendet[1].m.text).toBe('Alles da.');
		expect(ben.id).toBe(gesendet[1].an);
	});

	it('sagt, wenn das Fehlende schon auf der Liste steht', async () => {
		await person('ben', { meldenMorgens: true, morgensUm: '07:00' });
		const { lebensmittel: kokos } = await geplant('2026-12-04');
		await db.insert(einkaufsposten).values({ lebensmittelId: kokos.id });
		const { gesendet, senden } = postbote();
		await morgen_pruefen(um('07:00'), senden);
		expect(gesendet[0].m.text).toBe('Was fehlt, steht auf der Liste.');
	});

	it('schweigt ohne geplantes Essen und für alle, die es nicht wollen', async () => {
		const ben = await person('ben', { meldenMorgens: true, morgensUm: '07:00' });
		await person('anna');
		await geplant('2026-12-05');
		const { gesendet, senden } = postbote();

		expect(await morgen_pruefen(um('09:00'), senden)).toEqual([]);
		expect(gesendet).toHaveLength(0);
		// Der Tag ist trotzdem vermerkt: Wird mittags etwas geplant, klingelt es nicht.
		const [nachher] = await db.select().from(benutzer).where(eq(benutzer.id, ben.id));
		expect(nachher.morgensGesendetFuer).toBe('2026-12-04');
	});

	it('reicht nach dem Einschalten nichts nach, wenn die Zeit heute schon vorbei ist', async () => {
		const ben = await person('ben', { morgensUm: '07:00' });
		const anfrage = (felder: Record<string, string>) => ({
			request: new Request('http://styr.test/', { method: 'POST', body: new URLSearchParams(felder) }),
			locals: { benutzer: ben }
		});
		// Die Aktion fragt die echte Uhr. Liegt sie vor 07:00, wird nichts vermerkt;
		// danach der heutige Tag. Beides ist richtig – geprüft wird die Regel.
		await mitteilungen.schalten(anfrage({ welcher: 'morgens', an: 'an' }) as never);
		const [b] = await db.select().from(benutzer).where(eq(benutzer.id, ben.id));
		expect(b.meldenMorgens).toBe(true);
		const jetzt_vorbei = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()) >= '07:00';
		expect(b.morgensGesendetFuer !== null).toBe(jetzt_vorbei);

		expect((await mitteilungen.uhrzeit(anfrage({ um: '07:10' }) as never) as { status?: number }).status).toBe(400);
		// Die Schalter der Aufgaben gibt es seit 2026-12-06 nicht mehr.
		expect((await mitteilungen.schalten(anfrage({ welcher: 'zuschieben', an: 'aus' }) as never) as { status?: number }).status).toBe(400);
		expect((await mitteilungen.schalten(anfrage({ welcher: 'unsinn', an: 'an' }) as never) as { status?: number }).status).toBe(400);
	});
});

describe('Kalender-Abo', () => {
	it('liefert nur mit der geltenden Adresse, und nach dem Beenden gar nicht', async () => {
		expect(await abo_datei_gilt('irgendwas.ics')).toBe(false);
		const token = await abo_einrichten();
		expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
		expect(await abo_datei_gilt(`${token}.ics`)).toBe(true);
		expect(await abo_datei_gilt(token)).toBe(false);

		const abruf = (datei: string) =>
			abo_abrufen({
				params: { datei },
				url: new URL(`http://styr.test/kalender/abo/${datei}`),
				request: new Request(`http://styr.test/kalender/abo/${datei}`)
			} as never);
		const antwort = await abruf(`${token}.ics`);
		expect(antwort.status).toBe(200);
		expect(antwort.headers.get('content-type')).toContain('text/calendar');
		expect(await antwort.text()).toContain('BEGIN:VCALENDAR');

		// Ein zweites „Einrichten“ (altes Fenster, zweite Person) behält die
		// Adresse (styr-intern #35); nur „Neue Adresse“ ersetzt sie.
		expect(await abo_einrichten()).toBe(token);
		expect(await abo_datei_gilt(`${token}.ics`)).toBe(true);
		const neu = await abo_erneuern();
		expect(neu).not.toBe(token);
		expect(await abo_datei_gilt(`${token}.ics`)).toBe(false);
		expect(await abo_datei_gilt(`${neu}.ics`)).toBe(true);
		await abo_beenden();
		expect(await abo_datei_gilt(`${neu}.ics`)).toBe(false);
		expect((await abruf(`${neu}.ics`)).status).toBe(404);
	});

	it('LAST-MODIFIED und SEQUENCE folgen der letzten Änderung (styr-intern #36)', async () => {
		const vor_einer_stunde = new Date(Date.now() - 3_600_000);
		const [r] = await db.insert(rezept).values({ titel: 'Dal', angelegtAm: vor_einer_stunde, geaendertAm: vor_einer_stunde }).returning();
		const [p] = await db
			.insert(essensplan)
			.values({ datum: '2026-12-07', rezeptId: r.id, angelegtAm: vor_einer_stunde, geaendertAm: vor_einer_stunde })
			.returning();
		await db.insert(essensplan).values({ datum: '2026-12-08', freitext: 'Reste', angelegtAm: vor_einer_stunde, geaendertAm: vor_einer_stunde });

		const vorher = await abo_termine(um('12:00'));
		expect(vorher.map((t) => t.sequenz)).toEqual([0, 0]);

		// Verschieben und Umbenennen: Drizzle setzt geaendert_am selbst.
		await db.update(essensplan).set({ datum: '2026-12-09' }).where(eq(essensplan.freitext, 'Reste'));
		expect(p.id).toBeTruthy();
		await db.update(rezept).set({ titel: 'Linsen-Dal' }).where(eq(rezept.id, r.id));

		const nachher = await abo_termine(um('12:00'));
		for (const t of nachher) {
			expect(t.geaendertAm.getTime(), t.titel).toBeGreaterThan(vor_einer_stunde.getTime() + 3_000_000);
			expect(t.sequenz, t.titel).toBeGreaterThanOrEqual(3_599);
		}
		const ics = ics_bauen(nachher, { origin: 'https://styr.test', jetzt: um('12:00') });
		expect(ics).toMatch(/SEQUENCE:3\d{3}/);
		expect(ics).not.toContain(`LAST-MODIFIED:${vor_einer_stunde.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`);
	});

	it('enthält das Essen, ganztägig, und nichts von vor 60 Tagen', async () => {
		await db.insert(essensplan).values({ datum: '2026-08-01', freitext: 'Uralt' });
		const [r] = await db.insert(rezept).values({ titel: 'Linsen-Dal' }).returning();
		await db.insert(essensplan).values({ datum: '2026-12-05', rezeptId: r.id });
		await db.insert(essensplan).values({ datum: '2026-12-07', freitext: 'Reste, Pizza' });

		const termine = await abo_termine(um('12:00'));
		expect(termine.map((t) => [t.tag, t.titel])).toEqual([
			['2026-12-05', 'Essen: Linsen-Dal'],
			['2026-12-07', 'Essen: Reste, Pizza']
		]);

		const ics = ics_bauen(termine, { origin: 'https://styr.test', jetzt: um('12:00') });
		expect(ics).toContain('DTSTART;VALUE=DATE:20261205\r\nDTEND;VALUE=DATE:20261206');
		expect(ics).toContain('SUMMARY:Essen: Reste\\, Pizza');
		expect(ics).toContain(`URL:https://styr.test/rezepte/${r.id}`);
		expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
	});

	it('faltet lange Zeilen, ohne Umlaute zu zerbrechen', () => {
		const zeile = `SUMMARY:${'ä'.repeat(60)}`;
		const gefaltet = ics_falten(zeile);
		for (const teil of gefaltet.split('\r\n')) expect(Buffer.byteLength(teil)).toBeLessThanOrEqual(75);
		expect(gefaltet.split('\r\n').map((t, i) => (i ? t.slice(1) : t)).join('')).toBe(zeile);
	});
});
