/** Befehle für alles unter Einstellungen: Profil, Mitteilungen, Personen, Schlüssel, Lagerorte, Stationen, Kalender, Verbindungen. */
import { tabelle, anzahl, zeitpunkt } from './anzeige';
import { count, eq } from 'drizzle-orm';
import { Bild, befehl, person, type Zugriff } from './befehl';
import { auswahl, bild, bild_auspacken, frei, geheim, id, ja_nein, mehrere, text } from './felder';
import { kennung, ort_schluessel, person_id, station_id } from './kennung';
import {
	API_BEREICHE,
	bereich_reicht,
	schluessel_ausstellen,
	schluessel_von,
	schluessel_widerrufen,
	system_schluessel_liste
} from '../api_schluessel';
import { db } from '../db';
import { benutzerBild } from '../db/schema';
import { einladung_widerrufen, einladungen_offen } from '../einladung';
import { Fachfehler } from '../fehler';
import { direkte_adresse } from '../ingress';
import { abo_adressen, abo_beenden, abo_einrichten, abo_erneuern, abo_token } from '../kalender_abo';
import {
	erster_ort,
	lagerort_anlegen,
	lagerort_entfernen,
	lagerort_umbenennen,
	lagerort_vorauswahl,
	lagerorte_lesen,
	lagerorte_ordnen,
	lagerorte_zaehlen
} from '../lagerorte';
import { geraete_von, melden_schalten, probe_senden, uhrzeit_setzen } from '../mitteilungen';
import { MORGENZEITEN } from '../morgen';
import { einladungslink, passwortlink, person_entfernen, person_zurueckholen, personen_lesen } from '../personen';
import {
	akzent_setzen,
	BILD_HOECHSTENS,
	eigenes_bild_entfernen,
	eigenes_bild_setzen,
	passwort_aendern,
	pflege_zeigen_setzen,
	schritte_setzen
} from '../profil';
import { push_bereit } from '../push';
import { koppelangaben, station_anlegen, station_entfernen, stationen_an, stationen_zeigen } from '../station_geraet';
import { kvit_lesen, kvit_trennen } from '../kvit';
import { pleje_stand, trennen, verbinden } from '../verbund';
import { STANDARD } from '#lib/ha_freigaben';
import { AKZENTE } from '#lib/akzente';
import { braucht_adresse } from '#lib/ha_app';
import { bereich_name } from '#lib/schluesselbereiche';

const PERSON = kennung('Person');
const ORT = text('Lagerort: Schlüssel oder Name', { hoechstens: 60 });

const an_aus = (an: boolean) => (an ? 'an' : 'aus');

const profil = [
	befehl({
		name: 'profil.zeigen',
		beschreibung: 'Die eigene Person, ihre Anmeldung und persönlichen Einstellungen.',
		art: 'lesend',
		felder: {},
		tun: async (_e, z) => {
			const b = person(z);
			const [{ n }] = await db.select({ n: count() }).from(benutzerBild).where(eq(benutzerBild.benutzerId, b.id));
			return {
				id: b.id,
				anzeigename: b.anzeigename,
				benutzername: b.benutzername,
				email: b.email,
				akzent: b.akzent,
				schritte_abhaken: b.schritteAbhaken,
				pflege_zeigen: b.pflegeZeigen,
				hat_bild: n > 0,
				anmeldung: { passwort: !!b.passwortHash, oidc: !!b.oidcSub, home_assistant: !!b.haBenutzerId }
			};
		},
		anzeige: (r) => [
			{ text: `${r.anzeigename} (${r.benutzername})${r.email ? `, ${r.email}` : ''}`, id: r.id },
			`Anmeldung: ${[r.anmeldung.passwort && 'Passwort', r.anmeldung.oidc && 'Anbieter', r.anmeldung.home_assistant && 'Home Assistant'].filter(Boolean).join(', ')}\nFarbe: ${AKZENTE.find((a) => a.schluessel === r.akzent)?.name ?? r.akzent}\nSchritte abhaken: ${an_aus(r.schritte_abhaken)}\nPflege auf Heute: ${an_aus(r.pflege_zeigen)}`
		]
	}),
	befehl({
		name: 'profil.akzent',
		beschreibung: 'Wählt die eigene Akzentfarbe.',
		art: 'schreibend',
		idempotent: true,
		felder: { akzent: auswahl('Farbe', AKZENTE.map((a) => a.schluessel)) },
		deckt: ['/einstellungen?/akzent'],
		tun: async (e, z) => ({ akzent: await akzent_setzen(person(z).id, e.akzent) }),
		anzeige: (r) => `Deine Farbe ist jetzt ${AKZENTE.find((a) => a.schluessel === r.akzent)?.name ?? r.akzent}.`
	}),
	befehl({
		name: 'profil.schritte_abhaken',
		beschreibung: 'Zeigt die Zubereitung in Rezepten als Schritte zum Abhaken, oder nicht.',
		art: 'schreibend',
		idempotent: true,
		felder: { an: ja_nein('An oder aus') },
		deckt: ['/einstellungen?/schritte'],
		tun: async (e, z) => {
			await schritte_setzen(person(z).id, e.an);
			return { schritte_abhaken: e.an };
		},
		anzeige: (r) => `Schritte abhaken ist ${an_aus(r.schritte_abhaken)}.`
	}),
	befehl({
		name: 'profil.bild_setzen',
		beschreibung: 'Setzt das eigene Profilbild (höchstens 2 MB).',
		art: 'zerstoerend',
		idempotent: true,
		felder: { bild: bild() },
		deckt: ['POST /benutzerbild/[id]'],
		tun: async (e, z) => {
			const { daten, typ } = bild_auspacken(e.bild, BILD_HOECHSTENS);
			await eigenes_bild_setzen(person(z).id, typ, daten);
			return { gesetzt: true };
		},
		anzeige: () => 'Dein Bild ist gesetzt.'
	}),
	befehl({
		name: 'profil.bild_entfernen',
		beschreibung: 'Entfernt das eigene Profilbild; eins vom Anmeldeanbieter kommt dann wieder.',
		art: 'zerstoerend',
		idempotent: true,
		felder: {},
		deckt: ['DELETE /benutzerbild/[id]'],
		tun: async (_e, z) => {
			await eigenes_bild_entfernen(person(z));
			return { entfernt: true };
		},
		anzeige: () => 'Dein Bild ist weg.'
	}),
	befehl({
		name: 'profil.passwort_aendern',
		beschreibung: 'Ändert das eigene Passwort, nur mit dem bisherigen. Alle Sitzungen im Browser enden, und auf keinem Gerät kommen noch Mitteilungen an. Schlüssel gelten weiter.',
		art: 'zerstoerend',
		felder: { alt: geheim('Bisheriges Passwort'), neu: geheim('Neues Passwort, mindestens 10 Zeichen') },
		deckt: ['/einstellungen/profil?/passwort'],
		tun: async (e, z) => ({ geaendert: true, beendete_sitzungen: await passwort_aendern(person(z), e.alt, e.neu, undefined) }),
		anzeige: (r) => `Das Passwort ist geändert.${r.beendete_sitzungen > 0 ? ` ${anzahl(r.beendete_sitzungen, 'Browser muss', 'Browser müssen')} sich neu anmelden.` : ''}`
	})
];

const mitteilungen = [
	befehl({
		name: 'mitteilungen.zeigen',
		beschreibung: 'Was die eigene Person gemeldet bekommt und auf welchen Geräten.',
		art: 'lesend',
		felder: {},
		tun: async (_e, z) => {
			const b = person(z);
			return {
				eingerichtet: push_bereit(),
				morgens: b.meldenMorgens,
				morgens_um: b.morgensUm,
				timer: b.meldenTimer,
				geraete: await geraete_von(b.id)
			};
		},
		anzeige: (r) => [
			!r.eingerichtet && 'Mitteilungen sind auf dem Server nicht eingerichtet.',
			`Morgens das Essen: ${r.morgens ? `um ${r.morgens_um}` : 'aus'}\nTimer beim Kochen: ${an_aus(r.timer)}`,
			tabelle(r.geraete, { Gerät: (g) => g.geraetename ?? 'Ohne Namen', Zuletzt: (g) => zeitpunkt(g.zuletztBenutztAm) }, 'Noch ist kein Gerät angemeldet.')
		]
	}),
	befehl({
		name: 'mitteilungen.schalten',
		beschreibung: 'Schaltet eine Mitteilung ein oder aus: morgens das Essen des Tages, oder abgelaufene Timer beim Kochen.',
		art: 'schreibend',
		idempotent: true,
		felder: { welche: auswahl('Mitteilung', ['morgens', 'timer']), an: ja_nein('An oder aus') },
		deckt: ['/einstellungen/mitteilungen?/schalten'],
		tun: async (e, z) => {
			await melden_schalten(person(z), e.welche, e.an);
			return { [e.welche]: e.an };
		},
		anzeige: (_r, e) => `${e.welche === 'morgens' ? 'Die Mitteilung am Morgen' : 'Die Mitteilung für Timer'} ist ${an_aus(e.an)}.`
	}),
	befehl({
		name: 'mitteilungen.uhrzeit',
		beschreibung: 'Wann die Morgenmitteilung kommt.',
		art: 'schreibend',
		idempotent: true,
		felder: { um: auswahl('Uhrzeit in Viertelstunden', MORGENZEITEN) },
		deckt: ['/einstellungen/mitteilungen?/uhrzeit'],
		tun: async (e, z) => {
			await uhrzeit_setzen(person(z).id, e.um);
			return { morgens_um: e.um };
		},
		anzeige: (r) => `Die Mitteilung kommt morgens um ${r.morgens_um}.`
	}),
	befehl({
		name: 'mitteilungen.probe',
		beschreibung: 'Schickt eine Probemitteilung an die eigenen Geräte.',
		art: 'schreibend',
		felder: {},
		deckt: ['POST /push/probe'],
		tun: async (_e, z) => ({ zugestellt: await probe_senden(person(z).id) }),
		anzeige: (r) => (r.zugestellt > 0 ? `Die Probe ging an ${anzahl(r.zugestellt, 'Gerät', 'Geräte')}.` : 'Es ist kein Gerät angemeldet, das sie bekommen könnte.')
	})
];

const personen = [
	befehl({
		name: 'personen.liste',
		beschreibung: 'Wer zum Haushalt gehört, wer entfernt ist und welche Einladungen offen sind.',
		art: 'lesend',
		felder: {},
		tun: async () => ({
			...(await personen_lesen()),
			einladungen: (await einladungen_offen()).map((e) => ({ id: e.id, von: e.von, bis: e.laeuftAbAm.toISOString() }))
		}),
		anzeige: (r) => [
			tabelle(r.personen, { Person: (p) => p.anzeigename, Benutzername: (p) => p.benutzername, Anmeldung: (p) => p.art }, null),
			tabelle(r.entfernt, { Entfernt: (p) => p.anzeigename, Seit: (p) => zeitpunkt(p.seit) }, null),
			tabelle(r.einladungen, { 'Offene Einladung von': (e) => e.von, 'Gilt bis': (e) => zeitpunkt(e.bis) }, null)
		]
	}),
	befehl({
		name: 'personen.einladen',
		beschreibung: 'Erzeugt einen Einladungslink, sieben Tage und einmal gültig. Die Adresse kommt nur in dieser Antwort. Wird der Schlüssel widerrufen, über den er entstand, gilt er nicht mehr.',
		art: 'schreibend',
		felder: {},
		deckt: ['/einstellungen/personen?/einladen'],
		tun: async (_e, z) => {
			const r = await einladungslink(person(z).id, z.url.origin, z.ingressPfad, z.schluesselId);
			if ('hinweis' in r) throw new Fachfehler(r.hinweis, 409);
			return { adresse: r.adresse, bis: r.bis };
		},
		anzeige: (r) => `${r.adresse}\nDer Link gilt einmal, bis ${zeitpunkt(r.bis)}, und steht nur hier.`
	}),
	befehl({
		name: 'personen.einladung_widerrufen',
		beschreibung: 'Zieht eine offene Einladung zurück.',
		art: 'zerstoerend',
		felder: { einladung_id: id('Einladung aus personen.liste') },
		deckt: ['/einstellungen/personen?/widerrufen'],
		tun: async (e) => {
			if (!(await einladung_widerrufen(e.einladung_id))) throw new Fachfehler('Diese Einladung gibt es nicht mehr.', 404);
			return { widerrufen: true };
		},
		anzeige: () => 'Die Einladung gilt nicht mehr.'
	}),
	befehl({
		name: 'personen.entfernen',
		beschreibung:
			'Nimmt eine andere Person aus dem Haushalt: Sitzungen, Schlüssel und Mitteilungen enden sofort. Was sie eingetragen hat, bleibt.',
		art: 'zerstoerend',
		idempotent: true,
		felder: { person: PERSON },
		deckt: ['/einstellungen/personen?/entfernen'],
		tun: async (e, z) => ({ entfernt: (await person_entfernen(await person_id(e.person), person(z).id)).anzeigename }),
		anzeige: (r) => `${r.entfernt} gehört nicht mehr zum Haushalt.`
	}),
	befehl({
		name: 'personen.zurueckholen',
		beschreibung: 'Nimmt eine entfernte Person wieder auf.',
		art: 'schreibend',
		idempotent: true,
		felder: { person: PERSON },
		deckt: ['/einstellungen/personen?/zurueckholen'],
		tun: async (e, z) => ({ zurueckgeholt: (await person_zurueckholen(await person_id(e.person), person(z).id)).anzeigename }),
		anzeige: (r) => `${r.zurueckgeholt} gehört wieder zum Haushalt.`
	}),
	befehl({
		name: 'personen.passwort_link',
		beschreibung:
			'Erzeugt für eine andere Person mit lokalem Konto einen Link zum neuen Passwort, 24 Stunden und einmal gültig. Die Adresse kommt nur in dieser Antwort. Wird der Schlüssel widerrufen, über den er entstand, gilt er nicht mehr.',
		art: 'schreibend',
		felder: { person: PERSON },
		deckt: ['/einstellungen/personen?/passwort_link'],
		tun: async (e, z) => passwortlink(await person_id(e.person), person(z).id, z.url.origin, z.ingressPfad, z.schluesselId),
		anzeige: (r) => `${r.adresse}\nDer Link für ${r.fuer} gilt einmal, bis ${zeitpunkt(r.bis)}, und steht nur hier.`
	}),
	befehl({
		name: 'personen.bild_zeigen',
		beschreibung: 'Das Profilbild einer Person.',
		art: 'lesend',
		felder: { person: PERSON },
		tun: async (e) => {
			const [b] = await db.select().from(benutzerBild).where(eq(benutzerBild.benutzerId, await person_id(e.person)));
			if (!b) throw new Fachfehler('Diese Person hat kein Bild.', 404);
			return { bild: new Bild(b.mime, b.daten) };
		},
		anzeige: () => 'Mit --ausgabe bild.jpg landet das Bild in einer Datei.'
	})
];

type Schluessel = Awaited<ReturnType<typeof system_schluessel_liste>>[number];
const SCHLUESSEL = {
	Schlüssel: (s: Schluessel) => s.name,
	Darf: (s: Schluessel) => bereich_name(s.bereich),
	Zuletzt: (s: Schluessel) => zeitpunkt(s.zuletztBenutztAm),
	Beginnt: (s: Schluessel) => `${s.anfang}…`
};

const schluessel = [
	befehl({
		name: 'schluessel.liste',
		beschreibung: 'Die eigenen API-Schlüssel und die der Integrationen, nie im Klartext. dieser=true ist der gerade benutzte.',
		art: 'lesend',
		felder: {},
		tun: async (_e, z) => ({
			schluessel: (await schluessel_von(person(z).id)).map((s) => ({ ...s, dieser: s.id === z.schluesselId })),
			integrationen: await system_schluessel_liste()
		}),
		anzeige: (r) => [
			tabelle(r.schluessel, { ...SCHLUESSEL, Hier: (s) => (s.dieser ? 'gerade benutzt' : '') }, 'Du hast keine Schlüssel.'),
			tabelle(r.integrationen, { ...SCHLUESSEL }, null)
		]
	}),
	befehl({
		name: 'schluessel.anlegen',
		beschreibung:
			'Legt einen Schlüssel für die eigene Person an, höchstens mit dem eigenen Bereich. Der Klartext kommt nur in dieser Antwort. Er endet mit dem Schlüssel, über den er angelegt wurde.',
		art: 'schreibend',
		felder: {
			name: text('Wofür', { hoechstens: 60 }),
			home_assistant: frei(ja_nein('Im Bereich haushalt nur die Zahlen für Home Assistant freigeben. Weitere Rechte vergibst du in Styr.')),
			bereich: auswahl('liste: nur Einkaufsliste, haushalt: Schnittstelle v1, alles: wie die Person selbst', API_BEREICHE)
		},
		deckt: ['/einstellungen/kurzbefehle?/anlegen'],
		tun: async (e, z) => {
			if (!bereich_reicht(z.bereich, e.bereich)) throw new Fachfehler('Ein Schlüssel legt nur Schlüssel mit höchstens seinem Bereich an.', 403);
			if (e.home_assistant && e.bereich !== 'haushalt') throw new Fachfehler('Wähle für Home Assistant den Bereich Haushalt.');
			const { id, name, klartext, bereich } = await schluessel_ausstellen(person(z).id, e.name, e.bereich, z.schluesselId, e.home_assistant ? STANDARD : undefined);
			return { id, name, bereich, schluessel: klartext };
		},
		anzeige: (r) => ({ text: `${r.schluessel}\nDer Schlüssel „${r.name}“ steht nur dieses eine Mal hier.`, id: r.id })
	}),
	befehl({
		name: 'schluessel.widerrufen',
		beschreibung: 'Sperrt einen eigenen Schlüssel oder den einer Integration sofort, samt allen, die über ihn entstanden sind.',
		art: 'zerstoerend',
		felder: { schluessel_id: id('Schlüssel aus schluessel.liste') },
		deckt: ['/einstellungen/kurzbefehle?/widerrufen'],
		tun: async (e, z) => {
			if (!(await schluessel_widerrufen(e.schluessel_id, person(z).id))) throw new Fachfehler('Diesen Schlüssel gibt es nicht (mehr).', 404);
			return { widerrufen: true };
		},
		anzeige: () => 'Der Schlüssel gilt nicht mehr.'
	}),
	befehl({
		name: 'schluessel.abmelden',
		beschreibung: 'Widerruft den Schlüssel, mit dem dieser Befehl kommt. Danach gilt er nicht mehr.',
		geltungsbereich: 'liste',
		nur_person: true,
		art: 'zerstoerend',
		felder: {},
		tun: async (_e, z) => ({ widerrufen: await schluessel_widerrufen(z.schluesselId, person(z).id) }),
		anzeige: () => 'Dieser Schlüssel gilt nicht mehr.'
	})
];

const orte = async () => {
	const anzahl = await lagerorte_zaehlen();
	return { lagerorte: (await lagerorte_lesen()).map((o) => ({ ...o, sachen: anzahl[o.schluessel] ?? 0 })) };
};
const orte_text = (r: Awaited<ReturnType<typeof orte>>) =>
	tabelle(r.lagerorte, { Ort: (o) => o.name, Sachen: (o) => String(o.sachen), Vorauswahl: (o) => o.vorauswahl }, null, () => undefined);
const lagerorte = [
	befehl({
		name: 'lagerorte.liste',
		beschreibung: 'Die Lagerorte in ihrer Reihenfolge, mit der Zahl der Sachen darin.',
		art: 'lesend',
		felder: {},
		tun: () => orte(),
		anzeige: (r) => orte_text(r)
	}),
	befehl({
		name: 'lagerorte.anlegen',
		beschreibung: 'Legt einen Lagerort an.',
		art: 'schreibend',
		felder: { name: text('Name', { hoechstens: 30 }) },
		deckt: ['/einstellungen/lagerorte?/anlegen'],
		tun: async (e) => ({ ort: await lagerort_anlegen(e.name) }),
		anzeige: (r) => `„${r.ort.name}“ ist angelegt.`
	}),
	befehl({
		name: 'lagerorte.umbenennen',
		beschreibung: 'Ändert den Namen eines Lagerorts.',
		art: 'schreibend',
		idempotent: true,
		felder: { ort: ORT, name: text('Neuer Name', { hoechstens: 30 }) },
		deckt: ['/einstellungen/lagerorte?/umbenennen'],
		tun: async (e) => {
			await lagerort_umbenennen(await ort_schluessel(e.ort), e.name);
			return orte();
		},
		anzeige: (r) => orte_text(r)
	}),
	befehl({
		name: 'lagerorte.ordnen',
		beschreibung: 'Setzt die Reihenfolge der Lagerorte. „Sonstiges“ steht immer zuletzt und bleibt weg.',
		art: 'schreibend',
		idempotent: true,
		felder: { reihe: mehrere('Alle Orte außer „Sonstiges“ in neuer Reihenfolge', ORT, 20) },
		deckt: ['/einstellungen/lagerorte?/ordnen'],
		tun: async (e) => {
			const reihe: string[] = [];
			for (const o of e.reihe) reihe.push(await ort_schluessel(o));
			await lagerorte_ordnen(reihe);
			return orte();
		},
		anzeige: (r) => orte_text(r)
	}),
	befehl({
		name: 'lagerorte.vorauswahl',
		beschreibung: 'Bestimmt den Ort, der beim Eintragen vorausgewählt ist.',
		art: 'schreibend',
		idempotent: true,
		felder: { ort: ORT },
		deckt: ['/einstellungen/lagerorte?/vorauswahl'],
		tun: async (e) => {
			await lagerort_vorauswahl(await ort_schluessel(e.ort));
			return orte();
		},
		anzeige: (r) => orte_text(r)
	}),
	befehl({
		name: 'lagerorte.entfernen',
		beschreibung: 'Entfernt einen Lagerort. Liegt noch etwas darin, braucht es „ziel“, dorthin wandert alles.',
		art: 'zerstoerend',
		felder: { ort: ORT, ziel: frei(ORT) },
		deckt: ['/einstellungen/lagerorte?/entfernen'],
		tun: async (e) => {
			await lagerort_entfernen(await ort_schluessel(e.ort), e.ziel === undefined ? null : await ort_schluessel(e.ziel));
			return orte();
		},
		anzeige: (r) => orte_text(r)
	})
];

const stationen = [
	befehl({
		name: 'stationen.liste',
		an: stationen_an,
		beschreibung: 'Die Scanstationen und ob sie gekoppelt sind.',
		art: 'lesend',
		felder: {},
		tun: async () => ({ stationen: await stationen_zeigen() }),
		anzeige: (r) =>
			tabelle(
				r.stationen,
				{ Station: (s) => s.name, Stand: (s) => (s.gekoppelt ? 'gekoppelt' : 'nicht gekoppelt'), Zuletzt: (s) => zeitpunkt(s.zuletztGesehen) },
				'Es gibt noch keine Scanstation.'
			)
	}),
	befehl({
		name: 'stationen.anlegen',
		an: stationen_an,
		beschreibung: 'Legt eine Scanstation an. Gekoppelt wird sie mit stationen.koppeln.',
		art: 'schreibend',
		felder: { name: text('Name, etwa „Keller“', { hoechstens: 40 }), ort: frei(ORT) },
		deckt: ['/einstellungen/stationen?/anlegen'],
		tun: async (e, z) => {
			const s = await station_anlegen(e.name, e.ort === undefined ? await erster_ort() : await ort_schluessel(e.ort), person(z).id);
			return { station: { id: s.id, name: s.name, ort: s.ort } };
		},
		anzeige: (r) => ({ text: `„${r.station.name}“ ist angelegt. Als Nächstes: styr stationen koppeln "${r.station.name}"`, id: r.station.id })
	}),
	befehl({
		name: 'stationen.koppeln',
		an: stationen_an,
		beschreibung: 'Erzeugt einen Koppelcode, zehn Minuten und einmal gültig. Das Gerät öffnet damit „adresse“.',
		art: 'schreibend',
		felder: { station: kennung('Station') },
		deckt: ['/einstellungen/stationen?/koppeln'],
		tun: async (e, z) => koppelangaben(await station_id(e.station), direkte_adresse(z.url.origin, z.ingressPfad)),
		anzeige: (r) =>
			`Auf dem Gerät öffnen: ${r.adresse ?? '/station/koppeln unter der eigenen Adresse von Styr'}\nCode: ${r.code} (gilt bis ${zeitpunkt(r.bis)})`
	}),
	befehl({
		name: 'stationen.entfernen',
		an: stationen_an,
		beschreibung: 'Entfernt eine Scanstation; ihr Gerät ist sofort draußen.',
		art: 'zerstoerend',
		felder: { station: kennung('Station') },
		deckt: ['/einstellungen/stationen?/entfernen'],
		tun: async (e) => {
			if (!(await station_entfernen(await station_id(e.station)))) throw new Fachfehler('Diese Station gibt es nicht.', 404);
			return { entfernt: true };
		},
		anzeige: () => 'Die Station ist entfernt.'
	})
];

const abo_text = ({ abo }: { abo: Awaited<ReturnType<typeof abo_adressen>> }) =>
	abo ? `Zum Abonnieren: ${abo.webcal}\nOder: ${abo.https}` : 'Es gibt kein Kalender-Abo. Einrichten mit: styr kalender einrichten';

/** Kommt der Befehl über Home Assistant, und Styr kennt seine Adresse nicht, gäbe es nur eine, die nicht geht. */
function abo_url(z: Zugriff): URL {
	const direkt = direkte_adresse(z.url.origin, z.ingressPfad);
	if (!direkt) throw new Fachfehler(braucht_adresse('Das Abo braucht'), 409);
	return new URL(direkt);
}

const kalender = [
	befehl({
		name: 'kalender.zeigen',
		beschreibung: 'Die Adresse des Kalender-Abos mit dem Essensplan. Wer sie kennt, liest mit.',
		art: 'lesend',
		felder: {},
		tun: async (_e, z) => ({ abo: (await abo_token()) ? await abo_adressen(abo_url(z)) : null }),
		anzeige: (r) => abo_text(r)
	}),
	befehl({
		name: 'kalender.einrichten',
		beschreibung: 'Richtet das Kalender-Abo ein. Gibt es schon eins, bleibt seine Adresse.',
		art: 'schreibend',
		idempotent: true,
		felder: {},
		deckt: ['/einstellungen/kalender?/einrichten'],
		tun: async (_e, z) => {
			const url = abo_url(z);
			await abo_einrichten();
			return { abo: await abo_adressen(url) };
		},
		anzeige: (r) => abo_text(r)
	}),
	befehl({
		name: 'kalender.erneuern',
		beschreibung: 'Ersetzt die Adresse des Kalender-Abos. Die alte gilt nicht mehr, alle müssen neu abonnieren.',
		art: 'zerstoerend',
		felder: {},
		deckt: ['/einstellungen/kalender?/erneuern'],
		tun: async (_e, z) => {
			const url = abo_url(z);
			await abo_erneuern();
			return { abo: await abo_adressen(url) };
		},
		anzeige: (r) => ['Die alte Adresse gilt nicht mehr. Neu:', abo_text(r)]
	}),
	befehl({
		name: 'kalender.beenden',
		beschreibung: 'Beendet das Kalender-Abo für alle.',
		art: 'zerstoerend',
		idempotent: true,
		felder: {},
		deckt: ['/einstellungen/kalender?/beenden'],
		tun: async () => {
			await abo_beenden();
			return { abo: null };
		},
		anzeige: () => 'Das Kalender-Abo ist beendet.'
	})
];

const verbindungen = [
	befehl({
		name: 'verbindungen.zeigen',
		beschreibung: 'Ob Styr mit Pleje (Pflege von Haus und Technik) und Kvit (Kassenbons) verbunden ist. Fragt bei Pleje kurz nach.',
		art: 'lesend',
		aussenwelt: true,
		felder: {},
		tun: async (_e, z) => {
			const k = await kvit_lesen();
			return { pleje: await pleje_stand(), pflege_zeigen: person(z).pflegeZeigen, kvit: k && { url: k.url } };
		},
		anzeige: ({ pleje: p, pflege_zeigen, kvit }) => [
			p.stand === 'aus'
				? 'Styr ist nicht mit Pleje verbunden.'
				: p.stand === 'fehler'
					? `Verbunden mit Pleje (${p.url}), aber: ${p.fehler}`
					: `Verbunden mit Pleje (${p.url})${p.gegenseitig ? '' : ', nur in eine Richtung'}. Die Kachel auf Heute ist ${an_aus(pflege_zeigen)}.`,
			kvit && `Kassenbons kommen aus Kvit (${kvit.url}).`
		]
	}),
	befehl({
		name: 'verbindungen.verbinden',
		beschreibung:
			'Verbindet Styr mit Pleje, in beide Richtungen. Ohne „schluessel“ prüft es die bestehende Verbindung neu. Der Schlüssel, den Pleje dabei bekommt, endet mit dem, über den dieser Befehl kam.',
		art: 'schreibend',
		idempotent: true,
		aussenwelt: true,
		felder: { url: text('Adresse von Pleje', { hoechstens: 300 }), schluessel: frei(geheim('Schlüssel aus Pleje')) },
		deckt: ['/einstellungen/verbindungen?/verbinden', 'POST /api/v1/verbund'],
		tun: async (e, z) => {
			const r = await verbinden(
				{ url: e.url, schluessel: e.schluessel ?? '', vorschlag: z.ingressPfad ? null : z.url.origin },
				{ von: person(z).id, ueber: z.schluesselId }
			);
			return { verbunden: true, gegenseitig: r.gegenseitig, grund: r.gegenseitig ? null : r.grund };
		},
		anzeige: (r) => (r.gegenseitig ? 'Styr und Pleje sind verbunden.' : `Verbunden, aber nur in eine Richtung: ${r.grund}`)
	}),
	befehl({
		name: 'verbindungen.trennen',
		beschreibung: 'Trennt Styr und Pleje auf beiden Seiten, oder Kvit: Dann gilt der Schlüssel nicht mehr, mit dem es hereinkommt.',
		art: 'zerstoerend',
		idempotent: true,
		aussenwelt: true,
		felder: { app: frei(auswahl('Welche App, Standard pleje', ['pleje', 'kvit'])) },
		deckt: ['/einstellungen/verbindungen?/trennen', '/einstellungen/verbindungen?/kvit_trennen', 'DELETE /api/v1/verbund/[app]'],
		tun: async (e) => {
			await (e.app === 'kvit' ? kvit_trennen() : trennen());
			return { getrennt: true, app: e.app ?? 'pleje' };
		},
		anzeige: (r) => `Styr und ${r.app === 'kvit' ? 'Kvit' : 'Pleje'} sind getrennt.`
	}),
	befehl({
		name: 'verbindungen.kachel',
		beschreibung: 'Blendet die Pflege-Kachel auf „Heute“ für die eigene Person ein oder aus.',
		art: 'schreibend',
		idempotent: true,
		felder: { an: ja_nein('An oder aus') },
		deckt: ['/einstellungen/verbindungen?/kachel'],
		tun: async (e, z) => {
			await pflege_zeigen_setzen(person(z).id, e.an);
			return { pflege_zeigen: e.an };
		},
		anzeige: (r) => `Die Kachel auf Heute ist ${an_aus(r.pflege_zeigen)}.`
	})
];

export const befehle = [
	...profil,
	...mitteilungen,
	...personen,
	...schluessel,
	...lagerorte,
	...stationen,
	...kalender,
	...verbindungen
];
