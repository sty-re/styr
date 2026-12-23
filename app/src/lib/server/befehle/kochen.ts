/**
 * Befehle für das gemeinsame Kochen (../kochen.ts) und das Abbuchen
 * danach (../verbrauch.ts). Der Schlüssel zählt als ein Gerät der Person.
 */
import { befehl, person, type Zugriff } from './befehl';
import { frei, ganzzahl, gruppe, id, ja_nein, mehrere, text, zahl } from './felder';
import { kennung, rezept_id } from './kennung';
import { Fachfehler } from '../fehler';
import { kochstand, wird_gekocht } from '../kochen';
import { rezept_vorhanden } from '../rezepte';
import { kochnachricht, offene_fragen, verbrauch_abbuchen, verbrauch_oeffnen, verbrauch_zurueck } from '../verbrauch';

const REZEPT = kennung('Rezept');
const SCHRITT = { nr: ganzzahl('Schritt, ab 0', { von: 0, bis: 999 }), teil: ganzzahl('Teil des Schritts, ab 0', { von: 0, bis: 999 }) };

/** Schickt eine Handlung an die laufende Sitzung des Rezepts. */
async function handeln(z: Zugriff, kennung_roh: string, handlung: Record<string, unknown>) {
	const rezept = await rezept_id(kennung_roh);
	const stand = kochstand(rezept);
	if (!stand) throw new Fachfehler('Dieses Rezept wird gerade nicht gekocht. Mit kochen.beginnen anfangen.', 409);
	const a = await kochnachricht(rezept, person(z), { geraet: `schluessel:${z.schluesselId}`, sitzung: stand.sitzung, ...handlung });
	if (!a) throw new Fachfehler('Das passt nicht zu diesem Rezept.');
	return { stand: a.stand };
}

export const befehle = [
	befehl({
		name: 'kochen.zeigen',
		beschreibung: 'Was gerade gekocht wird, von wem, welcher Schritt und welche Timer laufen; dazu, wonach „Verbraucht“ noch fragt.',
		art: 'lesend',
		felder: { rezept: frei(REZEPT) },
		tun: async (e) => {
			if (e.rezept !== undefined) return { stand: kochstand(await rezept_id(e.rezept)) };
			return { kochen: await wird_gekocht(), offen: await offene_fragen() };
		}
	}),
	befehl({
		name: 'kochen.beginnen',
		beschreibung: 'Fängt an, ein Rezept zu kochen, oder steigt ein, wenn es schon gekocht wird.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT },
		deckt: ['POST /rezepte/[id]/kochen'],
		tun: async (e, z) => {
			const r = await rezept_id(e.rezept);
			await rezept_vorhanden(r);
			const a = await kochnachricht(r, person(z), { art: 'abgleichen', geraet: `schluessel:${z.schluesselId}` });
			return { stand: a?.stand ?? null };
		}
	}),
	befehl({
		name: 'kochen.seite',
		beschreibung: 'Blättert für alle, die mitkochen. Seite 0 sind die Zutaten, wenn das Rezept welche hat, danach die Schritte.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, seite: ganzzahl('Seite', { von: 0, bis: 999 }) },
		tun: (e, z) => handeln(z, e.rezept, { art: 'seite', seite: e.seite })
	}),
	befehl({
		name: 'kochen.zutat_abhaken',
		beschreibung: 'Hakt beim Kochen eine Zutat ab (ID aus rezepte.zeigen) oder nimmt den Haken mit an=false zurück.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, zutat_id: id('Zutat'), an: frei(ja_nein('Standard true')) },
		tun: (e, z) => handeln(z, e.rezept, { art: 'haken', id: e.zutat_id, an: e.an ?? true })
	}),
	befehl({
		name: 'kochen.timer_stellen',
		beschreibung: 'Startet einen Timer zu einem Schritt. Ist er um, bekommen alle, die mitkochen, eine Mitteilung, wenn sie das eingeschaltet haben.',
		art: 'schreibend',
		felder: {
			rezept: REZEPT,
			sekunden: ganzzahl('Dauer', { von: 1, bis: 604_800 }),
			nr: frei(SCHRITT.nr),
			teil: frei(SCHRITT.teil)
		},
		tun: async (e, z) => {
			const timer = { id: crypto.randomUUID(), nr: e.nr ?? 0, teil: e.teil ?? 0, sekunden: e.sekunden, laeuft: true, rest_ms: e.sekunden * 1000 };
			return { timer_id: timer.id, ...(await handeln(z, e.rezept, { art: 'timer', timer })) };
		}
	}),
	befehl({
		name: 'kochen.timer_anhalten',
		beschreibung: 'Hält einen laufenden Timer an oder lässt ihn mit weiter=true weiterlaufen.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, timer_id: text('Timer aus kochen.zeigen', { hoechstens: 64 }), weiter: frei(ja_nein('Weiterlaufen lassen')) },
		tun: async (e, z) => {
			const t = kochstand(await rezept_id(e.rezept))?.timer.find((x) => x.id === e.timer_id);
			if (!t) throw new Fachfehler('Diesen Timer gibt es nicht.', 404);
			return handeln(z, e.rezept, { art: 'timer', timer: { ...t, laeuft: e.weiter === true } });
		}
	}),
	befehl({
		name: 'kochen.timer_entfernen',
		beschreibung: 'Entfernt einen Timer.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { rezept: REZEPT, timer_id: text('Timer aus kochen.zeigen', { hoechstens: 64 }) },
		tun: (e, z) => handeln(z, e.rezept, { art: 'timer_weg', id: e.timer_id })
	}),
	befehl({
		name: 'kochen.schritt_uebernehmen',
		beschreibung: 'Übernimmt einen Schritt für die eigene Person oder gibt ihn mit an=false wieder ab.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, ...SCHRITT, an: frei(ja_nein('Standard true')) },
		tun: (e, z) => handeln(z, e.rezept, { art: 'nehmen', schritt: `${e.nr}-${e.teil}`, an: e.an ?? true })
	}),
	befehl({
		name: 'kochen.verlassen',
		beschreibung: 'Steigt aus. Kocht sonst niemand mit und läuft kein Timer, endet das Kochen.',
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT },
		tun: (e, z) => handeln(z, e.rezept, { art: 'gehen' })
	}),
	befehl({
		name: 'kochen.fertig',
		beschreibung: 'Fertig gekocht: beendet es für alle. Danach fragt Styr, was verbraucht ist (kochen.verbrauch_zeigen).',
		art: 'schreibend',
		felder: { rezept: REZEPT },
		tun: (e, z) => handeln(z, e.rezept, { art: 'beenden' })
	}),
	befehl({
		name: 'kochen.verbrauch_zeigen',
		beschreibung: 'Was sich nach dem Kochen vom Vorrat abbuchen lässt. Die „id“ darin braucht kochen.verbrauch_abbuchen.',
		// Legt mit neu=true eine Zeile an, deshalb nicht `lesend`.
		art: 'schreibend',
		idempotent: true,
		felder: { rezept: REZEPT, neu: frei(ja_nein('Auch ohne kochen.fertig: Das Rezept wurde eben gekocht')) },
		tun: async (e, z) => verbrauch_oeffnen(await rezept_id(e.rezept), person(z).id, e.neu === true)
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
		}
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
		}
	})
];
