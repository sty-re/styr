/**
 * Zwei Telefone und eine Waage an derselben Aufnahme, in zufälliger Folge,
 * neu oder nachgekocht: Beide bestätigen dasselbe Gewicht, Antworten kommen
 * spät oder gar nicht, das Netz fällt aus, Seiten stürzen ab, im Editor
 * ändert jemand die Kopie oder das Rezept, und irgendwann beendet einer,
 * vergleicht und übernimmt, während das andere noch etwas im Gerät hat.
 *
 * Es laufen die echte Leitung und Schlange (tests/browser_pappe.ts ersetzt
 * Browser und Server). Alles, was jemand einträgt, ist an seinem Wert zu
 * erkennen. Am Ende gilt:
 *
 * - Jede Abweichung steht im Rezept, in einer Fassung, in der Variante oder
 *   noch im Gerät, außer jemand hat sie weggenommen oder bewusst abgewählt.
 * - Was beim Übernehmen fehlt, stand in einer Zeile, die nicht gewählt war.
 * - „Fertig“ ohne Abweichung verwirft nur, wenn nichts anders war.
 * - Kein Gewicht zählt doppelt. Hatte ein Telefon mit einem doppelten schon
 *   einen Schritt begonnen, bleibt stehen, was jemand daran geschrieben,
 *   gestoppt und fotografiert hat.
 *
 * `LAUF=123` spielt nur diese Folge nach, `AB=1000 LAEUFE=800` sucht weiter.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { neue_lage, OHNE_INHALT, ohne_namen, schritt_id, type Handlung } from '#lib/aufnahme';
import { Aufnahmeleitung } from '#lib/aufnahme.svelte';
import { gesprochenes_deuten } from '#lib/gesprochen_deuten';
import { mit_wartendem, type Handlungen } from '#lib/aufnahme_schlange';
import { abweichungen_uebernehmen, vergleichen } from '#lib/aufnahme_vergleich';
import { menge_glaetten } from '#lib/glaetten';
import type { Datensatz } from '#lib/rezept_ablage';
import { schritt_verschieben } from '#lib/rezept_bearbeiten';
import { alle_fotos, alle_zutaten, neue_zutat, neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { Bereich, Server, Tab, geraet, kopie, seite_html, type Geraet } from './browser_pappe';

vi.mock('#lib/netz', () => ({ offline: () => false, am_netz: (f: unknown) => f instanceof TypeError }));
vi.mock('#lib/pfad', () => ({ pfad: (p: string) => p }));

const LAEUFE = Number(process.env.LAEUFE ?? 240);
const AB = Number(process.env.AB ?? 0);
const GRUPPEN = 6;
/** Folgen, die beim Suchen einmal etwas gefunden haben. */
const FRUEHERE = [105, 209, 301, 1397, 5195, 5647, 6330];
const SCHRITTE = 45;
const KOPIE = '22222222-2222-4222-8222-222222222222';
const ORIGINAL = '33333333-3333-4333-8333-333333333333';

function wuerfel(saat: number) {
	return () => {
		saat = (saat + 0x6d2b79f5) | 0;
		let t = Math.imul(saat ^ (saat >>> 15), 1 | saat);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const rezept = (): Rezeptdokument => ({
	...neues_dokument('Eintopf'),
	schritte: ['schneiden', 'kochen', 'würzen'].map((text, i) =>
		neuer_schritt({ text: `R${i} und Rest ${text}.`, dauer_s: 60 * i || null, zutaten: [neue_zutat({ name: `R${i}`, menge: 20, einheit: 'g' })] })
	)
});

type Kueche = { g: Geraet; tab: Tab; wer: string; id: string; l: Aufnahmeleitung; los: () => void; getan: Map<string, string[]>; blick: { g: number; tara_nr: number; name: string } | null };

async function lauf(saat: number) {
	const zufall = wuerfel(saat);
	const bis = (n: number) => Math.floor(zufall() * n);
	const eins_von = <T>(liste: readonly T[]) => liste[bis(liste.length)];
	const nachkochen = saat % 4 !== 0;

	const r = nachkochen ? rezept() : neues_dokument();
	const andere = new Map(r.schritte.flatMap((s) => [s.id, ...s.zutaten.map((z) => z.id)]).map((id) => [id, crypto.randomUUID()]));
	const zutat = <Z extends { id: string }>(z: Z) => ({ ...z, id: andere.get(z.id)! });
	const server = new Server(KOPIE, { ...kopie(r), schritte: r.schritte.map((s) => ({ ...s, id: andere.get(s.id)!, zutaten: s.zutaten.map(zutat) })) }, true);
	server.aufnahme = neue_lage(nachkochen ? 'nachkochen' : 'neu', Object.fromEntries([...andere].map(([a, b]) => [b, a])));
	if (nachkochen) server.original = { id: ORIGINAL, version: 1, dokument: kopie(r), vorlage: { faktor: 1, dokument: kopie(server.stand.dokument) }, fassungen: [] };
	const geraete = [geraet(server, { angemeldet: 'anna' }), geraet(server, { angemeldet: 'ben' })];

	if (process.env.ZEIGEN) {
		const echt = server.annehmen.bind(server);
		server.annehmen = (weg, init, wer) => {
			const a = echt(weg, init, wer);
			const n = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : { art: weg.split('?')[1] };
			const k = (x: any) => String(x ?? '').slice(0, 5);
			console.log(Date.now() % 1e7, wer, init.method ?? 'GET', weg.split('/').at(-1)!.slice(0, 12), n.art ?? '', k(n.id), n.name ?? '', n.g ?? n.sekunden ?? n.text ?? '', n.tara_nr ?? '', k(n.ziel), n.ids?.map(k).join(',') ?? '', '->', a.status, 'tara', server.aufnahme?.tara.nr, server.stand.dokument.schritte.map((s) => `${k(s.id)}[${s.text.slice(0, 12)}|${s.zutaten.map((z) => `${z.name}:${z.menge}/${z.gemessen}`)}|${s.dauer_s}]`).join(' '));
			return a;
		};
	}

	/* --- Spuren -------------------------------------------------------- */
	const zeiten = new Set<number>();
	const gewichte = new Map<string, number>();
	/** Woran man erkennt, was jemand eingetragen hat. Ein kopiertes Foto ist dasselbe. */
	const spuren = (d: Rezeptdokument) =>
		new Set([
			...[d.titel, ...d.schritte.map((s) => s.text)].flatMap((t) => [...t.matchAll(/w\d+/g)].map((m) => m[0])),
			...alle_fotos(d).map((id) => id.replace('kopie:', '')),
			...d.schritte.flatMap((s) => [...(zeiten.has(s.dauer_s!) ? [`T${s.dauer_s}`] : []), ...(s.grad ? [`H${s.grad}`] : [])]),
			...alle_zutaten(d).flatMap((z) => {
				const g = gewichte.get(z.name);
				return [...(/^Z/.test(z.name) ? [z.name] : []), ...(g && (z.gemessen === g || z.menge === g || z.menge === menge_glaetten(g)) ? [`${z.name}:${g}`] : [])];
			})
		]);
	const verfasst = new Set<string>();
	const weggenommen = new Set<string>();
	const abgewaehlt = new Set<string>();
	const darf_fehlen = new Set<string>();
	const fehler: string[] = [];
	let nr = 0;
	/** Schritte, die ein Telefon mit einem Gewicht begonnen hat, das schon dastand. Was an ihnen geschah, darf nie abgelehnt werden. */
	const doppelte = new Set<string>();
	const am_schritt = new Map<string, string>();
	const an_doppeltem = (id: string) => doppelte.has(am_schritt.get(id) ?? '');

	const verloren_zwischen = (vorher: Rezeptdokument, nachher: Rezeptdokument) => {
		const da = spuren(nachher);
		for (const x of spuren(vorher)) if (!da.has(x)) weggenommen.add(x);
	};
	server.bei_handlung = verloren_zwischen;
	server.bei_ende = (a, vorher, nachher, mit) => {
		const [da, alt] = [spuren(nachher), spuren(vorher)];
		const fehlt = [...spuren(a.dokument)].filter((x) => !da.has(x) && !alt.has(x));
		if (!mit) {
			if (fehlt.length > 0) fehler.push(`„Fertig“ hat ${fehlt} verworfen`);
			return;
		}
		const zeilen = vergleichen(vorher, a, server.original!.vorlage).map((x) => x.id);
		const fotos = new Map(alle_fotos(a.dokument).map((id) => [id, `kopie:${id}`]));
		const alle = (ohne?: string) => spuren(abweichungen_uebernehmen(vorher, a, server.original!.vorlage, new Set(zeilen.filter((x) => x !== ohne)), fotos));
		const ganz = alle();
		for (const x of spuren(a.dokument)) if (!ganz.has(x)) fehler.push(`${x} hat keine Zeile`);
		for (const x of fehlt) {
			if (zeilen.some((z) => !mit.has(z) && !alle(z).has(x))) abgewaehlt.add(x);
			else fehler.push(`${x} fehlt, obwohl es gewählt war`);
		}
	};

	/* --- Telefone ------------------------------------------------------ */
	const kuechen: Kueche[] = [];
	const alle_kuechen: Kueche[] = [];
	const oben = (id: string) => [server.handlungen, ...server.fruehere].flat().some((h) => h.id === id);
	const auf = (g: Geraet, tab = new Tab(g)) => {
		if (server.geloescht || !server.aufnahme) return;
		const b = { wer: g.angemeldet!, rezept: KOPIE, id: crypto.randomUUID() };
		// Was auch einzeln nicht mehr ging, sagt die Seite. Es war dort dann auch nicht zu sehen.
		const sagen = (satz: string) => {
			if (!/gibt es nicht mehr|schon eingetragen/.test(satz)) return;
			const [sieht, wartet] = [spuren(l.dokument), new Set(l.wartet.map((w) => w.id))];
			for (const [id, s] of k.getan) if (!oben(id) && !wartet.has(id) && !an_doppeltem(id)) for (const x of s) if (!sieht.has(x)) darf_fehlen.add(x);
		};
		const l = new Aufnahmeleitung(server.sicht(), { wege: tab.seite.aufnahmewege_fuer(b), ablage: tab.seite.ablage_fuer<Handlungen>(b), sagen, weiter: () => kuechen.includes(k) && zu(k) });
		const k: Kueche = { g, tab, wer: b.wer, id: b.id, l, los: tab.seite.festhalten(b, () => l.neu_ablegen()), getan: new Map(), blick: null };
		kuechen.push(k);
		alle_kuechen.push(k);
	};
	const weg = (k: Kueche) => void kuechen.splice(kuechen.indexOf(k), 1);
	const zu = (k: Kueche) => {
		weg(k);
		void k.l.schliessen().then((offen) => {
			k.los();
			if (offen) void k.tab.seite.nachholen(k.wer, () => {});
		});
	};
	const aufnahmen = (g: Geraet) => g.db.alles<Datensatz<any>>('bearbeitungen').filter((d) => 'handlungen' in d.stand) as Datensatz<Handlungen>[];
	const im_geraet = (g: Geraet) => aufnahmen(g).flatMap((d) => [...d.stand.handlungen, ...d.stand.abgelehnt].map((h) => h.id));
	/** Mit dem Tab geht, was noch nicht im Gerät lag. */
	const abstuerzen = (k: Kueche) => {
		k.tab.abstuerzen();
		const liegt = new Set(im_geraet(k.g));
		for (const x of alle_kuechen) if (x.tab === k.tab) for (const [id, s] of x.getan) if (!liegt.has(id) && !oben(id)) for (const y of s) darf_fehlen.add(y);
		// Mit einem Foto, das noch nicht im Gerät lag, fehlt auch der Schritt, den es begonnen hat.
		for (const d of aufnahmen(k.g)) if (d.id === k.id) ausgefallenes(d.stand);
		weg(k);
	};
	const behalten = async (k: Kueche) => {
		weg(k);
		const { stand, fotos } = await k.l.herausgeben();
		ausgefallenes(stand);
		await k.tab.seite.aufnahme_behalten({ wer: k.wer, rezept: KOPIE, id: k.id }, stand, fotos);
		k.los();
	};
	/** Was hier wartet und auf dem bekannten Stand nicht (mehr) geht oder von Späterem ersetzt ist. */
	const ausgefallenes = (h: Handlungen) => {
		const da = spuren(mit_wartendem(h).dokument);
		for (const w of h.handlungen) for (const k of alle_kuechen) for (const s of k.getan.get(w.id) ?? []) if (!da.has(s)) darf_fehlen.add(s);
	};

	/** Im Nachtrag steht alles, was auf dem Gerät zu sehen war. */
	server.bei_nachtrag = (n) => {
		const da = spuren(n.dokument);
		for (const h of [...kuechen.map((k) => ({ offen: true, handlungen: k.l.wartet, zu_sehen: k.l.dokument })), ...geraete.flatMap(aufnahmen).map((d) => ({ offen: false, handlungen: d.stand.handlungen, zu_sehen: mit_wartendem(d.stand).dokument }))]) {
			if (!h.handlungen.some((w) => n.ids.includes(w.id))) continue;
			const sieht = spuren(h.zu_sehen);
			// Und an seinem Schritt, mit dem Satz, der dort stand.
			for (const s of h.offen && h.handlungen.every((w) => n.ids.includes(w.id) || OHNE_INHALT.includes(w.handlung.art as Handlung['art'])) ? h.zu_sehen.schritte : []) {
				const x = n.dokument.schritte.find((y) => y.id === s.id);
				const wie = (y: typeof s) => [s.text && y.text, y.zutaten.map((z) => z.name)].join();
				if (x ? wie(x) !== wie(s) : s.text) fehler.push(`im Nachtrag steht ${x && wie(x)} statt ${wie(s)}`);
			}
			for (const w of h.handlungen) for (const k of alle_kuechen) for (const s of k.getan.get(w.id) ?? []) if (!sieht.has(s)) darf_fehlen.add(s);
			else if (n.ids.includes(w.id) && !da.has(s)) fehler.push(`im Nachtrag fehlt ${s}`);
		}
	};

	/** Was der Server ablehnt, sagt er. Mehr als das hier darf es nicht sein. */
	const annehmen = server.annehmen.bind(server);
	server.annehmen = (weg, init, wer) => {
		const a = annehmen(weg, init, wer);
		if (a.status !== 409 || !weg.includes('/aufnehmen/') || typeof init.body !== 'string') return a;
		const n = JSON.parse(init.body);
		if (n.art === 'uebernehmen') return a;
		if (n.art === 'wiegen') {
			// Eine Zutat, die noch keinen Namen hat, bekommt den aus der abgelehnten Meldung.
			const da = server.aufnahme && alle_zutaten(server.stand.dokument).find((z) => z.id === server.aufnahme!.gewogen?.[n.tara_nr]);
			if (da && n.name && ohne_namen(da.name) && !doppelte.has(schritt_id(n.id))) fehler.push(`${n.name} heißt noch ${da.name}`);
			doppelte.add(schritt_id(n.id));
		} else if (an_doppeltem(n.id)) fehler.push(`${n.art} am Schritt eines doppelten Gewichts abgelehnt`);
		void a.clone().json().then(({ fehler: f }) => /^(?:Das ist schon eingetragen|Diese[nr]? (?:Schritt|Zutat) gibt es nicht mehr)\.$/.test(f) || fehler.push(`abgelehnt: ${f}`));
		for (const k of alle_kuechen) for (const s of k.getan.get(n.id) ?? []) darf_fehlen.add(s);
		return a;
	};

	/* --- Waage --------------------------------------------------------- */
	/** Was gerade liegt, und zu welcher Null es gehört. */
	let liegt: { g: number; tara_nr: number; name: string } | null = null;
	const gilt = () => (liegt && server.aufnahme && server.aufnahme.tara.nr === liegt.tara_nr ? liegt : null);
	const legen = () => {
		if (!server.aufnahme || gilt()) return;
		// Jedes Gewicht gibt es einmal, und keins sieht verdoppelt oder geglättet wie ein anderes aus.
		const name = nachkochen && zufall() < 0.4 ? `R${bis(3)}` : `Z${++nr}`;
		if (gewichte.has(name)) return;
		const g = 1003 + 200 * gewichte.size;
		gewichte.set(name, g);
		liegt = { g, tara_nr: server.aufnahme.tara.nr, name };
	};
	const eintragen = (name: string, g: number) => {
		verfasst.add(`${name}:${g}`);
		return [`${name}:${g}`, ...(/^Z/.test(name) ? [name] : [])];
	};
	const waage_schickt = (h: Handlung) =>
		server.annehmen(`/rezepte/${KOPIE}/aufnehmen/stand`, { method: 'POST', body: JSON.stringify({ id: crypto.randomUUID().replaceAll('-', '').slice(0, 16), her_ms: 0, ...h }) }, 'waage');
	/** Die Waage bestätigt selbst, mit dem Stand, den sie zuletzt sah. */
	const waage_bestaetigt = (spaeter = false) => {
		const w = liegt;
		if (!w || !server.aufnahme) return;
		const antwort = waage_schickt({ art: 'wiegen', g: w.g, name: spaeter ? undefined : w.name, tara_nr: w.tara_nr });
		if (antwort.status === 200 && !spaeter) eintragen(w.name, w.g);
		else if (w.tara_nr === server.aufnahme.tara.nr) fehler.push('die Waage durfte nicht');
	};

	/* --- Was geschieht -------------------------------------------------- */
	const tun = (k: Kueche, h: Handlung, ...s: string[]) => {
		const vorher = k.l.wartet;
		if (!k.l.tun(h)) return;
		const w = k.l.wartet.at(-1);
		if (!w || vorher.includes(w)) return;
		for (const x of s) verfasst.add(x);
		k.getan.set(w.id, s);
		if (w.handlung.art === 'text' || w.handlung.art === 'zeit') am_schritt.set(w.id, w.handlung.schritt);
	};
	/** Gesprochen statt getippt, wie `Sprechen.svelte`. */
	const sprechen = (k: Kueche, gesagt: string, spur: string) => {
		for (const { id, handlung } of gesprochenes_deuten(gesagt, k.l.gezeigt, { liegt: null, bekannte: [] }).handlungen) {
			// Der Schritt, an den es kommt: ein genannter, oder der auf sein Verb wartet.
			const ziel = ('schritt' in handlung && handlung.schritt) || ('zu' in handlung && handlung.zu) || '';
			if (!k.l.tun(handlung, id)) return;
			verfasst.add(spur);
			k.getan.set(id, [spur]);
			am_schritt.set(id, ziel);
		}
	};
	const fotografieren = (k: Kueche, dauert: number) => {
		void k.l.foto(new Blob([`foto ${++nr}`]), async (x) => (await new Promise((r) => setTimeout(r, dauert)), x));
		const w = k.l.wartet.at(-1);
		if (w?.handlung.art !== 'foto' || k.getan.has(w.id)) return;
		verfasst.add(w.id);
		k.getan.set(w.id, [w.id]);
		if (w.handlung.schritt) am_schritt.set(w.id, w.handlung.schritt);
	};
	const handeln = (k: Kueche) => {
		const { l } = k;
		if (l.verbindung === 'geloescht') return void (zufall() < 0.4 && behalten(k));
		const was = zufall();
		const s = eins_von(l.dokument.schritte);
		if (was < 0.12) {
			const z = `Z${++nr}`;
			tun(k, { art: 'zutat_dazu', name: z, menge: 1, einheit: 'EL' }, z);
		} else if (was < 0.3) {
			// Was das Telefon von der Waage weiß, kann alt sein.
			if (zufall() < 0.7 && k.tab.netz) k.blick = gilt();
			const b = k.blick;
			if (b) tun(k, { art: 'wiegen', g: b.g, name: b.name, tara_nr: b.tara_nr }, ...(l.lage.tara.nr <= b.tara_nr ? eintragen(b.name, b.g) : []));
		} else if (was < 0.4) tun(k, { art: 'verb', verb: eins_von(['Schneiden', 'Köcheln', 'Mischen']) });
		else if (was < 0.48 && s) {
			const w = `w${++nr}`;
			tun(k, { art: 'text', schritt: s.id, text: `${s.text} ${w}` }, w);
		} else if (was < 0.54 && s) {
			const sekunden = 7200 + ++nr;
			zeiten.add(sekunden);
			tun(k, { art: 'zeit', schritt: s.id, sekunden }, `T${sekunden}`);
		} else if (was < 0.6) {
			fotografieren(k, bis(2500));
		} else if (was < 0.66) {
			const id = l.lage.jetzt?.schritt ?? l.lage.nebenbei.at(-1)?.schritt;
			if (id) tun(k, { art: 'schritt_fertig', schritt: id });
		} else if (was < 0.7) {
			const vorher = l.wartet;
			l.nimm_zurueck();
			const w = l.wartet.at(-1);
			// Noch nie unterwegs: Dann ist sie einfach nicht mehr da. Sonst nennt das Zurücknehmen, was es meint.
			const ziel = l.wartet.length < vorher.length ? vorher.at(-1)!.id : w && w.handlung.art === 'zurueck' && !vorher.includes(w) ? w.handlung.ziel : undefined;
			if (ziel) for (const x of alle_kuechen) for (const y of x.getan.get(ziel) ?? []) darf_fehlen.add(y);
		} else if (was < 0.76) k.tab.netz = !k.tab.netz;
		else if (was < 0.79) k.tab.antwort_weg = !k.tab.antwort_weg;
		else if (was < 0.81) k.tab.statt = k.tab.statt ? null : () => seite_html(502);
		else if (was < 0.84) {
			abstuerzen(k);
			auf(k.g);
		} else if (was < 0.87) {
			zu(k);
			auf(k.g, k.tab);
		} else if (was < 0.89) l.wieder_da();
		else if (was < 0.93) tun(k, { art: 'beenden' });
		else schluss(k);
		k.tab.hin = bis(2) * bis(1500);
		k.tab.zurueck = bis(2) * bis(2500);
	};
	/** Beide bestätigen dasselbe Gewicht, das Telefon ohne Netz, und dort geht es gleich weiter. */
	const doppelt_wiegen = (k: Kueche) => {
		const { l } = k;
		legen();
		const b = gilt();
		if (!b || l.verbindung !== 'gesichert' || l.wartet.length > 0 || l.lage.tara.nr !== b.tara_nr) return;
		k.tab.netz = false;
		tun(k, { art: 'wiegen', g: b.g, name: b.name, tara_nr: b.tara_nr }, ...eintragen(b.name, b.g));
		const mein = l.dokument.schritte.find((s) => s.zutaten.some((z) => z.name === b.name));
		// Mal mit Namen, mal mit „Später“.
		waage_bestaetigt(zufall() < 0.5);
		if (zufall() < 0.4) waage_schickt({ art: 'verb', verb: eins_von(['Schneiden', 'Mischen']) });
		for (let i = 1 + bis(4); i > 0 && mein; i--) {
			const n = ++nr;
			const was = bis(5);
			if (was === 4) sprechen(k, eins_von(['In der Pfanne w# schneiden.', 'Vorsichtig w# mischen.', 'Mit Deckel w# drauf.']).replace('#', String(n)), `w${n}`);
			else if (was === 0) tun(k, { art: 'verb', verb: eins_von(['Schneiden', 'Köcheln', 'Mischen']) });
			else if (was === 1) tun(k, { art: 'text', schritt: mein.id, text: `${b.name} w${n}` }, `w${n}`);
			else if (was === 2) {
				zeiten.add(7200 + n);
				tun(k, { art: 'zeit', schritt: mein.id, sekunden: 7200 + n }, `T${7200 + n}`);
			} else fotografieren(k, 0);
		}
	};
	const schluss = (k: Kueche) => {
		const { l } = k;
		if (l.lage.phase !== 'durchsehen') return;
		if (!nachkochen) return void (zufall() < 0.5 && l.abschliessen({ art: 'fertig', titel: 'Eintopf' }));
		// Ein ungeduldiger Druck, bevor verglichen ist. Den fängt der Server.
		if (!l.vergleich || l.vergleich.abweichungen.length === 0) return void l.abschliessen({ art: 'verwerfen', nur_gleich: true });
		if (zufall() < 0.25) return void l.abschliessen({ art: 'fertig' });
		const mit = l.vergleich.abweichungen.filter(() => zufall() < 0.8).map((x) => x.id);
		if (mit.length > 0) void l.abschliessen({ art: 'uebernehmen', mit, stand: l.vergleich.stand });
	};
	/** Jemand ändert im Editor die Kopie oder das Rezept, von dem sie kommt. */
	const editor = () => {
		const kopie_ = zufall() < 0.6 || !server.original;
		if (kopie_ && server.geloescht) return;
		const d = kopie(kopie_ ? server.stand.dokument : server.original!.dokument);
		const vorher = kopie(d);
		const s = eins_von(d.schritte);
		const was = bis(5);
		const n = ++nr;
		if (was === 0) d.titel = `${d.titel} w${n}`;
		else if (was === 1 && s) s.grad = 1000 + n;
		else if (was === 2 && s) s.text += ` w${n}`;
		else if (was === 3) d.schritte = schritt_verschieben(d, bis(d.schritte.length), bis(d.schritte.length)).schritte;
		else if (!kopie_ && s?.zutaten[0]) Object.assign(s.zutaten[0], { menge: 3, einheit: 'EL' });
		for (const x of spuren(d)) if (!spuren(vorher).has(x)) verfasst.add(x);
		if (kopie_) {
			server.sichern({ version: server.stand.version, dokument: d }, 'clara');
			verloren_zwischen(vorher, d);
		} else {
			server.original!.fassungen.push(vorher);
			server.original!.dokument = d;
			server.original!.version++;
		}
	};

	for (const g of geraete) auf(g);
	for (let n = 0; n < SCHRITTE; n++) {
		if (kuechen.length < 2 && zufall() < 0.2) auf(eins_von(geraete));
		const was = zufall();
		if (saat % 8 >= 4 && saat % 2 === 0 && n % 12 === 5 && kuechen.length > 0) doppelt_wiegen(eins_von(kuechen));
		else if (was < 0.14) legen();
		else if (was < 0.2) waage_bestaetigt();
		else if (was < 0.26) editor();
		else if (kuechen.length > 0) handeln(eins_von(kuechen));
		await vi.advanceTimersByTimeAsync(bis(3) === 0 ? bis(4000) : bis(600));
	}

	/* --- Alle wieder am Netz -------------------------------------------- */
	for (let n = 0; n < 4; n++) {
		for (const k of alle_kuechen) Object.assign(k.tab, { netz: true, antwort_weg: false, statt: null, hin: 0, zurueck: 0 });
		for (const k of [...kuechen]) k.l.wieder_da();
		await vi.advanceTimersByTimeAsync(6000);
		for (const k of [...kuechen]) if (k.l.verbindung === 'geloescht') void behalten(k);
		await vi.advanceTimersByTimeAsync(4000);
		for (const g of geraete) {
			const { seite } = new Tab(g);
			for (const d of aufnahmen(g)) if (d.angehalten) ausgefallenes(d.stand);
			for (const a of await Promise.race([seite.verwaiste(g.angemeldet!, new Set()), vi.advanceTimersByTimeAsync(2000).then(() => [])])) void seite.behalten(a);
			await vi.advanceTimersByTimeAsync(3000);
			void seite.nachholen(g.angemeldet!, () => {});
			await vi.advanceTimersByTimeAsync(6000);
		}
	}

	expect(fehler).toEqual([]);
	const o = server.original;
	const staende = [...server.staende, ...(o ? [o.dokument, ...o.fassungen] : [])];
	/* Kein Gewicht doppelt. */
	for (const d of staende)
		for (const [name, g] of gewichte) {
			const drin = alle_zutaten(d).filter((z) => z.name === name);
			const summe = Math.max(...drin.map((z) => Math.max(z.menge ?? 0, z.gemessen ?? 0)), 0);
			expect(summe < g * 1.5 && drin.length < 2, `${name} doppelt: ${drin.map((z) => z.menge)}`).toBe(true);
		}
	for (const h of [server.handlungen, ...server.fruehere]) expect(new Set(h.map((x) => x.id)).size, 'doppelt gezählt').toBe(h.length);
	/* Nichts fehlt. */
	const da = new Set(staende.flatMap((d) => [...spuren(d)]));
	const noch = new Set(geraete.flatMap(im_geraet));
	for (const k of alle_kuechen) for (const [id, s] of k.getan) if (noch.has(id)) for (const x of s) da.add(x);
	expect([...verfasst].filter((x) => !da.has(x) && !weggenommen.has(x) && !abgewaehlt.has(x) && !darf_fehlen.has(x)), 'verloren').toEqual([]);
	for (const k of kuechen) if (server.aufnahme) expect([k.l.verbindung, k.l.wartet.length], 'hängt').toEqual(['gesichert', 0]);
	for (const k of alle_kuechen) k.tab.abstuerzen();
	return { ende: o ? (server.vorbei ? 'zu Ende' : server.stand.entwurf ? 'läuft' : 'Variante') : server.stand.entwurf ? 'neu, läuft' : 'neu, fertig', spaet: server.fassungen.size };
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('IDBKeyRange', Bereich);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
async function pruefen(saat: number) {
	vi.clearAllTimers();
	try {
		return await lauf(saat);
	} catch (f) {
		throw new Error(`Lauf ${saat}: ${(f as Error).message}`, { cause: f });
	}
}

const nur = process.env.LAUF;
it.skipIf(nur)('verliert auch in früher gescheiterten Folgen nichts', { timeout: 120_000 }, async () => {
	for (const saat of FRUEHERE) await pruefen(saat);
});
it.each(nur ? [Number(nur)] : Array.from({ length: GRUPPEN }, (_, i) => i))('jede Abweichung landet irgendwo, kein Gewicht doppelt (%i)', { timeout: 120_000 }, async (teil) => {
	if (nur) return void (await pruefen(teil));
	const je = LAEUFE / GRUPPEN;
	const gezaehlt: Record<string, number> = {};
	for (let saat = AB + teil * je + 1; saat <= AB + (teil + 1) * je; saat++) {
		const { ende, spaet } = await pruefen(saat);
		for (const x of [ende, ...(spaet ? ['mit Fassung'] : [])]) gezaehlt[x] = (gezaehlt[x] ?? 0) + 1;
	}
	if (process.env.ZAEHLEN) console.log(gezaehlt);
});
