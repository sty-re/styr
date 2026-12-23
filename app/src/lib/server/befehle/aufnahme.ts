/**
 * Befehle für das Aufnehmen beim Kochen (../aufnahme.ts, docs/aufnehmen.md).
 * Ohne „aufnahme“ ist die gemeint, die gerade läuft: In einer Küche ist
 * das fast immer eine.
 */
import { dauer, menge, sache, tabelle, zeitpunkt, type Anzeige } from './anzeige';
import { befehl, person, type Zugriff } from './befehl';
import { bild, bild_auspacken, frei, ganzzahl, ja_nein, leerbar, mehrere, text, zahl } from './felder';
import { kennung, rezept_id } from './kennung';
import { MINUTEN, PORTIONEN } from './rezept_felder';
import { hineingekommen, pruefliste, SCHON_EINGETRAGEN, type Handlung } from '#lib/aufnahme';
import { eingabe_zerlegen, falten } from '#lib/eingabe';
import { alle_zutaten, HOECHSTENS } from '#lib/rezept_dokument';
import {
	aufnahme_beginnen,
	aufnahme_fertig,
	aufnahme_handeln,
	aufnahme_lesen,
	aufnahme_uebernehmen,
	aufnahme_verwerfen,
	aufnahme_zurueck,
	aufnahmen_lesen,
	laufende_aufnahme,
	laufzeiten,
	NICHT_LEER,
	vergleich,
	vorschlaege,
	type Stand
} from '../aufnahme';
import { Fachfehler } from '../fehler';
import { GESAGTES_HOECHSTENS, gesagtes_deuten } from '../gesprochen';
import { bekannte_lebensmittel } from '../lebensmittel';
import { dokument_lesen } from '../rezept_dokument';
import { SCHRITTBILD_HOECHSTGROESSE, schrittbild_speichern } from '../schrittbilder';
import { waage_sicht } from '../waage';

const AUFNAHME = frei(kennung('Aufnahme (ohne Angabe die laufende)'));
const SCHRITT = text('Nummer des Schritts in der Aufnahme ab 1, oder seine ID', { hoechstens: 36 });
const ZUTAT = text('Zutat der Aufnahme: ID oder Name, auch „Zutat 1“', { hoechstens: HOECHSTENS.name });
const NAME = text('Wie die Zutat heißt', { hoechstens: HOECHSTENS.name });
const DAZU = frei(ja_nein('Gehört zu dem, was gerade läuft, auch wenn es allein weiterköchelt. Sonst beginnt daneben ein neuer Schritt'));

async function finden(k?: string): Promise<Stand> {
	const a = k === undefined ? await laufende_aufnahme() : await aufnahme_lesen(await entwurf_id(k));
	if (!a) throw new Fachfehler(k === undefined ? 'Gerade wird nichts aufgenommen. Mit aufnahme.beginnen anfangen.' : `Die Aufnahme „${k}“ gibt es nicht.`, 404);
	return a;
}

/** Beim Nachkochen heißt der Entwurf wie das Rezept: Der Name meint dann die Aufnahme. */
async function entwurf_id(k: string): Promise<string> {
	const alle = await aufnahmen_lesen();
	const treffer = alle.filter((a) => [a.id, a.rezeptId].includes(k.toLowerCase()) || (a.titel && falten(a.titel) === falten(k)));
	if (treffer.length > 1) throw new Fachfehler(`„${k}“ ist nicht eindeutig. Bitte eine ID angeben: ${treffer.map((a) => a.rezeptId).join(', ')}.`, 409);
	return treffer[0]?.rezeptId ?? '';
}

function zutat_in(a: Stand, k: string): string {
	const treffer = alle_zutaten(a.dokument).filter((z) => z.id === k.toLowerCase() || falten(z.name) === falten(k));
	if (treffer.length === 1) return treffer[0].id;
	if (treffer.length === 0) throw new Fachfehler(`Die Zutat „${k}“ steht nicht in dieser Aufnahme.`, 404);
	throw new Fachfehler(`„${k}“ steht mehrmals in der Aufnahme. Bitte eine ID angeben: ${treffer.map((z) => `${z.id} (${sache(z)})`).join(', ')}.`, 409);
}

function schritt_in(a: Stand, k: string): string {
	const s = /^\d{1,3}$/.test(k.trim()) ? a.dokument.schritte[Number(k) - 1] : a.dokument.schritte.find((x) => x.id === k.trim().toLowerCase());
	if (!s) throw new Fachfehler(`Den Schritt „${k}“ gibt es in dieser Aufnahme nicht.`, 404);
	return s.id;
}

/** Was Menschen und Assistenten von einer Aufnahme sehen. */
async function lage(a: Stand, was?: string | null) {
	const lauf = laufzeiten(a);
	const v = a.lage.phase === 'durchsehen' ? await vergleich(a) : null;
	return {
		aufnahme: {
			id: a.rezeptId,
			titel: a.dokument.titel || null,
			nachgekocht: a.original,
			phase: a.lage.phase,
			schritte: a.dokument.schritte.map((s, i) => ({
				nr: i + 1,
				id: s.id,
				text: s.text || null,
				laeuft_s: lauf.has(s.id) ? Math.round(lauf.get(s.id)! / 1000) : null,
				gemessen_s: s.dauer_gemessen_s || null,
				dauer_s: s.dauer_s,
				foto: s.bildId !== null,
				zutaten: s.zutaten.map((z) => ({ id: z.id, name: z.name, ...hineingekommen(z), gemessen: z.gemessen }))
			})),
			...(v ? { abweichungen: v.abweichungen, stand: v.stand } : {})
		},
		...(was === undefined ? {} : { was })
	};
}
type Lage = Awaited<ReturnType<typeof lage>>;

function lage_text({ aufnahme: a }: Lage): Anzeige {
	return [
		{ text: `${a.titel ?? 'Neues Rezept'}${a.phase === 'durchsehen' ? ', zum Durchsehen' : ''}`, id: a.id },
		tabelle(
			a.schritte,
			{
				Schritt: (s) => s.nr,
				'': (s) => s.text ?? 'noch kein Verb',
				Zutaten: (s) => s.zutaten.map(sache).join(', '),
				Zeit: (s) => (s.laeuft_s !== null ? `läuft seit ${dauer(s.laeuft_s)}` : s.dauer_s ? dauer(s.dauer_s) : ''),
				Foto: (s) => s.foto
			},
			'Es steht noch nichts darin.'
		),
		'abweichungen' in a && a.abweichungen
			? tabelle(a.abweichungen, { Anders: (x) => x.name, Schritt: (x) => x.schritt, 'Im Rezept': (x) => x.alt, 'Beim Kochen': (x) => x.neu }, 'Es war nichts anders als im Rezept.')
			: null,
		'stand' in a && a.abweichungen?.length ? `Stand zum Übernehmen: ${a.stand}` : null
	];
}

const tun = async (a: Stand, h: Handlung, id: string = crypto.randomUUID()) => lage(await aufnahme_handeln(a.rezeptId, h, id));
const wohin = (a: Stand, e: { schritt?: string; dazu?: boolean }) => ({ ...(e.schritt === undefined ? {} : { schritt: schritt_in(a, e.schritt) }), dazu: e.dazu });

/** Wo eine beendete Aufnahme gelandet ist. */
async function ergebnis(id: string | null) {
	const r = id ? await dokument_lesen(id) : null;
	return { rezept: r ? { id: r.id, titel: r.dokument.titel } : null };
}
const benutzer_id = (z: Zugriff) => person(z).id;

export const befehle = [
	befehl({
		name: 'aufnahme.beginnen',
		beschreibung:
			'Nimmt ab jetzt beim Kochen ein Rezept auf: Zutaten, Schritte und Zeiten entstehen nebenbei. Ohne „rezept“ ein neues, mit „rezept“ wird dieses nachgekocht; es selbst ändert sich erst mit aufnahme.uebernehmen.',
		art: 'schreibend',
		felder: { rezept: frei(kennung('Rezept zum Nachkochen')), portionen: frei(PORTIONEN) },
		deckt: ['POST /rezepte/aufnehmen'],
		tun: async (e, z) => {
			const rezept = e.rezept === undefined ? undefined : await rezept_id(e.rezept);
			const id = await aufnahme_beginnen({ id: crypto.randomUUID(), rezept, portionen: e.portionen }, benutzer_id(z));
			return lage((await aufnahme_lesen(id))!);
		},
		anzeige: (r) => ({ text: r.aufnahme.nachgekocht ? `Styr nimmt auf, wie du „${r.aufnahme.titel}“ kochst.` : 'Styr nimmt auf.', id: r.aufnahme.id })
	}),
	befehl({
		name: 'aufnahme.zeigen',
		beschreibung: 'Was die laufende Aufnahme bisher enthält, mit laufenden Uhren. Nach dem Beenden eines nachgekochten Rezepts auch, was anders war.',
		art: 'lesend',
		felder: { aufnahme: AUFNAHME },
		tun: async (e): Promise<Lage | { aufnahme: null }> =>
			e.aufnahme === undefined && !(await laufende_aufnahme()) ? { aufnahme: null } : lage(await finden(e.aufnahme)),
		anzeige: (r) => (r.aufnahme ? lage_text(r as Lage) : 'Gerade wird nichts aufgenommen.')
	}),
	befehl({
		name: 'aufnahme.liste',
		beschreibung: 'Alle offenen Aufnahmen, auch solche, die noch durchgesehen werden müssen.',
		art: 'lesend',
		felder: {},
		tun: async () => ({ aufnahmen: (await aufnahmen_lesen()).map((a) => ({ id: a.rezeptId, titel: a.titel || null, art: a.art, phase: a.phase, begonnen: a.begonnenAm.toISOString(), von: a.von })) }),
		anzeige: (r) =>
			tabelle(
				r.aufnahmen,
				{ Aufnahme: (a) => a.titel ?? 'Neues Rezept', Stand: (a) => (a.phase === 'laeuft' ? 'läuft' : 'zum Durchsehen'), Begonnen: (a) => zeitpunkt(a.begonnen), Von: (a) => a.von },
				'Es gibt keine offene Aufnahme.'
			)
	}),
	befehl({
		name: 'aufnahme.vorschlaege',
		beschreibung: 'Was auf der Waage liegen könnte: Namen nach üblichen Mengen, Vorrat und den schon genannten Zutaten.',
		art: 'lesend',
		felder: { aufnahme: AUFNAHME, g: frei(ganzzahl('Gewicht in g. Ohne Angabe das der Waage', { von: 1, bis: 100_000 })) },
		tun: async (e) => {
			const a = e.aufnahme === undefined ? await laufende_aufnahme() : await finden(e.aufnahme);
			return { namen: a ? await vorschlaege(a, e.g ?? waage_sicht().gewicht?.g ?? null) : [] };
		},
		anzeige: (r) => (r.namen.length > 0 ? r.namen.join(', ') : 'Dazu fällt Styr nichts ein.')
	}),
	befehl({
		name: 'aufnahme.wiegen',
		beschreibung:
			'Nimmt auf, was gewogen wurde. Ohne „g“ gilt, was gerade ruhig auf der Küchenwaage liegt. Ohne „name“ heißt es „Zutat 1“, bis es jemand benennt.',
		art: 'schreibend',
		felder: { aufnahme: AUFNAHME, g: frei(ganzzahl('Gewicht in g', { von: 1, bis: 100_000 })), name: frei(NAME), schritt: frei(SCHRITT), dazu: DAZU },
		deckt: ['POST /rezepte/[id]/aufnehmen/stand'],
		tun: async (e) => {
			const a = await finden(e.aufnahme);
			const { gewicht: w, aufnahme: zeigt } = waage_sicht();
			if (e.g === undefined && !(w?.stabil && !w.ueberlast && w.g > 0)) throw new Fachfehler('Auf der Waage liegt gerade nichts Ruhiges. Bitte „g“ angeben.', 409);
			const tara_nr = e.g === undefined && zeigt?.rezeptId === a.rezeptId ? zeigt.tara_nr : undefined;
			return tun(a, { art: 'wiegen', g: e.g ?? w!.g, name: e.name, tara_nr, ...wohin(a, e) });
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'aufnahme.zutat_dazu',
		beschreibung: 'Nimmt eine Zutat auf, die niemand wiegt: „2 EL Olivenöl“, „1 Zwiebel“ oder „Salz“.',
		art: 'schreibend',
		felder: { aufnahme: AUFNAHME, eingabe: text('Menge, Einheit und Name', { hoechstens: HOECHSTENS.name }), schritt: frei(SCHRITT), dazu: DAZU },
		tun: async (e) => {
			const a = await finden(e.aufnahme);
			return tun(a, { art: 'zutat_dazu', ...eingabe_zerlegen(e.eingabe), ...wohin(a, e) });
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'aufnahme.zutat_aendern',
		beschreibung: 'Benennt eine Zutat der Aufnahme oder berichtigt ihre Menge.',
		art: 'schreibend',
		idempotent: true,
		felder: {
			aufnahme: AUFNAHME,
			zutat: ZUTAT,
			name: frei(NAME),
			menge: leerbar(zahl('Menge, null: keine', { von: 0.001, bis: 1_000_000 })),
			einheit: leerbar(text('Einheit in der Einzahl: g, EL, Dose', { hoechstens: HOECHSTENS.kurz }))
		},
		tun: async (e) => {
			let a = await finden(e.aufnahme);
			const id = zutat_in(a, e.zutat);
			if (e.name === undefined && e.menge === undefined && e.einheit === undefined) throw new Fachfehler('Bitte „name“ oder „menge“ angeben.');
			if (e.menge !== undefined || e.einheit !== undefined) {
				const z = alle_zutaten(a.dokument).find((x) => x.id === id)!;
				const jetzt = hineingekommen(z);
				a = await aufnahme_handeln(
					a.rezeptId,
					{ art: 'menge_aendern', zutat: id, menge: e.menge === undefined ? jetzt.menge : e.menge, einheit: e.einheit === undefined ? jetzt.einheit : e.einheit },
					crypto.randomUUID()
				);
			}
			return e.name === undefined ? lage(a) : tun(a, { art: 'umbenennen', zutat: id, name: e.name });
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'aufnahme.sagen',
		beschreibung:
			'Nimmt auf, was jemand beim Kochen sagt: „zwei Esslöffel Olivenöl“, „jetzt anbraten“, „fertig“, „das waren 300 Gramm Linsen“ oder ein freier Satz. Liegt etwas auf der Waage, genügt der Name. Löschen, Zurücknehmen und Beenden geht damit nicht, dafür gibt es eigene Befehle. Was Styr nicht selbst versteht, geht an den Dienst, den die Instanz zum Lesen eingerichtet hat, sonst nirgendwohin.',
		art: 'schreibend',
		hinaus: 'lesen',
		felder: { aufnahme: AUFNAHME, gesagt: text('Was gesagt wurde', { hoechstens: GESAGTES_HOECHSTENS }) },
		deckt: ['POST /rezepte/sprache/zerlegen'],
		tun: async (e, z) => {
			let a = await finden(e.aufnahme);
			if (a.lage.phase !== 'laeuft') throw new Fachfehler('Diese Aufnahme ist schon beendet.', 409);
			const w = waage_sicht();
			const liegt = w.aufnahme?.rezeptId === a.rezeptId && w.gewicht?.stabil && !w.gewicht.ueberlast && w.gewicht.g >= 2 ? { g: w.gewicht.g, tara_nr: w.aufnahme.tara_nr } : null;
			const { handlungen, sagen } = await gesagtes_deuten(e.gesagt, a, { liegt, bekannte: (await bekannte_lebensmittel()).map((l) => l.name) }, z.freigabe ?? null, benutzer_id(z), z.signal);
			if (handlungen.length === 0) throw new Fachfehler(sagen ?? 'Das hat Styr nicht verstanden.', 422);
			let hinweis = sagen;
			for (const { id, handlung } of handlungen) {
				try {
					a = await aufnahme_handeln(a.rezeptId, handlung, id);
				} catch (f) {
					// Das Gewicht hat gerade die Waage eingetragen. Was danach gesagt ist, gehört dorthin.
					if (!(f instanceof Fachfehler) || f.message !== SCHON_EINGETRAGEN) throw f;
					hinweis ??= f.message;
				}
			}
			return { ...(await lage(await finden(a.rezeptId))), hinweis };
		},
		anzeige: (r) => [r.hinweis, ...[lage_text(r)].flat()]
	}),
	befehl({
		name: 'aufnahme.verb',
		beschreibung:
			'Beginnt einen Schritt: „Anbraten“, „Köcheln“, „Backen“ oder ein eigenes Verb. Styr baut daraus den Satz, und die Uhr läuft. Mit „schritt“ bekommt nur dieser Schritt ein anderes Verb.',
		art: 'schreibend',
		felder: { aufnahme: AUFNAHME, verb: text('Was getan wird, in der Grundform', { hoechstens: HOECHSTENS.kurz }), schritt: frei(SCHRITT) },
		tun: async (e) => {
			const a = await finden(e.aufnahme);
			return tun(a, { art: 'verb', verb: e.verb, ...(e.schritt === undefined ? {} : { schritt: schritt_in(a, e.schritt) }) });
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'aufnahme.schritt_aendern',
		beschreibung: 'Schreibt den Satz eines Schritts selbst oder trägt seine Zeit ein.',
		art: 'schreibend',
		idempotent: true,
		felder: { aufnahme: AUFNAHME, schritt: SCHRITT, text: frei(text('Der Satz, ohne Mengen', { hoechstens: HOECHSTENS.text })), dauer_minuten: leerbar(MINUTEN) },
		tun: async (e) => {
			let a = await finden(e.aufnahme);
			const schritt = schritt_in(a, e.schritt);
			if (e.text === undefined && e.dauer_minuten === undefined) throw new Fachfehler('Bitte „text“ oder „dauer_minuten“ angeben.');
			if (e.text !== undefined) a = await aufnahme_handeln(a.rezeptId, { art: 'text', schritt, text: e.text }, crypto.randomUUID());
			return e.dauer_minuten === undefined ? lage(a) : tun(a, { art: 'zeit', schritt, sekunden: e.dauer_minuten === null ? null : e.dauer_minuten * 60 });
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'aufnahme.schritt_beginnen',
		beschreibung: 'Beginnt beim Nachkochen einen Schritt, der schon im Rezept steht. Was allein läuft, läuft daneben weiter.',
		art: 'schreibend',
		felder: { aufnahme: AUFNAHME, schritt: SCHRITT },
		tun: async (e) => {
			const a = await finden(e.aufnahme);
			return tun(a, { art: 'schritt_beginnen', schritt: schritt_in(a, e.schritt) });
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'aufnahme.schritt_fertig',
		beschreibung: 'Hält die Uhr eines Schritts an, ohne „schritt“ die des laufenden. Beim Nachkochen beginnt damit der nächste.',
		art: 'schreibend',
		felder: { aufnahme: AUFNAHME, schritt: frei(SCHRITT) },
		tun: async (e) => {
			const a = await finden(e.aufnahme);
			return tun(a, { art: 'schritt_fertig', ...(e.schritt === undefined ? {} : { schritt: schritt_in(a, e.schritt) }) });
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'aufnahme.entfernen',
		beschreibung: 'Nimmt eine Zutat oder einen ganzen Schritt aus der Aufnahme. Mit aufnahme.zurueck kommt sie wieder.',
		art: 'schreibend',
		felder: { aufnahme: AUFNAHME, zutat: frei(ZUTAT), schritt: frei(SCHRITT) },
		tun: async (e) => {
			const a = await finden(e.aufnahme);
			if ((e.zutat === undefined) === (e.schritt === undefined)) throw new Fachfehler('Bitte „zutat“ oder „schritt“ angeben.');
			return tun(a, e.zutat === undefined ? { art: 'schritt_weg', schritt: schritt_in(a, e.schritt!) } : { art: 'zutat_weg', zutat: zutat_in(a, e.zutat) });
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'aufnahme.foto',
		beschreibung: 'Hängt ein Foto an den laufenden Schritt, oder an „schritt“.',
		art: 'schreibend',
		felder: { aufnahme: AUFNAHME, bild: bild(), schritt: frei(SCHRITT) },
		deckt: ['POST /rezepte/[id]/aufnehmen/foto'],
		tun: async (e) => {
			const a = await finden(e.aufnahme);
			const schritt = e.schritt === undefined ? undefined : schritt_in(a, e.schritt);
			const { daten, typ } = bild_auspacken(e.bild, SCHRITTBILD_HOECHSTGROESSE);
			const id = await schrittbild_speichern(a.rezeptId, daten, typ);
			if (!id) throw new Fachfehler('Diese Aufnahme gibt es nicht mehr.', 404);
			return tun(a, { art: 'foto', bild: id, schritt }, id);
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'aufnahme.zurueck',
		beschreibung: 'Nimmt die letzte Handlung der Aufnahme zurück, gleich ob von der Waage, vom Telefon oder von hier. Mehrmals geht auch.',
		art: 'schreibend',
		felder: { aufnahme: AUFNAHME },
		tun: async (e) => {
			const { stand, was } = await aufnahme_zurueck((await finden(e.aufnahme)).rezeptId, crypto.randomUUID());
			return lage(stand, was);
		},
		anzeige: (r) => [r.was ? `Zurückgenommen: ${r.was}.` : 'Es gibt nichts zurückzunehmen.', ...[lage_text(r)].flat()]
	}),
	befehl({
		name: 'aufnahme.beenden',
		beschreibung: 'Das Kochen ist vorbei: Uhren anhalten, gemessene Werte glätten. Fertig ist das Rezept erst mit aufnahme.fertig oder aufnahme.uebernehmen.',
		art: 'schreibend',
		felder: { aufnahme: AUFNAHME },
		tun: async (e) => {
			const r = await tun(await finden(e.aufnahme), { art: 'beenden' });
			const a = await finden(r.aufnahme.id);
			return { ...r, gemessen: a.original ? [] : pruefliste(a.dokument).flatMap((s) => s.zeilen.flatMap((z) => (z.genau === null ? [] : [{ ...z, schritt: s.titel }]))) };
		},
		anzeige: (r) => [
			...[lage_text(r)].flat(),
			tabelle(
				r.gemessen,
				{
					Schritt: (z) => z.schritt,
					Wert: (z) => z.name,
					Gemessen: (z) => (z.art === 'zeit' ? dauer(z.genau) : menge(z.genau, 'g')),
					Geglättet: (z) => (z.art === 'zeit' ? dauer(z.rund) : menge(z.rund, 'g'))
				},
				null
			)
		]
	}),
	befehl({
		name: 'aufnahme.runden',
		beschreibung: 'Nimmt nach dem Beenden die geglätteten Werte oder genau die gemessenen, für alles oder für eine Zutat oder die Zeit eines Schritts.',
		art: 'schreibend',
		idempotent: true,
		felder: { aufnahme: AUFNAHME, runden: ja_nein('true: geglättet, false: wie gemessen'), zutat: frei(ZUTAT), schritt: frei(SCHRITT) },
		tun: async (e) => {
			const a = await finden(e.aufnahme);
			if (a.original) throw new Fachfehler('Beim Nachkochen wird verglichen, nicht gerundet. Siehe aufnahme.uebernehmen.', 409);
			const eintrag = e.zutat !== undefined ? zutat_in(a, e.zutat) : e.schritt !== undefined ? schritt_in(a, e.schritt) : undefined;
			return tun(a, { art: 'runden', runden: e.runden, ...(eintrag ? { eintrag } : {}) });
		},
		anzeige: (r) => lage_text(r)
	}),
	befehl({
		name: 'aufnahme.fertig',
		beschreibung: 'Macht aus der Aufnahme ein Rezept, aus einem nachgekochten eine Variante. Ohne „titel“ nimmt Styr einen nach den Zutaten.',
		art: 'schreibend',
		felder: { aufnahme: AUFNAHME, titel: frei(text('Name des Rezepts', { hoechstens: HOECHSTENS.titel })), portionen: frei(PORTIONEN) },
		tun: async (e) => ergebnis(await aufnahme_fertig((await finden(e.aufnahme)).rezeptId, { titel: e.titel, portionen: e.portionen })),
		anzeige: (r) => (r.rezept ? { text: `„${r.rezept.titel}“ steht jetzt unter Rezepte.`, id: r.rezept.id } : 'Die Aufnahme ist beendet.')
	}),
	befehl({
		name: 'aufnahme.uebernehmen',
		beschreibung:
			'Übernimmt, was beim Nachkochen anders war, ins Rezept. Der Stand davor bleibt als Fassung. „stand“ steht nach aufnahme.beenden in aufnahme.zeigen neben „abweichungen“. Hat sich seither etwas geändert, noch einmal ansehen. „mit“ nennt die IDs, die ins Rezept sollen, ohne Angabe alle.',
		art: 'schreibend',
		felder: {
			stand: text('„stand“ aus aufnahme.zeigen', { hoechstens: 100 }),
			aufnahme: AUFNAHME,
			mit: frei(mehrere('Abweichungen, die ins Rezept sollen', text('ID der Abweichung', { hoechstens: 80 }), 5000))
		},
		tun: async (e, z) => ergebnis(await aufnahme_uebernehmen((await finden(e.aufnahme)).rezeptId, { mit: e.mit, stand: e.stand }, benutzer_id(z))),
		anzeige: (r) => (r.rezept ? { text: `„${r.rezept.titel}“ ist geändert. Der Stand davor steht unter den Fassungen.`, id: r.rezept.id } : 'Die Aufnahme ist beendet.')
	}),
	befehl({
		name: 'aufnahme.verwerfen',
		beschreibung: 'Löscht die Aufnahme. Ein nachgekochtes Rezept bleibt, wie es war.',
		art: 'zerstoerend',
		felder: { aufnahme: kennung('Aufnahme'), nur_leer: frei(ja_nein('Nur, wenn noch nichts eingetragen ist')) },
		tun: async (e) => {
			if ((await aufnahme_verwerfen((await finden(e.aufnahme)).rezeptId, { nur_leer: e.nur_leer })) === undefined) throw NICHT_LEER();
			return { verworfen: true };
		},
		anzeige: () => 'Die Aufnahme ist gelöscht.'
	})
];
