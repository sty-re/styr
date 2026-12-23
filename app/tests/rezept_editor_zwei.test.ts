/**
 * Mehrere Editoren am selben Rezept, in zufälliger Folge: zwei Tabs eines
 * Geräts mit **gemeinsamer** Ablage und ein zweites Gerät. Getippt,
 * gelöscht, verschoben und zurückgenommen wird, Fotos kommen und gehen, das
 * Netz fällt aus, Antworten gehen verloren, ein Proxy antwortet mit 404, die
 * Ablage ist voll, Tabs stürzen ab, ohne noch etwas zu tun, jemand meldet
 * sich ab und jemand anderes an. Mit und ohne Web Locks.
 *
 * Es läuft der echte Editor mit der echten Leitung und Ablage
 * (tests/browser_pappe.ts ersetzt nur Browser und Server). Jede Eingabe ist
 * ein Wort, das es nur einmal gibt. Am Ende gilt:
 *
 * - Was bestätigt oder im Gerät gemerkt war, steht im Rezept, in einer
 *   Fassung oder noch in der Ablage, außer jemand hat es selbst weggenommen.
 * - Zu jeder Foto-Id, die irgendwo steht, gibt es die Bytes.
 * - Nichts liegt unter einer anderen Person als der, die es gemacht hat.
 * - „Fertig“ mit Erfolg heißt: veröffentlicht, und zwar das Gezeigte.
 * - Kein Editor hält sich für fertig gesichert, solange der Server etwas von
 *   ihm annimmt oder angenommen hat, wovon er nichts weiß.
 *
 * Scheitert ein Lauf, nennt der Test seine Nummer: `LAUF=123` spielt nur
 * diesen nach.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Datensatz } from '#lib/rezept_ablage';
import { geputzt, gleich } from '#lib/rezept_abgleich';
import { rezept_leer, schritt_aendern, schritt_einfuegen, schritt_entfernen, schritt_verschieben } from '#lib/rezept_bearbeiten';
import { alle_fotos, neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { RezeptEditor } from '#lib/rezept_editor.svelte';
import { Bereich, Server, Tab, geraet, kopie, seite_html, type Geraet } from './browser_pappe';

vi.mock('#lib/netz', () => ({ offline: () => false, am_netz: (f: unknown) => f instanceof TypeError }));
vi.mock('#lib/pfad', () => ({ pfad: (p: string) => p }));

const LAEUFE = Number(process.env.LAEUFE ?? 160);
/** Zum Weitersuchen mit anderen Folgen: `AB=1000 LAEUFE=800`. */
const AB = Number(process.env.AB ?? 0);
const GRUPPEN = 8;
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

/** Alle Wörter und Fotos in einem Dokument. */
const spuren = (d: Rezeptdokument) => new Set([...d.schritte.flatMap((s) => [...s.text.matchAll(/w\d+/g)].map((m) => m[0])), ...alle_fotos(d)]);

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
};

async function lauf(saat: number) {
	const zufall = wuerfel(saat);
	const bis = (n: number) => Math.floor(zufall() * n);
	const eins_von = <T>(liste: readonly T[]) => liste[bis(liste.length)];
	const mit_locks = saat % 2 === 0;
	const server = new Server(REZEPT, { ...neues_dokument('Suppe'), schritte: ['A', 'B', 'C'].map((text) => neuer_schritt({ text })) }, true);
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

	const oeffnen = (g: Geraet, tab = new Tab(g)): Platz => {
		const wer = g.angemeldet!;
		const b = { wer, rezept: REZEPT, id: crypto.randomUUID() };
		const leitung = tab.seite.leitung_fuer(REZEPT, wer);
		const geschickt = new Set<string>();
		return {
			angenommen: 0,
			geschickt,
			g,
			tab,
			wer,
			los: tab.seite.festhalten(b),
			editor: new RezeptEditor(kopie(server.stand), {
				leitung: { ...leitung, sichern: (s) => (geschickt.add(s.id), leitung.sichern(s)) },
				ablage: tab.seite.ablage_fuer(b)
			}),
			eigen: new Set(),
			herein: new Set(),
			weg: new Set(),
			sicher: new Set()
		};
	};
	const plaetze = [oeffnen(geraete[0]), oeffnen(geraete[0]), oeffnen(geraete[1])];
	const alle_tabs = new Set(plaetze.map((p) => p.tab));

	server.bei_annahme = (id, version) => {
		const p = plaetze.find((x) => x.geschickt.has(id));
		if (!p) return;
		p.angenommen = version;
		if (p.editor.sauber) klagen(p, 'hält sich für gesichert, während noch eine Anfrage ankommt');
	};
	const merken_ob_sicher = () => {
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
		const [a] = await p.tab.seite.angebote(p.wer, REZEPT);
		if (!a || p.tab.tot) return;
		const satz = p.g.db.alles<Datensatz>('bearbeitungen').find((d) => d.id === a.id);
		const drin = satz ? spuren(satz.stand.dokument) : [];
		for (const w of drin) (autor.get(w) === p.wer ? p.eigen : p.herein).add(w);
		await p.tab.seite.uebernehmen(p.wer, a.id, p.editor);
	};

	const tun = async (p: Platz) => {
		const e = p.editor;
		const vorher = spuren(e.dok);
		const i = bis(e.dok.schritte.length);
		const s = e.dok.schritte[i];
		const neu = (w: string) => {
			autor.set(w, p.wer);
			p.eigen.add(w);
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
		else if (was < 0.81) p.g.db.platz = p.g.db.platz === Infinity ? 2000 + bis(20_000) : Infinity;
		else if (was < 0.86) {
			// Ohne ein letztes Wort: Es bleibt, was schon abgelegt ist.
			if (e.gemerkt) for (const w of spuren(e.dok)) p.sicher.add(w);
			p.tab.abstuerzen();
			aufgeben(p);
			plaetze[plaetze.indexOf(p)] = oeffnen(p.g);
			alle_tabs.add(plaetze.find((x) => x.tab !== p.tab && !alle_tabs.has(x.tab))?.tab ?? p.tab);
		} else if (was < 0.89) {
			// Nimmt das Gerät nichts an, kein Platz oder schon abgemeldet, fragt der Editor vorher.
			if (!e.ablage_geht || p.g.db.platz !== Infinity || p.g.angemeldet !== p.wer) aufgeben(p);
			void schliessen(p);
			plaetze[plaetze.indexOf(p)] = oeffnen(p.g, p.tab);
		} else if (was < 0.91) void e.holen();
		else if (was < (mit_locks ? 0.94 : 0.92)) void p.tab.seite.nachholen(p.wer, () => {});
		// Ohne Sperren öfter: Da kann es auch einem Tab gehören, der noch lebt.
		else if (was < (mit_locks ? 0.95 : 0.96)) void uebernehmen(p);
		else if (was < 0.98) fertig(p);
		else await wechseln(p);
		if (was < 0.51 || (was >= 0.6 && was < 0.69)) nehmen_wahr(p, vorher);
		p.tab.hin = bis(2) * bis(1500);
		p.tab.zurueck = bis(2) * bis(1500);
	};

	const abgelehnt = new Set<string>();
	server.nimmt_nicht = (id) => abgelehnt.has(id);

	/** Drückt „Fertig“ und sieht nach, ob stimmt, was es sagt. */
	const fertig = (p: Platz) => {
		if (!p.editor.entwurf) return;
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
		if (p.g.angemeldet !== p.wer) return;
		for (const d of p.g.db.alles<Datensatz>('bearbeitungen')) if (d.wer === p.wer) for (const w of spuren(d.stand.dokument)) darf_fehlen.add(w);
		for (const x of plaetze) if (x.g === p.g && x.wer === p.wer) for (const w of spuren(x.editor.dok)) darf_fehlen.add(w);
		const weg = p.tab.seite.vergessen(p.wer);
		await vi.advanceTimersByTimeAsync(500);
		if (!(await weg)) return klagen(p, 'Abmelden konnte nicht löschen');
		p.g.angemeldet = PERSONEN.find((x) => x !== p.wer)!;
		// Dieser Tab lädt neu. Ein zweiter bleibt offen und tippt vielleicht weiter.
		p.tab.abstuerzen();
		plaetze[plaetze.indexOf(p)] = oeffnen(p.g);
		await vi.advanceTimersByTimeAsync(200);
		const da = p.g.db.alles<Datensatz>('bearbeitungen').filter((d) => d.wer === p.wer).length + p.g.db.alles('fotos').filter((f) => f.wer === p.wer).length;
		if (da > 0) klagen(p, 'nach dem Abmelden liegt noch etwas im Gerät');
	};

	for (let n = 0; n < SCHRITTE; n++) {
		await tun(eins_von(plaetze));
		merken_ob_sicher();
		await vi.advanceTimersByTimeAsync(bis(3) === 0 ? bis(4000) : bis(900));
		merken_ob_sicher();
	}

	/* Alle wieder am Netz, und jede Person ist noch einmal da. */
	for (const g of geraete) g.db.platz = Infinity;
	const heil = (t: Tab) => Object.assign(t, { netz: true, antwort_weg: false, statt: null, hin: 0, zurueck: 0 });
	for (const p of plaetze) heil(p.tab);
	for (const g of geraete)
		for (const wer of [...PERSONEN, g.angemeldet!]) {
			g.angemeldet = wer;
			for (const p of plaetze) if (p.g === g && p.wer === wer) void p.editor.wieder_da();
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
		await vi.advanceTimersByTimeAsync(5000);
	}

	expect(fehler).toEqual([]);
	const saetze = geraete.flatMap((g) => g.db.alles<Datensatz>('bearbeitungen'));
	const fotos = geraete.flatMap((g) => g.db.alles<{ wer: string; id: string }>('fotos'));
	const da = new Set([...server.staende, ...saetze.map((d) => d.stand.dokument)].flatMap((d) => [...spuren(d)]));

	// Kein Wort verloren.
	expect([...autor.keys()].filter((w) => !da.has(w) && !weggenommen.has(w) && !darf_fehlen.has(w) && !abgelehnt.has(w)), 'verloren').toEqual([]);
	// Zu jedem Foto die Bytes, beim Server oder, wo es noch liegt, daneben.
	expect(server.ohne_bytes, 'Fotos ohne Bytes').toEqual([]);
	for (const d of saetze) expect(alle_fotos(d.stand.dokument).filter((id) => !server.fotos.has(id) && !fotos.some((f) => f.id === id)), 'Fotos ohne Bytes in der Ablage').toEqual([]);
	// Nichts unter falschem Namen.
	expect([...server.fotos].filter(([id, f]) => autor.get(id) !== f.wer), 'Foto unter falscher Person').toEqual([]);
	expect(fotos.filter((f) => autor.get(f.id) !== f.wer), 'Foto unter falscher Person in der Ablage').toEqual([]);
	// Wer angemeldet ist, hat alles oben, und liegen bleibt nur, was der Server nicht nimmt.
	for (const p of plaetze.filter((p) => p.g.angemeldet === p.wer)) {
		const haengt = alle_fotos(p.editor.dok).some((id) => abgelehnt.has(id));
		if (!haengt) expect([p.wer, p.editor.zustand, p.editor.sauber, gleich(geputzt(p.editor.dok), server.stand.dokument)]).toEqual([p.wer, 'gesichert', true, true]);
	}
	const offene = new Set(plaetze.map((p) => p.wer));
	for (const d of saetze) if (!d.angehalten && !alle_fotos(d.stand.dokument).some((id) => abgelehnt.has(id))) expect([...offene], 'liegt ohne Grund').toContain(d.wer);
	expect(rezept_leer(server.stand.dokument)).toBe(false);
	for (const t of alle_tabs) t.abstuerzen();
	for (const p of plaetze) p.tab.abstuerzen();
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('IDBKeyRange', Bereich);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const nur = process.env.LAUF;
it.each(nur ? [Number(nur)] : Array.from({ length: GRUPPEN }, (_, i) => i))('verliert keine Eingabe spurlos (%i)', { timeout: 120_000 }, async (teil) => {
	const je = LAEUFE / GRUPPEN;
	for (let saat = nur ? teil : AB + teil * je + 1; saat <= (nur ? teil : AB + (teil + 1) * je); saat++) {
		vi.clearAllTimers();
		try {
			await lauf(saat);
		} catch (f) {
			throw new Error(`Lauf ${saat}: ${(f as Error).message}`, { cause: f });
		}
	}
});
