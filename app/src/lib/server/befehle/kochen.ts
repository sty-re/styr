/**
 * Befehle für das gemeinsame Kochen (../kochen.ts) und das Abbuchen
 * danach (../verbrauch.ts). Der Schlüssel zählt als ein Gerät der Person.
 */
import { dauer, menge, portionen, sache, tabelle, anzahl, type Anzeige } from './anzeige';
import { befehl, person, type Zugriff } from './befehl';
import { frei, ganzzahl, gruppe, id, ja_nein, mehrere, text, zahl } from './felder';
import { kennung, rezept_id } from './kennung';
import { geplante_portionen } from '../essensplan';
import { Fachfehler } from '../fehler';
import { laufende_sitzung, TIMER_HOECHSTENS_S, wird_gekocht } from '../kochen';
import { rezept_entfalten } from '../rezept_entfalten';
import { schritt_finden } from '../rezept_handgriffe';
import { rezept_vorhanden } from '../rezepte';
import { ist_uhrzeit, naechste_uhrzeit } from '#lib/essenszeit';
import { seite_inhalt, seitenversatz, seitenzahl } from '#lib/kochseiten';
import { kochnachricht, offene_fragen, verbrauch_abbuchen, verbrauch_oeffnen, verbrauch_zurueck } from '../verbrauch';

const REZEPT = kennung('Rezept');
const SCHRITT = text('Nummer des Schritts wie in rezepte.zeigen, oder seine ID', { hoechstens: 36 });
const PORTIONEN = ganzzahl('Für so viele', { von: 1, bis: 99 });

/** Der gemeinsame Stand, dazu was gerade auf der Seite steht. */
async function lage(rezept: string) {
	const stand = laufende_sitzung(rezept);
	const r = stand && (await rezept_entfalten(rezept, stand.portionen));
	if (!stand || !r) return { stand, jetzt: null };
	const seite = Math.min(stand.seite, seitenzahl(r) - 1);
	const s = seite_inhalt(r, seite);
	return {
		stand,
		jetzt: {
			rezept: r.titel,
			portionen: r.portionen,
			seite,
			seiten: seitenzahl(r),
			schritt: s.art === 'schritt' ? seite - seitenversatz(r) + 1 : null,
			schritte: r.schritte.length,
			text: s.art === 'schritt' ? s.schritt.text : null,
			zutaten: s.zutaten.map((z) => ({ id: z.id, name: z.bezeichnung, menge: z.menge, einheit: z.einheit, abgehakt: stand.haken.includes(z.id) }))
		}
	};
}

/** Ein Schritt der laufenden Sitzung, als Id. Ohne Angabe der, der gerade dran ist. */
async function schritt_id(rezept: string, k?: string): Promise<string> {
	const stand = laufende_sitzung(rezept);
	const r = await rezept_entfalten(rezept, stand?.portionen);
	if (!r) throw new Fachfehler('Dieses Rezept gibt es nicht mehr.', 404);
	if (k !== undefined) return schritt_finden(r, k).id;
	const s = r.schritte[Math.max(0, (stand?.seite ?? 0) - seitenversatz(r))] ?? r.schritte.at(-1);
	if (!s) throw new Fachfehler('Dieses Rezept hat keine Schritte.');
	return s.id;
}

/** Schickt eine Handlung an die laufende Sitzung des Rezepts. */
async function handeln(z: Zugriff, kennung_roh: string, handlung: Record<string, unknown>) {
	const rezept = await rezept_id(kennung_roh);
	const stand = laufende_sitzung(rezept);
	if (!stand) throw new Fachfehler('Dieses Rezept wird gerade nicht gekocht. Mit kochen.beginnen anfangen.', 409);
	const a = await kochnachricht(rezept, person(z), { geraet: `schluessel:${z.schluesselId}`, sitzung: stand.sitzung, ...handlung });
	if (!a) throw new Fachfehler('Das passt nicht zu diesem Rezept.');
	return { stand: a.stand, jetzt: a.stand ? (await lage(rezept)).jetzt : null };
}

/** Wie eine Seite im Kochmodus: wo man ist, was zu tun ist, was hineinkommt. */
type Lage = Awaited<ReturnType<typeof lage>>;
function lage_text({ stand, jetzt: j }: { stand: Lage['stand']; jetzt: Lage['jetzt'] }): Anzeige {
	if (!stand || !j) return 'Dieses Rezept wird gerade nicht gekocht.';
	const timer = stand.timer.map((t) => (t.laeuft ? `noch ${dauer(t.rest_ms / 1000)}` : `angehalten bei ${dauer(t.rest_ms / 1000)}`));
	return [
		`${j.rezept}, ${portionen(j.portionen)}\n${j.schritt === null ? 'Zutaten bereitstellen' : `Schritt ${j.schritt} von ${j.schritte}`}`,
		j.text,
		tabelle(j.zutaten, { Zutat: (z) => sache(z), Haken: (z) => (z.abgehakt ? 'abgehakt' : '') }, null),
		timer.length > 0 && `Timer: ${timer.join(', ')}`
	];
}

export const befehle = [
	befehl({
		name: 'kochen.zeigen',
		beschreibung: 'Was gerade gekocht wird, von wem, welcher Schritt und welche Timer laufen; dazu, wonach „Verbraucht“ noch fragt.',
		art: 'lesend',
		felder: { rezept: frei(REZEPT) },
		tun: async (e) => {
			if (e.rezept !== undefined) return lage(await rezept_id(e.rezept));
			return { kochen: await wird_gekocht(), offen: await offene_fragen() };
		},
		anzeige: (r) =>
			'stand' in r
				? lage_text(r)
				: [
						tabelle(
							r.kochen,
							{ 'Wird gekocht': (k) => k.titel, Schritt: (k) => `${k.schritt} von ${k.schritte}`, Von: (k) => k.namen.join(', '), Timer: (k) => k.timer.map((t) => `noch ${dauer(t.rest_ms / 1000)}`).join(', ') },
							'Gerade wird nichts gekocht.',
							(k) => k.rezeptId
						),
						r.offen.length > 0 && `Noch nicht vom Vorrat abgebucht: ${r.offen.map((o) => o.titel).join(', ')}.`
					]
	}),
	befehl({
		name: 'kochen.beginnen',
		beschreibung:
			'Fängt an, ein Rezept zu kochen, oder steigt ein, wenn es schon gekocht wird. Ohne „portionen“ gilt, was heute geplant ist, sonst wie im Rezept.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, portionen: frei(PORTIONEN) },
		deckt: ['POST /rezepte/[id]/kochen'],
		tun: async (e, z) => {
			const r = await rezept_id(e.rezept);
			await rezept_vorhanden(r);
			const lief = laufende_sitzung(r) !== null;
			const portionen = e.portionen ?? (await geplante_portionen(r));
			await kochnachricht(r, person(z), { art: 'abgleichen', geraet: `schluessel:${z.schluesselId}`, portionen });
			// Eine laufende Sitzung behält ihre Portionen, außer jemand nennt welche.
			if (lief && e.portionen !== undefined) return handeln(z, r, { art: 'portionen', portionen: e.portionen });
			return lage(r);
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'kochen.portionen',
		beschreibung: 'Stellt beim Kochen um, für wie viele gekocht wird. Alle Geräte und die Waage zeigen danach die neuen Mengen.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, portionen: PORTIONEN },
		tun: (e, z) => handeln(z, e.rezept, { art: 'portionen', portionen: e.portionen }),
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'kochen.essen_um',
		beschreibung: 'Stellt ein, wann gegessen wird. Danach zeigt der Kochmodus auf allen Geräten, was wann kommt. Ohne „uhrzeit“ gibt es keine feste Zeit mehr.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, uhrzeit: frei(text('Etwa 19:00, die nächste ab jetzt', { hoechstens: 5 })) },
		tun: (e, z) => {
			if (e.uhrzeit !== undefined && !ist_uhrzeit(e.uhrzeit)) throw new Fachfehler('Bitte eine Uhrzeit wie 19:00 angeben.');
			return handeln(z, e.rezept, { art: 'essen', essen_ms: e.uhrzeit === undefined ? null : naechste_uhrzeit(e.uhrzeit) - Date.now() });
		},
		anzeige: (r, e) => (e.uhrzeit === undefined ? 'Es gibt keine feste Essenszeit mehr.' : `Gegessen wird um ${e.uhrzeit}.`)
	}),
	befehl({
		name: 'kochen.seite',
		beschreibung: 'Blättert für alle, die mitkochen. Seite 0 sind die Zutaten, wenn das Rezept welche hat, danach die Schritte.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, seite: ganzzahl('Seite', { von: 0, bis: 999 }) },
		tun: (e, z) => handeln(z, e.rezept, { art: 'seite', seite: e.seite }),
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'kochen.zutat_abhaken',
		beschreibung: 'Hakt beim Kochen eine Zutat ab (ID aus rezepte.zeigen) oder nimmt den Haken mit an=false zurück.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, zutat_id: id('Zutat'), an: frei(ja_nein('Standard true')) },
		tun: (e, z) => handeln(z, e.rezept, { art: 'haken', id: e.zutat_id, an: e.an ?? true }),
		anzeige: (_r, e) => (e.an === false ? 'Der Haken ist wieder weg.' : 'Die Zutat ist abgehakt.')
	}),
	befehl({
		name: 'kochen.timer_stellen',
		beschreibung: 'Startet einen Timer zu einem Schritt, ohne Angabe zu dem, der gerade dran ist. Ist er um, bekommen alle, die mitkochen, eine Mitteilung, wenn sie das eingeschaltet haben.',
		art: 'schreibend',
		felder: {
			rezept: REZEPT,
			sekunden: ganzzahl('Dauer', { von: 1, bis: TIMER_HOECHSTENS_S }),
			schritt: frei(SCHRITT)
		},
		tun: async (e, z) => {
			const schritt = await schritt_id(await rezept_id(e.rezept), e.schritt);
			const timer = { id: crypto.randomUUID(), schritt, sekunden: e.sekunden, laeuft: true, rest_ms: e.sekunden * 1000 };
			return { timer_id: timer.id, ...(await handeln(z, e.rezept, { art: 'timer', timer })) };
		},
		anzeige: (r, e) => ({ text: `Der Timer ist gestellt: ${dauer(e.sekunden)}`, id: r.timer_id })
	}),
	befehl({
		name: 'kochen.timer_anhalten',
		beschreibung: 'Hält einen laufenden Timer an oder lässt ihn mit weiter=true weiterlaufen.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, timer_id: text('Timer aus kochen.zeigen', { hoechstens: 64 }), weiter: frei(ja_nein('Weiterlaufen lassen')) },
		tun: async (e, z) => {
			const t = laufende_sitzung(await rezept_id(e.rezept))?.timer.find((x) => x.id === e.timer_id);
			if (!t) throw new Fachfehler('Diesen Timer gibt es nicht.', 404);
			return handeln(z, e.rezept, { art: 'timer', timer: { ...t, laeuft: e.weiter === true } });
		},
		anzeige: (_r, e) => (e.weiter ? 'Der Timer läuft weiter.' : 'Der Timer ist angehalten.')
	}),
	befehl({
		name: 'kochen.timer_entfernen',
		beschreibung: 'Entfernt einen Timer.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { rezept: REZEPT, timer_id: text('Timer aus kochen.zeigen', { hoechstens: 64 }) },
		tun: (e, z) => handeln(z, e.rezept, { art: 'timer_weg', id: e.timer_id }),
		anzeige: () => 'Der Timer ist weg.'
	}),
	befehl({
		name: 'kochen.schritt_uebernehmen',
		beschreibung: 'Übernimmt einen Schritt für die eigene Person oder gibt ihn mit an=false wieder ab.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, schritt: SCHRITT, an: frei(ja_nein('Standard true')) },
		tun: async (e, z) => {
			const r = await rezept_id(e.rezept);
			return handeln(z, r, { art: 'nehmen', schritt: await schritt_id(r, e.schritt), an: e.an ?? true });
		},
		anzeige: (_r, e) => (e.an === false ? 'Der Schritt ist wieder frei.' : 'Den Schritt übernimmst jetzt du.')
	}),
	befehl({
		name: 'kochen.verlassen',
		beschreibung: 'Steigt aus. Kocht sonst niemand mit und läuft kein Timer, endet das Kochen.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT },
		tun: (e, z) => handeln(z, e.rezept, { art: 'gehen' }),
		anzeige: () => 'Du kochst nicht mehr mit.'
	}),
	befehl({
		name: 'kochen.fertig',
		beschreibung: 'Fertig gekocht: beendet es für alle. Danach fragt Styr, was verbraucht ist (kochen.verbrauch_zeigen).',
		art: 'schreibend',
		felder: { rezept: REZEPT },
		tun: (e, z) => handeln(z, e.rezept, { art: 'beenden' }),
		anzeige: () => 'Fertig gekocht. Was verbraucht ist, bucht: styr kochen verbrauch-zeigen'
	}),
	befehl({
		name: 'kochen.verbrauch_zeigen',
		beschreibung: 'Was sich nach dem Kochen vom Vorrat abbuchen lässt. Die „id“ darin braucht kochen.verbrauch_abbuchen.',
		// Legt mit neu=true eine Zeile an, deshalb nicht `lesend`.
		art: 'schreibend',
		idempotent: true,
		felder: {
			rezept: REZEPT,
			neu: frei(ja_nein('Auch ohne kochen.fertig: Das Rezept wurde eben gekocht')),
			portionen: frei(ganzzahl('Mit neu=true: für wie viele gekocht wurde', { von: 1, bis: 99 }))
		},
		tun: async (e, z) => verbrauch_oeffnen(await rezept_id(e.rezept), person(z).id, e.neu === true, Date.now(), e.portionen ?? null),
		anzeige: (r) =>
			r.art === 'schon'
				? `Das ist schon erledigt${r.name ? `, von ${r.name}` : ''}.`
				: r.art === 'nichts'
					? 'Es gibt nichts abzubuchen.'
					: [
							{ text: `Verbraucht für ${r.verbrauch.titel}?`, id: r.verbrauch.id },
							tabelle(
								r.verbrauch.posten,
								{ Zutat: (p) => p.name, 'Im Rezept': (p) => menge(p.rezept, p.einheit), 'Im Vorrat': (p) => menge(p.lager.reduce((n, l) => n + l.menge, 0), p.einheit) },
								null,
								(p) => p.lebensmittelId
							),
							tabelle(r.verbrauch.unklar, { 'Aufgebraucht?': (u) => u.name }, null, (u) => u.lebensmittelId)
						]
	}),
	befehl({
		name: 'kochen.verbrauch_abbuchen',
		beschreibung: 'Bucht ab, was verbraucht ist, genau einmal je Kochen. Ohne „posten“ und „leer“ heißt es: nichts abbuchen.',
		art: 'schreibend',
		felder: {
			rezept: REZEPT,
			id: id('„id“ aus kochen.verbrauch_zeigen'),
			posten: frei(
				mehrere(
					'Was wie viel verbraucht wurde, wie in kochen.verbrauch_zeigen',
					gruppe({ lebensmittelId: id('Lebensmittel'), einheit: text('Einheit', { hoechstens: 30 }), menge: zahl('Menge', { von: 0 }) })
				)
			),
			leer: frei(mehrere('Lebensmittel aus „unklar“, die ganz aufgebraucht sind', id('Lebensmittel')))
		},
		deckt: ['POST /rezepte/[id]/verbrauch'],
		tun: async (e, z) => {
			const r = await verbrauch_abbuchen(await rezept_id(e.rezept), e.id, person(z).id, e.posten ?? [], e.leer ?? []);
			if (r.art === 'fehlt') throw new Fachfehler('Dieses Kochen gibt es nicht (mehr).', 404);
			return r;
		},
		anzeige: (r) =>
			r.art === 'schon'
				? `Das ist schon erledigt${r.name ? `, von ${r.name}` : ''}.`
				: r.sachen === 0
					? 'Erledigt, abgebucht ist nichts.'
					: `${anzahl(r.sachen, 'Sache ist', 'Sachen sind')} vom Vorrat abgebucht.`
	}),
	befehl({
		name: 'kochen.verbrauch_zuruecknehmen',
		beschreibung: 'Nimmt das Abbuchen nach dem Kochen zurück. Danach ist die Frage wieder offen.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, id: id('„id“ aus kochen.verbrauch_zeigen') },
		tun: async (e) => {
			if (!(await verbrauch_zurueck(await rezept_id(e.rezept), e.id))) throw new Fachfehler('Dieses Kochen gibt es nicht (mehr).', 404);
			return { zurueckgenommen: true };
		},
		anzeige: () => 'Zurückgenommen, der Vorrat steht wieder wie vorher.'
	})
];
