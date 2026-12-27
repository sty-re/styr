/**
 * Mehrere Editoren am selben Rezept, in zufälliger Folge: zwei Tabs eines
 * Geräts mit **gemeinsamer** Ablage und ein zweites Gerät. Getippt,
 * gelöscht, verschoben und zurückgenommen wird, Fotos kommen und gehen, das
 * Netz fällt aus, Antworten gehen verloren, ein Proxy antwortet mit 404, die
 * Ablage ist voll oder von einem alten Tab blockiert, Tabs stürzen ab, ohne
 * noch etwas zu tun, jemand löscht das Rezept oder räumt den leeren Entwurf
 * weg, meldet sich ab, und jemand anderes meldet sich an. Mit und ohne Web
 * Locks. In jedem zweiten Lauf wird derselbe Entwurf dabei beim Kochen
 * aufgenommen, auf beiden Geräten: Zutaten, Verben, Fotos und Rückgängig,
 * oft ohne Netz.
 *
 * Es läuft der echte Editor mit der echten Leitung und Ablage
 * (tests/browser_pappe.ts ersetzt nur Browser und Server). Jede Eingabe ist
 * ein Wort, das es nur einmal gibt. Am Ende gilt:
 *
 * - Was bestätigt oder im Gerät gemerkt war, steht im Rezept, in einer
 *   Fassung oder noch in der Ablage, außer jemand hat es selbst weggenommen.
 * - Zu jeder Foto-Id, die irgendwo steht, gibt es die Bytes. Auch ein Foto,
 *   das der Server nicht nimmt, liegt noch im Gerät.
 * - Verworfen ist nur, was jemand beim Verwerfen auch gesehen hat.
 * - Wer sich abgemeldet hat, schickt nichts mehr.
 * - Nichts liegt unter einer anderen Person als der, die es gemacht hat.
 * - „Fertig“ mit Erfolg heißt: veröffentlicht, und zwar das Gezeigte.
 * - Kein Editor hält sich für fertig gesichert, solange der Server etwas von
 *   ihm annimmt oder angenommen hat, wovon er nichts weiß.
 * - Jede Handlung der Aufnahme kommt an, genau einmal und in der
 *   Reihenfolge, in der sie auf ihrer Seite geschah.
 *
 * Scheitert ein Lauf, nennt der Test seine Nummer: `LAUF=123` spielt nur
 * diesen nach. `AUFNAHME=an` und `aus` legen fest, ob aufgenommen wird, sonst
 * entscheidet es die Nummer.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Datensatz } from '#lib/rezept_ablage';
import { neue_lage, OHNE_INHALT, type Handlung } from '#lib/aufnahme';
import { Aufnahmeleitung } from '#lib/aufnahme.svelte';
import { mit_wartendem, type Handlungen } from '#lib/aufnahme_schlange';
import type { Angebot } from '#lib/rezept_leitung';
import { geputzt, gleich } from '#lib/rezept_abgleich';
import { rezept_leer, schritt_aendern, schritt_einfuegen, schritt_entfernen, schritt_verschieben } from '#lib/rezept_bearbeiten';
import { alle_fotos, alle_zutaten, neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { RezeptEditor } from '#lib/rezept_editor.svelte';
import { Bereich, Server, Tab, geraet, kopie, seite_html, type Geraet } from './browser_pappe';

vi.mock('#lib/netz', () => ({ offline: () => false, am_netz: (f: unknown) => f instanceof TypeError }));
vi.mock('#lib/pfad', () => ({ pfad: (p: string) => p }));

const LAEUFE = Number(process.env.LAEUFE ?? 160);
/** Zum Weitersuchen mit anderen Folgen: `AB=1000 LAEUFE=800`. */
const AB = Number(process.env.AB ?? 0);
const GRUPPEN = 8;
/** Folgen, die beim Suchen einmal etwas gefunden haben. Sie laufen immer mit, die zweiten mit einer Aufnahme. */
const FRUEHERE = [5227, 80413, 90423, 100657, 100737, 101298, 101416, 302813, 311230, 400695, 407748, 408743, 408847, 503637, 811315];
const FRUEHERE_AUFNAHMEN = [1101, 1190, 1470, 2009, 2121, 2259, 1000289, 1000389, 1001461, 1004905, 1008096, 2010436];
const SCHRITTE = 45;
const REZEPT = '11111111-1111-4111-8111-111111111111';
const PERSONEN = ['anna', 'ben'];

/** Zufall, der sich wiederholen lässt (mulberry32). */
function wuerfel(saat: number) {
	return () => {
		saat = (saat + 0x6d2b79f5) | 0;
		let t = Math.imul(saat ^ (saat >>> 15), 1 | saat);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Alle Wörter, Zutaten und Fotos in einem Dokument. */
const spuren = (d: Rezeptdokument) => new Set([...alle_zutaten(d).flatMap((z) => (/^Z\d+$/.test(z.name) ? [z.name] : [])), ...d.schritte.flatMap((s) => [...s.text.matchAll(/w\d+/g)].map((m) => m[0])), ...alle_fotos(d)]);

type Platz = {
	g: Geraet;
	tab: Tab;
	wer: string;
	editor: RezeptEditor;
	los: () => void;
	/** Was in diesem Editor entstand oder übernommen wurde, und was hier jemand weggenommen hat. */
	eigen: Set<string>;
	/** Kam mit einem übernommenen Stand herein. Rückgängig darf es wieder wegnehmen, gleich von wem es ist. */
	herein: Set<string>;
	weg: Set<string>;
	/** Was schon einmal gemerkt oder bestätigt war. */
	sicher: Set<string>;
	/** Die neueste Version, die eine Anfrage dieses Editors ergab. */
	angenommen: number;
	geschickt: Set<string>;
	/** Abgemeldet, und was bis dahin schon unterwegs war. */
	abgemeldet: Set<string> | null;
	/** Könnte dieser Editor den Entwurf je mit Inhalt gesehen haben? */
	voll: boolean;
	/** Wie oft nacheinander nicht im Gerät lag, was dort liegen soll. */
	luecke: number;
};

/** Eine Seite, die beim Kochen aufnimmt. */
type Kueche = { g: Geraet; tab: Tab; wer: string; id: string; l: Aufnahmeleitung; los: () => void; /** Ihre Handlungen, der Reihe nach. */ getan: string[] };
type Satz = Datensatz<any>;
const dokumente = (g: Geraet) => g.db.alles<Satz>('bearbeitungen').filter((d) => !('handlungen' in d.stand)) as Datensatz[];
/** Alles, was im Gerät liegt, auch Handlungen, als das Dokument, das daraus würde. */
const saetze_in = (g: Geraet) =>
	g.db.alles<Satz>('bearbeitungen').map((d): Datensatz => ('handlungen' in d.stand ? { ...d, stand: { dokument: mit_wartendem(d.stand).dokument, basis: d.stand.basis.dokument } as Datensatz['stand'] } : d));
const aufnahmen = (g: Geraet) => g.db.alles<Satz>('bearbeitungen').filter((d) => 'handlungen' in d.stand) as Datensatz<Handlungen>[];

async function lauf(saat: number, mit_aufnahme: boolean) {
	const zufall = wuerfel(saat);
	const bis = (n: number) => Math.floor(zufall() * n);
	const eins_von = <T>(liste: readonly T[]) => liste[bis(liste.length)];
	const mit_locks = saat % 2 === 0;
	const server = new Server(REZEPT, { ...neues_dokument('Suppe'), schritte: (saat % 3 === 0 ? [] : ['A', 'B', 'C']).map((text) => neuer_schritt({ text })), titel: saat % 3 === 0 ? '' : 'Suppe' }, true);
	if (mit_aufnahme) server.aufnahme = neue_lage('neu');
	const geraete = [geraet(server, { mit_locks, angemeldet: 'anna' }), geraet(server, { mit_locks, angemeldet: 'ben' })];
	for (const g of geraete) g.db.dauer = () => 1 + bis(30);

	/** Wer ein Wort geschrieben oder ein Foto gemacht hat. */
	const autor = new Map<string, string>();
	const weggenommen = new Set<string>();
	/** Beim Absturz noch nicht gemerkt, oder beim Abmelden aufgegeben. */
	const darf_fehlen = new Set<string>();
	const fehler: string[] = [];
	const klagen = (p: Platz | null, satz: string) => fehler.push(`${p ? `${p.wer}: ` : ''}${satz}`);
	let nr = 0;

	/** Mit dem Rezept geht, was darin stand. Das wollte jemand so. */
	const geloescht = (wie: () => void) => {
		const drin = server.staende.flatMap((d) => [...spuren(d)]);
		wie();
		if (server.geloescht) for (const w of drin) weggenommen.add(w);
	};
	const oeffnen = (g: Geraet, tab = new Tab(g)): Platz => {
		const wer = g.angemeldet!;
		// Ein gelöschtes Rezept öffnet niemand. Statt eines anderen beginnt hier dasselbe neu.
		// Oder die Seite war schon geladen, als jemand es gelöscht hat.
		if (server.geloescht && zufall() < 0.4) server.wieder_anlegen();
		const b = { wer, rezept: REZEPT, id: crypto.randomUUID() };
		const leitung = tab.seite.leitung_fuer(REZEPT, wer);
		const geschickt = new Set<string>();
		const editor = new RezeptEditor(kopie(server.stand), {
			leitung: { ...leitung, sichern: (s) => (geschickt.add(s.id), leitung.sichern(s)) },
			ablage: tab.seite.ablage_fuer(b),
			// Verkleinern dauert, bei manchem Foto lange.
			verkleinern: (bild) => new Promise((r) => setTimeout(() => r(bild), bis(2) * bis(2500)))
		});
		// Nicht jeder Browser verständigt seine Tabs. Dann merkt es der Editor beim nächsten Ablegen.
		if (zufall() < 0.7) tab.seite.bei_abmeldung(wer, () => editor.beenden());
		return {
			angenommen: 0,
			abgemeldet: null,
			voll: server.je_etwas,
			luecke: 0,
			geschickt,
			g,
			tab,
			wer,
			los: tab.seite.festhalten(b, () => editor.merken()),
			editor,
			eigen: new Set(),
			herein: new Set(),
			weg: new Set(),
			sicher: new Set()
		};
	};
	const plaetze = [oeffnen(geraete[0]), oeffnen(geraete[0]), oeffnen(geraete[1])];
	const alle_tabs = new Set(plaetze.map((p) => p.tab));

	server.bei_annahme = (id, version) => {
		if (server.je_etwas) for (const x of plaetze) x.voll = true;
		const p = plaetze.find((x) => x.geschickt.has(id));
		if (!p) return;
		if (p.abgemeldet && !p.abgemeldet.has(id)) klagen(p, 'schickt nach dem Abmelden noch etwas');
		p.angenommen = version;
		if (p.editor.sauber) klagen(p, 'hält sich für gesichert, während noch eine Anfrage ankommt');
	};
	/* --- Die Küche ----------------------------------------------------- */
	const kuechen: Kueche[] = [];
	const alle_kuechen: Kueche[] = [];
	/** Handlungen, die vor dem Hinausgehen zurückgenommen, abgelehnt oder mit Ansage aufgegeben wurden. */
	const erledigt = new Set<string>();
	const kueche_auf = (g: Geraet, tab = new Tab(g)) => {
		if (server.geloescht || !server.stand.entwurf) return;
		if (!server.aufnahme) server.aufnehmen();
		const wer = g.angemeldet!;
		const b = { wer, rezept: REZEPT, id: crypto.randomUUID() };
		const l = new Aufnahmeleitung(server.sicht(), { wege: tab.seite.aufnahmewege_fuer(b), ablage: tab.seite.ablage_fuer<Handlungen>(b), sagen: () => {}, weiter: () => kuechen.includes(k) && kueche_schliessen(k) });
		if (zufall() < 0.7) tab.seite.bei_abmeldung(wer, () => l.beenden());
		const k: Kueche = {
			g,
			tab,
			wer,
			id: b.id,
			los: tab.seite.festhalten(b, () => l.neu_ablegen()),
			l,
			getan: []
		};
		kuechen.push(k);
		alle_kuechen.push(k);
	};
	const kueche_zu = (k: Kueche) => void kuechen.splice(kuechen.indexOf(k), 1);
	/** Wie die Seite beim Verlassen, auch von selbst, wenn die Aufnahme zu Ende ist. */
	const kueche_schliessen = (k: Kueche) => {
		// Nimmt das Gerät nichts an, fragt die Seite vorher.
		if (!k.l.ablage_geht || k.g.db.blockiert || k.g.db.platz !== Infinity || k.g.angemeldet !== k.wer) kueche_aufgeben(k);
		kueche_zu(k);
		void k.l.schliessen().then((offen) => {
			k.los();
			if (offen) void k.tab.seite.nachholen(k.wer, () => {});
		});
	};
	/** Zwei Fotos am selben Schritt: Das neuere gilt, wie sonst auch. */
	const ersetzte_fotos = (h: Handlungen) => {
		const da = alle_fotos(mit_wartendem(h).dokument);
		for (const w of h.handlungen) if (w.handlung.art === 'foto' && !da.includes(w.id)) weggenommen.add(w.id);
	};
	/** Nach dem Ende kommt alles zusammen: Was zu sehen war, muss darin stehen. */
	server.bei_nachtrag = (n) => {
		const da = spuren(n.dokument);
		for (const h of [...kuechen.map((k) => ({ handlungen: k.l.wartet, dokument: k.l.dokument })), ...geraete.flatMap(aufnahmen).map((d) => ({ handlungen: d.stand.handlungen, dokument: mit_wartendem(d.stand).dokument }))]) {
			if (!h.handlungen.some((w) => n.ids.includes(w.id))) continue;
			const sieht = spuren(h.dokument);
			for (const w of h.handlungen) if (w.handlung.art === 'foto' && !sieht.has(w.id)) weggenommen.add(w.id);
			else if (n.ids.includes(w.id) && sieht.has(w.id) && !da.has(w.id)) fehler.push(`im Nachtrag fehlt ${w.id}`);
		}
	};
	/** Das Rezept ist gelöscht, und aus dem, was hier steht, wird wieder eins (routes/rezepte/[id]/aufnehmen). */
	const kueche_behalten = async (k: Kueche) => {
		kueche_zu(k);
		const { stand, fotos } = await k.l.herausgeben();
		ersetzte_fotos(stand);
		await k.tab.seite.aufnahme_behalten({ wer: k.wer, rezept: REZEPT, id: k.id }, stand, fotos);
		k.los();
		if (!k.tab.tot) void k.tab.seite.nachholen(k.wer, () => {});
	};
	/** Was diese Küche noch nirgends ablegen konnte, darf fehlen. */
	const kueche_aufgeben = (k: Kueche, auch_abgelegtes = false) => {
		const liegt = new Set(auch_abgelegtes ? [] : aufnahmen(k.g).flatMap((d) => [...d.stand.handlungen, ...d.stand.abgelehnt].map((h) => h.id)));
		for (const id of k.getan) if (!liegt.has(id) && ![server.handlungen, ...server.fruehere].flat().some((h) => h.id === id)) erledigt.add(id);
	};
	const spuren_von = new Map<string, string>();
	/** „Schritt fertig“ und „Beenden“: Kam es erst nach dem Ende, gibt es nichts mehr zu zählen. */
	const nur_ablauf = new Set<string>();
	/** Wollte diese Küche zurücknehmen. Ob es dann fehlt, hängt davon ab, was inzwischen geschah. */
	const selbst_zurueck = new Set<string>();
	const kochen = (k: Kueche) => {
		if (k.l.verbindung === 'geloescht' && zufall() < 0.4) return void kueche_behalten(k);
		const was = zufall();
		const vorher = k.l.wartet;
		/** Die Handlung, die eben dazukam. */
		const dazu = (spur?: string) => {
			const id = k.l.wartet.at(-1)?.id;
			if (!id || k.getan.includes(id)) return;
			k.getan.push(id);
			if (OHNE_INHALT.includes(k.l.wartet.at(-1)!.handlung.art as Handlung['art'])) nur_ablauf.add(id);
			if (spur) {
				autor.set(spur, k.wer);
				spuren_von.set(spur, id);
			}
		};
		if (was < 0.32) {
			const z = `Z${++nr}`;
			k.l.tun({ art: 'zutat_dazu', name: z, menge: 1, einheit: 'g', dazu: zufall() < 0.3 });
			dazu(z);
		} else if (was < 0.45) {
			k.l.tun({ art: 'verb', verb: eins_von(['Schneiden', 'Köcheln', 'Kneten']) });
			dazu();
		} else if (was < 0.55) {
			// Das Verkleinern dauert, und inzwischen geht es weiter.
			const dauert = bis(3000);
			void k.l.foto(new Blob([`kuechenfoto ${++nr}`]), async (x) => (await new Promise((r) => setTimeout(r, dauert)), x));
			const id = k.l.wartet.at(-1)?.id;
			if (id) {
				dazu(id);
				if (zufall() < 0.1) abgelehnt.add(id);
			}
		} else if (was < 0.61) {
			k.l.tun({ art: 'schritt_fertig' });
			dazu();
		} else if (was < 0.7) {
			const id = vorher.at(-1)?.id;
			k.l.nimm_zurueck();
			if (k.l.wartet.length < vorher.length) erledigt.add(id!);
			else {
				dazu();
				// Nimmt der Server das Foto nicht, hat auch das Zurücknehmen nichts zu tun.
				const w = k.l.wartet.at(-1);
				if (w?.handlung.art === 'zurueck' && abgelehnt.has(w.handlung.ziel)) erledigt.add(w.id).add(w.handlung.ziel);
				if (w?.handlung.art === 'zurueck') selbst_zurueck.add(w.handlung.ziel);
			}
		} else if (was < 0.77) k.tab.netz = !k.tab.netz;
		else if (was < 0.81) k.tab.antwort_weg = !k.tab.antwort_weg;
		else if (was < 0.84) k.tab.statt = k.tab.statt ? null : () => seite_html(eins_von([404, 200, 502]));
		else if (was < 0.89) {
			k.tab.abstuerzen();
			// Auch eine, die in diesem Tab gerade noch zumacht.
			for (const x of alle_kuechen) if (x.tab === k.tab) kueche_aufgeben(x);
			kueche_zu(k);
			kueche_auf(k.g);
		} else if (was < 0.93) {
			kueche_schliessen(k);
			kueche_auf(k.g, k.tab);
		} else if (was < 0.96) void k.tab.seite.nachholen(k.wer, () => {});
		else if (was < 0.975) k.l.wieder_da();
		else if (was < 0.98) {
			const f = k.l.abgelehnt[0];
			if (!f) return;
			if (zufall() < 0.5) return k.l.foto_nochmal(f.id);
			k.l.foto_wegnehmen(f.id);
			erledigt.add(f.id);
		}
		else if (was < 0.985) {
			k.l.tun({ art: 'beenden' });
			dazu();
		} else if (was < 0.99) void k.l.abschliessen({ art: 'fertig' });
		k.tab.hin = bis(2) * bis(1500);
		k.tab.zurueck = bis(2) * bis(1500);
	};
	if (mit_aufnahme) for (const g of geraete) kueche_auf(g);
	server.bei_handlung = (vorher, nachher) => {
		// Zurückgenommen, oder ein neues Foto am selben Schritt.
		const da = spuren(nachher);
		for (const w of spuren(vorher)) if (!da.has(w) && !/^w/.test(w)) weggenommen.add(w);
	};

	const merken_ob_sicher = () => {
		for (const p of plaetze) if (!(p.voll ||= server.je_etwas) && p.editor.zustand === 'fehlt') klagen(p, 'hält einen aufgeräumten leeren Entwurf für gelöscht');
		for (const g of geraete) for (const d of saetze_in(g)) if (!gesehene.has(d.stempel)) gesehene.set(d.stempel, spuren(d.stand.dokument));
		for (const p of plaetze) {
			// „Dein Stand bleibt auf diesem Gerät“ stimmt auch. Einen Moment darf das Neuablegen dauern.
			const e = p.editor;
			const da = dokumente(p.g).filter((d) => d.wer === p.wer);
			// Was beim Server steht, ist auch nicht weg: Kommt gerade ein Angebot mit Foto herein, liegt nur das Angebot im Gerät.
			const drin = new Set([server.stand.dokument, ...da.map((d) => d.stand.dokument)].flatMap((d) => [...spuren(d)]));
			const fehlt = !p.abgemeldet && e.zustand !== 'beendet' && e.gemerkt && !e.sauber && [...spuren(e.dok)].some((w) => p.eigen.has(w) && !drin.has(w));
			p.luecke = fehlt ? p.luecke + 1 : 0;
			if (p.luecke === 4) klagen(p, 'sagt, der Stand liege im Gerät, aber er liegt dort nicht');
		}
		for (const p of plaetze) if (p.editor.sauber && p.editor.version < p.angenommen) klagen(p, 'hält sich für gesichert und kennt die eigene Änderung am Server nicht');
		for (const p of plaetze) if (p.editor.gemerkt) for (const w of spuren(p.editor.dok)) p.sicher.add(w);
	};
	/** Dieser Editor ist nicht mehr da. Was er nie ablegen konnte, darf fehlen. */
	const aufgeben = (p: Platz) => {
		for (const w of spuren(p.editor.dok)) if (p.eigen.has(w) && !p.sicher.has(w)) darf_fehlen.add(w);
	};
	const nehmen_wahr = (p: Platz, vorher: Set<string>) => {
		const jetzt = spuren(p.editor.dok);
		const weg = [...vorher].filter((w) => !jetzt.has(w));
		for (const w of weg) {
			p.weg.add(w);
			weggenommen.add(w);
		}
		return weg;
	};
	/** Wie der Editor beim Verlassen (components/editor/Editor.svelte). */
	const schliessen = async (p: Platz) => {
		await p.editor.alles_oben();
		const offen = !p.editor.sauber;
		await p.editor.schliessen();
		p.los();
		if (offen) void p.tab.seite.nachholen(p.wer, () => {});
	};
	/** Was im Gerät liegt und nicht von selbst hochgeht, wählt jemand aus. */
	const uebernehmen = async (p: Platz) => {
		const a = gemerkte.get(p.tab) ?? (await p.tab.seite.angebote(p.wer, REZEPT))[0];
		gemerkte.delete(p.tab);
		if (!a || p.tab.tot) return;
		const satz = saetze_in(p.g).find((d) => d.id === a.id);
		const drin = satz ? spuren(satz.stand.dokument) : new Set<string>();
		for (const w of drin) (autor.get(w) === p.wer ? p.eigen : p.herein).add(w);
		// Was es ersetzt oder weglässt, gehört auch dazu: Wiederholen nimmt es noch einmal weg.
		if (satz) for (const w of spuren(satz.stand.basis)) if (!drin.has(w)) p.herein.add(w);
		await p.tab.seite.uebernehmen(a, p.editor);
	};
	/** Ein Angebot, das jemand sieht, bevor er sich entscheidet. Inzwischen kann es dort weitergehen. */
	const gemerkte = new Map<Tab, Angebot>();
	const ansehen = async (p: Platz) => {
		const [a] = await p.tab.seite.angebote(p.wer, REZEPT);
		if (a) gemerkte.set(p.tab, a);
	};
	const verwerfen = async (p: Platz) => {
		const a = gemerkte.get(p.tab);
		if (!a) return;
		gemerkte.delete(p.tab);
		const gesehen = gesehene.get(a.stempel) ?? new Set<string>();
		const handlungen = aufnahmen(p.g).filter((d) => d.id === a.id && d.stempel === a.stempel).flatMap((d) => [...d.stand.handlungen, ...d.stand.abgelehnt]);
		if (!(await p.tab.seite.verwerfen(a))) return;
		for (const w of gesehen) darf_fehlen.add(w);
		for (const h of handlungen) erledigt.add(h.id);
	};
	/** Was in jedem Stand eines Datensatzes stand, den es je gab. */
	const gesehene = new Map<string, Set<string>>();
	/** Wie die Übersicht (components/GeloeschteRezepte.svelte): Behalten, was zu einem gelöschten Rezept noch da ist. */
	const behalten = async (tab: Tab, wer: string) => {
		const [a] = await tab.seite.verwaiste(wer, new Set(server.geloescht ? [] : [REZEPT]));
		for (const d of geraete.flatMap(aufnahmen)) if (d.id === a?.id) ersetzte_fotos(d.stand);
		if (a && !tab.tot) await tab.seite.behalten(a);
	};

	const tun = async (p: Platz) => {
		const e = p.editor;
		const vorher = spuren(e.dok);
		const i = bis(e.dok.schritte.length);
		const s = e.dok.schritte[i];
		const neu = (w: string) => {
			autor.set(w, p.wer);
			p.eigen.add(w);
			if (p.abgemeldet) darf_fehlen.add(w);
			return w;
		};
		const was = zufall();
		if (was < 0.34 && s) e.aendern((d) => schritt_aendern(d, s.id, { text: `${s.text} ${neu(`w${++nr}`)}` }), zufall() < 0.5 ? `text:${s.id}` : undefined);
		else if (was < 0.42) e.aendern((d) => schritt_einfuegen(d, neuer_schritt({ text: neu(`w${++nr}`) }), i));
		else if (was < 0.47 && s) e.aendern((d) => schritt_entfernen(d, s.id));
		else if (was < 0.51 && s) e.aendern((d) => schritt_verschieben(d, i, bis(d.schritte.length)));
		else if (was < 0.6) {
			const [tun, wie] = zufall() < 0.65 ? [e.rueckgaengig, 'Rückgängig'] : [e.wiederholen, 'Wiederholen'];
			const schon_weg = new Set(p.weg);
			for (let k = bis(4); k >= 0; k--) tun();
			for (const w of nehmen_wahr(p, vorher)) if (!p.eigen.has(w) && !p.herein.has(w) && !schon_weg.has(w)) klagen(p, `${wie} nimmt fremdes ${w} weg`);
		} else if (was < 0.67) {
			const schritt = s && zufall() < 0.6 ? s.id : null;
			e.foto_setzen(schritt, new Blob([`foto ${++nr}`]));
			const id = schritt ? e.dok.schritte[i].bildId! : e.dok.bildId!;
			neu(id);
			if (zufall() < 0.1) abgelehnt.add(id);
		} else if (was < 0.69) e.aendern((d) => ({ ...d, bildId: null }));
		else if (was < 0.74) p.tab.netz = !p.tab.netz;
		else if (was < 0.77) p.tab.antwort_weg = !p.tab.antwort_weg;
		else if (was < 0.79) p.tab.statt = p.tab.statt ? null : () => seite_html(eins_von([404, 200, 502]));
		else if (was < 0.8) await blockieren(p);
		else if (was < 0.81) p.g.db.platz = p.g.db.platz === Infinity ? 2000 + bis(20_000) : Infinity;
		else if (was < 0.86) {
			// Ohne ein letztes Wort: Es bleibt, was schon abgelegt ist.
			if (e.gemerkt) for (const w of spuren(e.dok)) p.sicher.add(w);
			p.tab.abstuerzen();
			aufgeben(p);
			plaetze[plaetze.indexOf(p)] = oeffnen(p.g);
			alle_tabs.add(plaetze.find((x) => x.tab !== p.tab && !alle_tabs.has(x.tab))?.tab ?? p.tab);
		} else if (was < 0.89) {
			// Nimmt das Gerät nichts an, kein Platz, blockiert oder schon abgemeldet, fragt der Editor vorher.
			if (!e.ablage_geht || p.g.db.blockiert || p.g.db.platz !== Infinity || p.g.angemeldet !== p.wer) aufgeben(p);
			// Ebenso, solange ein Foto noch verkleinert wird.
			for (const w of alle_fotos(e.dok)) if (e.foto(w)?.zustand === 'laedt' && !p.sicher.has(w)) darf_fehlen.add(w);
			void schliessen(p);
			plaetze[plaetze.indexOf(p)] = oeffnen(p.g, p.tab);
		} else if (was < 0.9) {
			if (zufall() < 0.25) geloescht(() => server.loeschen());
			else {
				// Jemand mit einem leeren Entwurf geht weg und räumt ihn auf.
				const x = server.stand;
				if (!server.geloescht && x.entwurf && rezept_leer(x.dokument) && server.fotos.size + server.fassungen.size === 0) server.loeschen();
			}
		} else if (was < 0.905) void (e.zustand === 'fehlt' ? e.wiederherstellen() : behalten(p.tab, p.wer));
		else if (was < 0.915) void e.holen();
		else if (was < (mit_locks ? 0.94 : 0.92)) void p.tab.seite.nachholen(p.wer, () => {});
		// Ohne Sperren öfter: Da kann es auch einem Tab gehören, der noch lebt.
		else if (was < (mit_locks ? 0.95 : 0.965)) void (gemerkte.has(p.tab) ? (zufall() < 0.5 ? verwerfen(p) : uebernehmen(p)) : zufall() < 0.6 ? ansehen(p) : uebernehmen(p));
		else if (was < 0.98) fertig(p);
		else await wechseln(p);
		if (was < 0.51 || (was >= 0.6 && was < 0.69)) nehmen_wahr(p, vorher);
		p.tab.hin = bis(2) * bis(1500);
		p.tab.zurueck = bis(2) * bis(1500);
	};

	/** Ein alter Tab hält die Datenbank fest oder geht zu. Wer jetzt eine Seite öffnet, sichert trotzdem. */
	const blockieren = async (p: Platz) => {
		if (p.g.db.blockiert) return p.g.db.loslassen();
		p.g.db.blockiert = true;
		merken_ob_sicher();
		aufgeben(p);
		p.tab.abstuerzen();
		const neu = (plaetze[plaetze.indexOf(p)] = oeffnen(p.g));
		if (server.geloescht || neu.wer !== p.g.angemeldet) return;
		neu.editor.aendern((d) => schritt_einfuegen(d, neuer_schritt({ text: 'ohne Ablage' }), 0));
		await vi.advanceTimersByTimeAsync(6000);
		if (!server.geloescht && p.g.db.blockiert && !neu.editor.sauber) klagen(neu, 'sichert nicht, solange die Ablage blockiert ist');
	};

	const abgelehnt = new Set<string>();
	server.nimmt_nicht = (id) => abgelehnt.has(id);

	/** Drückt „Fertig“ und sieht nach, ob stimmt, was es sagt. */
	const fertig = (p: Platz) => {
		// Solange aufgenommen wird, sichert „Fertig“ im Editor nur.
		if (!p.editor.entwurf || server.aufnahme) return;
		const gezeigt = spuren(p.editor.dok);
		const da = new Set(p.eigen);
		const schon = server.veroeffentlicht.length;
		const davor = new Set(p.geschickt);
		void p.editor.veroeffentlichen().then((ja) => {
			if (!ja || p.tab.tot) return;
			if (server.stand.entwurf) return klagen(p, '„Fertig“ meldet Erfolg, aber es ist noch ein Entwurf');
			const v = server.veroeffentlicht[schon];
			// Jemand anderes war schneller, mit demselben Stand, oder ein früherer Druck auf „Fertig“.
			if (!v || !p.geschickt.has(v.sicherung) || davor.has(v.sicherung)) return;
			const drin = spuren(v.dokument);
			// Was jemand danach noch selbst tut, etwa Zurücknehmen, darf mit hinaus.
			for (const w of drin) if (!gezeigt.has(w) && !p.weg.has(w) && (!p.eigen.has(w) || da.has(w))) klagen(p, `„Fertig“ veröffentlicht ${w}, das nicht dastand`);
			for (const w of gezeigt) if (!drin.has(w) && !p.weg.has(w)) klagen(p, `„Fertig“ lässt ${w} weg`);
		});
	};

	/** Abmelden, und jemand anderes meldet sich an. Der andere Tab weiß davon noch nichts. */
	const wechseln = async (p: Platz) => {
		// Ist die Ablage blockiert, sagt die Seite das und fragt, ob er sich trotzdem abmeldet. Hier bleibt er.
		if (p.g.angemeldet !== p.wer || p.g.db.blockiert) return;
		for (const k of alle_kuechen) if (k.g === p.g && k.wer === p.wer) kueche_aufgeben(k, true);
		for (const d of saetze_in(p.g)) if (d.wer === p.wer) for (const w of spuren(d.stand.dokument)) darf_fehlen.add(w);
		for (const x of plaetze) if (x.g === p.g && x.wer === p.wer) for (const w of spuren(x.editor.dok)) darf_fehlen.add(w);
		const weg = p.tab.seite.vergessen(p.wer);
		await vi.advanceTimersByTimeAsync(500);
		if (!(await weg)) return klagen(p, 'Abmelden konnte nicht löschen');
		for (const x of plaetze) if (x.g === p.g && x.wer === p.wer) x.abgemeldet = new Set(x.geschickt);
		p.g.angemeldet = PERSONEN.find((x) => x !== p.wer)!;
		// Dieser Tab lädt neu. Ein zweiter bleibt offen und tippt vielleicht weiter.
		p.tab.abstuerzen();
		plaetze[plaetze.indexOf(p)] = oeffnen(p.g);
		await vi.advanceTimersByTimeAsync(200);
		const da = p.g.db.alles<Datensatz>('bearbeitungen').filter((d) => d.wer === p.wer).length + p.g.db.alles('fotos').filter((f) => f.wer === p.wer).length;
		if (da > 0) klagen(p, 'nach dem Abmelden liegt noch etwas im Gerät');
	};

	for (let n = 0; n < SCHRITTE; n++) {
		if (mit_aufnahme && kuechen.length === 0 && zufall() < 0.1) kueche_auf(eins_von(geraete));
		if (kuechen.length > 0 && zufall() < 0.5) kochen(eins_von(kuechen));
		else await tun(eins_von(plaetze));
		merken_ob_sicher();
		await vi.advanceTimersByTimeAsync(bis(3) === 0 ? bis(4000) : bis(900));
		merken_ob_sicher();
	}

	/* Alle wieder am Netz, und jede Person ist noch einmal da. */
	for (const g of geraete) {
		g.db.platz = Infinity;
		g.db.loslassen();
	}
	const heil = (t: Tab) => Object.assign(t, { netz: true, antwort_weg: false, statt: null, hin: 0, zurueck: 0 });
	for (const p of [...plaetze, ...kuechen]) heil(p.tab);
	for (const g of geraete)
		for (const wer of [...PERSONEN, g.angemeldet!]) {
			g.angemeldet = wer;
			for (const p of plaetze) if (p.g === g && p.wer === wer) void p.editor.wieder_da();
			for (const k of kuechen) if (k.g === g && k.wer === wer) k.l.wieder_da();
			await vi.advanceTimersByTimeAsync(5000);
			for (const p of plaetze) if (p.g === g && p.wer === wer && p.editor.zustand === 'fehlt' && p.editor.eigenes) void p.editor.wiederherstellen();
			for (const k of [...kuechen]) if (k.g === g && k.wer === wer && k.l.verbindung === 'geloescht') void kueche_behalten(k);
			await vi.advanceTimersByTimeAsync(5000);
			for (let k = 0; k < 6; k++) {
				void behalten(new Tab(g), wer);
				await vi.advanceTimersByTimeAsync(3000);
			}
			const frisch = oeffnen(g);
			void frisch.tab.seite.nachholen(wer, () => {});
			await vi.advanceTimersByTimeAsync(40_000);
			// Ohne Sperren nimmt es jemand herein. Abgelehntes bleibt dabei liegen, wo es ist.
			for (let k = 0; k < 6 && !mit_locks; k++) {
				void uebernehmen(frisch);
				await vi.advanceTimersByTimeAsync(3000);
			}
			await vi.advanceTimersByTimeAsync(5000);
			void schliessen(frisch);
			await vi.advanceTimersByTimeAsync(5000);
		}
	for (let n = 0; n < 3; n++) {
		for (const p of plaetze) if (p.g.angemeldet === p.wer) void p.editor.holen();
		for (const k of kuechen) if (k.g.angemeldet === k.wer) k.l.holen();
		await vi.advanceTimersByTimeAsync(5000);
	}

	expect(fehler).toEqual([]);
	/* Jede Handlung ist oben, genau einmal und in ihrer Reihenfolge, in jedem Leben des Rezepts. */
	const leben = [...server.fruehere, server.handlungen].map((x) => x.map((h) => h.id));
	// Nach dem Abmelden tut eine Seite, die noch offen steht, nichts mehr.
	for (const k of alle_kuechen) if (k.l.verbindung === 'beendet') kueche_aufgeben(k, true);
	for (const oben of leben) {
		expect(new Set(oben).size, 'doppelt gezählt').toBe(oben.length);
		for (const k of alle_kuechen) {
			const angekommen = oben.filter((id) => k.getan.includes(id));
			// Ohne Sperren kann jemand den Datensatz einer offenen Seite nehmen, während sie noch ein Foto verkleinert. Dann kommt es hinterher.
			if (mit_locks) expect(angekommen, 'Reihenfolge').toEqual(k.getan.filter((id) => angekommen.includes(id)));
		}
	}
	const liegt = new Set(geraete.flatMap(aufnahmen).flatMap((d) => [...d.stand.handlungen, ...d.stand.abgelehnt]).map((h) => h.id));
	const angekommen = new Set(leben.flat());
	// Wurde das Rezept gelöscht, zählt unten, ob steht, was sie eingetragen haben.
	if (leben.length === 1)
		for (const k of alle_kuechen) expect(k.getan.filter((id) => !angekommen.has(id) && !liegt.has(id) && !erledigt.has(id) && !server.ohne_wirkung.has(id) && !(server.stand.entwurf ? false : nur_ablauf.has(id)) && !(server.danach.has(id) && selbst_zurueck.has(id))), 'Handlung verloren').toEqual([]);
	for (const [spur, id] of spuren_von) if (erledigt.has(id) || selbst_zurueck.has(id)) darf_fehlen.add(spur);
	const namen = alle_zutaten(server.stand.dokument).map((z) => z.name).filter((n) => autor.has(n));
	if (!server.geloescht) expect(namen.length, 'Zutat doppelt').toBe(new Set(namen).size);
	for (const k of kuechen.filter((k) => k.g.angemeldet === k.wer && server.aufnahme && k.l.verbindung !== 'beendet' && k.l.abgelehnt.length === 0))
		expect([k.l.verbindung, k.l.wartet.length, gleich(geputzt(k.l.dokument), geputzt(server.stand.dokument))], 'Aufnahme').toEqual(['gesichert', 0, true]);
	// Was angehalten ist, steht in Editor und Aufnahme zur Wahl.
	for (const g of geraete) expect(aufnahmen(g).filter((d) => d.wer === g.angemeldet && !d.angehalten && d.stand.handlungen.length > 0), 'Aufnahme liegt noch im Gerät').toEqual([]);

	const saetze = geraete.flatMap(saetze_in);
	const fotos = geraete.flatMap((g) => g.db.alles<{ wer: string; id: string }>('fotos'));
	const da = new Set([...server.staende, ...saetze.map((d) => d.stand.dokument)].flatMap((d) => [...spuren(d)]));

	// Zwei Fotos am selben Schritt, die der Server nicht nimmt: Beide liegen da.
	for (const id of liegt) da.add(id);
	// Kein Wort verloren.
	expect([...autor.keys()].filter((w) => !da.has(w) && !weggenommen.has(w) && !darf_fehlen.has(w)), 'verloren').toEqual([]);
	// Zu jedem Foto die Bytes, beim Server oder, wo es noch liegt, daneben.
	expect(server.ohne_bytes, 'Fotos ohne Bytes').toEqual([]);
	// Mit einem gelöschten Rezept gingen auch die Fotos, die schon oben waren.
	for (const d of saetze) expect(alle_fotos(d.stand.dokument).filter((id) => !weggenommen.has(id) && !server.fotos.has(id) && !fotos.some((f) => f.id === id)), 'Fotos ohne Bytes in der Ablage').toEqual([]);
	// Nichts unter falschem Namen.
	expect([...server.fotos].filter(([id, f]) => autor.get(id) !== f.wer), 'Foto unter falscher Person').toEqual([]);
	expect(fotos.filter((f) => autor.get(f.id) !== f.wer), 'Foto unter falscher Person in der Ablage').toEqual([]);
	// Wer angemeldet ist, hat alles oben, und liegen bleibt nur, was der Server nicht nimmt.
	for (const p of plaetze.filter((p) => p.g.angemeldet === p.wer && !p.abgemeldet)) {
		if (server.geloescht) {
			// Zuletzt mit Absicht gelöscht, und niemand hatte noch etwas Eigenes. Sonst gäbe es das Rezept wieder.
			expect([p.wer, p.editor.zustand, p.editor.eigenes]).toEqual([p.wer, 'fehlt', false]);
			continue;
		}
		const haengt = alle_fotos(p.editor.dok).some((id) => abgelehnt.has(id));
		if (!haengt) expect([p.wer, p.editor.zustand, p.editor.sauber, gleich(geputzt(p.editor.dok), server.stand.dokument)]).toEqual([p.wer, 'gesichert', true, true]);
	}
	const offene = new Set(plaetze.map((p) => p.wer));
	for (const d of saetze) if (!d.angehalten && !alle_fotos(d.stand.dokument).some((id) => abgelehnt.has(id))) expect([...offene], 'liegt ohne Grund').toContain(d.wer);
	for (const t of alle_tabs) t.abstuerzen();
	for (const p of [...plaetze, ...alle_kuechen]) p.tab.abstuerzen();
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('IDBKeyRange', Bereich);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

async function pruefen(saat: number, mit_aufnahme = process.env.AUFNAHME ? process.env.AUFNAHME === 'an' : saat % 4 < 2) {
	vi.clearAllTimers();
	try {
		await lauf(saat, mit_aufnahme);
	} catch (f) {
		throw new Error(`Lauf ${saat}${mit_aufnahme ? ' mit Aufnahme' : ''}: ${(f as Error).message}`, { cause: f });
	}
}

const nur = process.env.LAUF;
it.skipIf(nur)('verliert auch in früher gescheiterten Folgen nichts', { timeout: 120_000 }, async () => {
	for (const saat of FRUEHERE) await pruefen(saat, false);
	for (const saat of FRUEHERE_AUFNAHMEN) await pruefen(saat, true);
});
it.each(nur ? [Number(nur)] : Array.from({ length: GRUPPEN }, (_, i) => i))('verliert keine Eingabe spurlos (%i)', { timeout: 120_000 }, async (teil) => {
	if (nur) return pruefen(teil);
	const je = LAEUFE / GRUPPEN;
	for (let saat = AB + teil * je + 1; saat <= AB + (teil + 1) * je; saat++) await pruefen(saat);
});
