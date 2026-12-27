/**
 * Befehle für Kassenbons (docs/kassenbon.md). Kvit liest einen Bon und ruft
 * sie auf, ein Assistent kann es genauso: abgleichen, einräumen, merken.
 */
import { menge, tabelle, anzahl } from './anzeige';
import { befehl } from './befehl';
import { frei, ganzzahl, gruppe, ja_nein, leerbar, mehrere, tag, text, zahl, type Eingabe } from './felder';
import { ort_schluessel } from './kennung';
import { Fachfehler } from '../fehler';
import { bon_abgleichen, bon_eingeraeumt, bon_einraeumen, bon_merken, bon_vergessen, bon_wissen, bon_zuruecknehmen, person_nach_namen, type Abgleich, type Bon } from '../kassenbon';

const BELEG = text('Eigene Kennung des Bons, etwa „kvit:1234“. Derselbe Bon hat immer dieselbe, dann bucht er nie doppelt', { hoechstens: 120 });
const NR = ganzzahl('Laufende Nummer der Zeile auf dem Bon', { von: 1, bis: 999 });
const PERSON = leerbar(text('Benutzername der Person, die einräumt. Ohne Angabe die, der der Schlüssel gehört', { hoechstens: 120 }));
const LISTE = frei(ja_nein('Auch offene Posten von der Einkaufsliste nehmen, nicht nur abgehakte. Standard ja'));
const BON = {
	beleg: BELEG,
	laden: leerbar(text('Die Kette: „EDEKA“', { hoechstens: 80 })),
	tag: tag('Tag des Einkaufs'),
	uhrzeit: leerbar(text('Uhrzeit des Einkaufs, HH:MM', { hoechstens: 5 })),
	zeilen: mehrere(
		'Die Artikel auf dem Bon, ohne Pfand und Rabatt. Mehrmals dasselbe ist eine Zeile mit „anzahl“',
		gruppe({
			nr: NR,
			text: text('Wörtlich wie gedruckt, ohne Preis: „G&G SPAGHETTI 500G“', { hoechstens: 120 }),
			name: leerbar(text('Was es ist, in einem gewöhnlichen Wort: „Spaghetti“', { hoechstens: 80 })),
			vorschlag: leerbar(text('Der Name aus kassenbon.wissen, der genau das meint', { hoechstens: 120 })),
			anzahl: frei(ganzzahl('Wie viele Stück, Standard 1', { von: 1, bis: 9999 })),
			gewicht: leerbar(zahl('Nur bei Gewogenem: das Gewicht in kg', { von: 0.001, bis: 999 })),
			packung: leerbar(gruppe({ menge: zahl('Inhalt', { von: 0.001, bis: 100_000 }), einheit: text('g, kg, ml, l oder Stück', { hoechstens: 30 }) }, { description: 'Was in einer Packung ist, wenn es gedruckt ist' }))
		}),
		300
	)
};

function bon_aus(e: Eingabe<typeof BON>): Bon {
	if (e.uhrzeit && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(e.uhrzeit)) throw new Fachfehler('„uhrzeit“ muss HH:MM sein.');
	// Einen Tag Luft: Die Kasse steht vielleicht in einer anderen Zeitzone. 2062 dagegen ist verlesen.
	if (new Date(`${e.tag}T00:00:00`).getTime() > Date.now() + 86_400_000) throw new Fachfehler('„tag“ liegt in der Zukunft.');
	if (new Set(e.zeilen.map((z) => z.nr)).size !== e.zeilen.length) throw new Fachfehler('Jede Zeile braucht eine eigene „nr“.');
	return {
		beleg: e.beleg,
		laden: e.laden ?? null,
		tag: e.tag,
		uhrzeit: e.uhrzeit ?? null,
		zeilen: e.zeilen.map((z) => ({ nr: z.nr, text: z.text, name: z.name ?? null, vorschlag: z.vorschlag ?? null, anzahl: z.anzahl ?? 1, gewicht: z.gewicht ?? null, packung: z.packung ?? null }))
	};
}

/** Wer getippt hat, steht im Journal, nicht wem der Schlüssel gehört: Den hat in Kvit eine Person für alle eingetragen. */
const wer = async (name: string | null | undefined, z: { benutzer?: { id: string } | null }) => (await person_nach_namen(name)) ?? z.benutzer?.id ?? null;

/** Zu jeder Antwort, ob von diesem Bon schon etwas eingeräumt ist. */
const mit_stand = async <T extends object>(beleg: string, r: T) => ({ ...r, eingeraeumt: await bon_eingeraeumt(beleg) });

const WAS: Record<Abgleich['stand'], string> = {
	bereit: 'kommt dazu',
	menge_fehlt: 'Menge fehlt',
	neu: 'nicht im Vorrat',
	ohne: 'kommt nie in den Vorrat',
	eingeraeumt: 'war schon eingeräumt',
	gebucht: 'eingeräumt'
};
const SPALTEN = {
	Nr: (p: Abgleich) => p.nr,
	Lebensmittel: (p: Abgleich) => p.lebensmittel?.name,
	Menge: (p: Abgleich) => menge(p.menge, p.einheit),
	Was: (p: Abgleich) => `${WAS[p.stand]}${p.stand === 'bereit' && !p.sicher ? ', vermutet' : ''}`
};
const zeigen = (posten: Abgleich[]) => tabelle(posten, SPALTEN, 'Auf dem Bon steht nichts.');

export const befehle = [
	befehl({
		name: 'kassenbon.wissen',
		beschreibung: 'Welche Lebensmittel und Lagerorte Styr kennt. Vor dem Lesen eines Bons holen, damit „vorschlag“ passt.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: {},
		tun: () => bon_wissen(),
		anzeige: (r) => [`Styr kennt ${anzahl(r.lebensmittel.length, 'Lebensmittel', 'Lebensmittel')}. Lagerorte: ${r.orte.map((o) => o.name).join(', ')}.`]
	}),
	befehl({
		name: 'kassenbon.abgleichen',
		beschreibung:
			'Sagt zu jeder Zeile eines Kassenbons, was beim Einräumen geschähe, und ändert nichts. „sicher“ heißt, ein Mensch hat es schon einmal bestätigt, „eingeraeumt“ in der Antwort, dass dieser Bon schon etwas eingeräumt hat.',
		geltungsbereich: 'haushalt',
		art: 'lesend',
		felder: BON,
		tun: async (e) => mit_stand(e.beleg, { posten: await bon_abgleichen(bon_aus(e)) }),
		anzeige: (r) => zeigen(r.posten)
	}),
	befehl({
		name: 'kassenbon.einraeumen',
		beschreibung:
			'Räumt einen Kassenbon in den Vorrat ein: was der Vorrat schon führt, in der Menge, die noch fehlt. Unbekanntes bleibt liegen (kassenbon.merken). Vorher mit kassenbon.abgleichen zeigen, was geschieht. Zweimal bucht einmal.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		idempotent: true,
		felder: { ...BON, nur_sichere: frei(ja_nein('Nur, was ein Mensch schon einmal bestätigt hat')), liste: LISTE, person: PERSON },
		tun: async (e, z) => mit_stand(e.beleg, await bon_einraeumen(bon_aus(e), { nur_sichere: e.nur_sichere, liste: e.liste, benutzerId: await wer(e.person, z) })),
		anzeige: (r) => [r.gebucht > 0 ? `${anzahl(r.gebucht, 'Sache ist', 'Sachen sind')} eingeräumt.` : 'Es gab nichts einzuräumen.', zeigen(r.posten)]
	}),
	befehl({
		name: 'kassenbon.merken',
		beschreibung:
			'Merkt sich, was eine Zeile ist, für diesen Bon und jeden weiteren aus dem Laden. War sie schon eingeräumt, wird es berichtigt. Eingeräumt wird sonst erst mit kassenbon.einraeumen.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		idempotent: true,
		felder: {
			...BON,
			nr: NR,
			lebensmittel: leerbar(text('Name des Lebensmittels, neu oder bekannt. null: kommt nie in den Vorrat', { hoechstens: 120 })),
			menge: leerbar(text('Was die ganze Zeile auf diesem Bon zusammen ist: „1000 g“, „2 Packungen“', { hoechstens: 60 })),
			ort: leerbar(text('Lagerort, wenn es neu in den Vorrat kommt: Schlüssel oder Name', { hoechstens: 60 })),
			liste: LISTE,
			person: PERSON
		},
		tun: async (e, z) => {
			if (e.lebensmittel === undefined) throw new Fachfehler('„lebensmittel“ fehlt. null heißt: kommt nie in den Vorrat.');
			const wahl = { lebensmittel: e.lebensmittel, menge: e.menge, ort: e.ort ? await ort_schluessel(e.ort) : null };
			return mit_stand(e.beleg, { posten: await bon_merken(bon_aus(e), e.nr, wahl, { liste: e.liste, benutzerId: await wer(e.person, z) }) });
		},
		anzeige: (r, e) => ['Das ist gemerkt.', zeigen(r.posten.filter((p) => p.nr === e.nr))]
	}),
	befehl({
		name: 'kassenbon.vergessen',
		beschreibung: 'Das Rückgängig zu kassenbon.merken: Es gilt wieder, was davor zu dieser Zeile gemerkt war, auch wenn das nichts war. Was schon eingeräumt ist, bleibt.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		idempotent: true,
		felder: { ...BON, nr: NR },
		tun: async (e) => mit_stand(e.beleg, { posten: await bon_vergessen(bon_aus(e), e.nr) }),
		anzeige: (r, e) => ['Das ist vergessen.', zeigen(r.posten.filter((p) => p.nr === e.nr))]
	}),
	befehl({
		name: 'kassenbon.zuruecknehmen',
		beschreibung: 'Nimmt zurück, was ein Kassenbon eingeräumt hat, auch auf der Einkaufsliste, alles oder nur einzelne Zeilen. Gemerkte Namen bleiben.',
		geltungsbereich: 'haushalt',
		art: 'schreibend',
		idempotent: true,
		felder: { beleg: BELEG, zeilen: frei(mehrere('Nur diese Nummern, etwa die aus der Antwort von kassenbon.einraeumen', NR, 300)) },
		tun: (e) => bon_zuruecknehmen(e.beleg, e.zeilen),
		anzeige: (r) => (r.zurueckgenommen > 0 ? `${anzahl(r.zurueckgenommen, 'Sache ist', 'Sachen sind')} wieder aus dem Vorrat.` : 'Von diesem Bon war nichts eingeräumt.')
	})
];
