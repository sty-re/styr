/**
 * Zwei Editoren am selben Rezept, in zufälliger Folge: tippen, einfügen,
 * löschen, verschieben, Rückgängig, Fotos, Netz weg, Tab abgestürzt,
 * „Fertig“, und jede Antwort kommt irgendwann oder nie.
 *
 * Jede Eingabe ist ein Wort, das es nur einmal gibt. Am Ende steht es im
 * Rezept oder in einer Fassung, oder jemand hat es selbst weggenommen.
 *
 * Scheitert ein Lauf, nennt der Test seine Nummer: `LAUF=123` spielt nur
 * diesen nach.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { schritt_aendern, schritt_einfuegen, schritt_entfernen, schritt_verschieben } from '#lib/rezept_bearbeiten';
import { neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { gleich } from '#lib/rezept_abgleich';
import { RezeptEditor, type Leitung } from '#lib/rezept_editor.svelte';
import { Pappserver, Schublade, kopie } from './editor_hilfe';

const LAEUFE = 400;
const SCHRITTE = 45;

/** Zufall, der sich wiederholen lässt (mulberry32). */
function wuerfel(saat: number) {
	return () => {
		saat = (saat + 0x6d2b79f5) | 0;
		let t = Math.imul(saat ^ (saat >>> 15), 1 | saat);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const worte = (d: Rezeptdokument) => new Set(d.schritte.flatMap((s) => [...s.text.matchAll(/w\d+/g)].map((m) => m[0])));
const bilder = (d: Rezeptdokument) => d.schritte.flatMap((s) => s.bildId ?? []);
const spuren = (d: Rezeptdokument) => new Set([...worte(d), ...bilder(d)]);

type Platz = {
	name: string;
	leitung: Pappserver;
	ablage: Schublade;
	editor: RezeptEditor;
	/** Was diese Person geschrieben und was sie selbst weggenommen hat. */
	eigen: Set<string>;
	weg: Set<string>;
	gesagt: string[];
};

async function lauf(saat: number) {
	const zufall = wuerfel(saat);
	const bis = (n: number) => Math.floor(zufall() * n);
	const rezept = new Pappserver({ ...neues_dokument('Suppe'), schritte: ['A', 'B', 'C'].map((text) => neuer_schritt({ text })) }, true);
	/** Jede Person hat ihr eigenes Netz, aber es ist ein Server. */
	const leitung = () => {
		const l = new Pappserver(rezept.stand.dokument);
		Object.defineProperty(l, 'stand', { get: () => rezept.stand, set: (s) => (rezept.stand = s) });
		l.fassungen = rezept.fassungen;
		l.fotos = rezept.fotos;
		return l;
	};
	const oeffnen = (name: string, alt?: Platz): Platz => {
		const p = {
			name,
			leitung: alt?.leitung ?? leitung(),
			ablage: new Schublade(),
			eigen: alt?.eigen ?? new Set<string>(),
			weg: alt?.weg ?? new Set<string>(),
			gesagt: []
		} as unknown as Platz;
		p.editor = new RezeptEditor(kopie(rezept.stand), { leitung: p.leitung as Leitung, ablage: p.ablage, sagen: (t) => p.gesagt.push(t) });
		return p;
	};
	const plaetze = [oeffnen('Anna'), oeffnen('Ben')];
	const verwaist: Platz[] = [];
	const erwartet = new Set<string>();
	let nr = 0;

	const tun = async (p: Platz) => {
		const e = p.editor;
		const vorher = spuren(e.dok);
		const i = bis(e.dok.schritte.length);
		const s = e.dok.schritte[i];
		const wort = () => {
			const w = `w${++nr}`;
			erwartet.add(w);
			p.eigen.add(w);
			return w;
		};
		const weggenommen = () => {
			const jetzt = spuren(e.dok);
			return [...vorher].filter((w) => !jetzt.has(w));
		};
		const was = zufall();
		if (was < 0.4 && s) e.aendern((d) => schritt_aendern(d, s.id, { text: `${s.text} ${wort()}` }), zufall() < 0.5 ? `text:${s.id}` : undefined);
		else if (was < 0.5) e.aendern((d) => schritt_einfuegen(d, neuer_schritt({ text: wort() }), i));
		else if (was < 0.56 && s) {
			e.aendern((d) => schritt_entfernen(d, s.id));
			for (const w of weggenommen()) p.weg.add(w);
		} else if (was < 0.61 && s) e.aendern((d) => schritt_verschieben(d, i, bis(d.schritte.length)));
		else if (was < 0.73) {
			const zurueck = zufall() < 0.65;
			if (zurueck) e.rueckgaengig();
			else e.wiederholen();
			for (const w of weggenommen()) {
				if (!p.eigen.has(w) && !p.weg.has(w)) throw new Error(`${p.name}: ${zurueck ? 'Rückgängig' : 'Wiederholen'} nimmt fremdes ${w} weg`);
				p.weg.add(w);
			}
			const andere = [...plaetze, ...verwaist].filter((x) => x.weg !== p.weg);
			for (const w of spuren(e.dok))
				if (!vorher.has(w) && !p.weg.has(w) && andere.some((x) => x.weg.has(w)) && !p.eigen.has(w)) throw new Error(`${p.name}: holt ${w} zurück, das jemand anderes gelöscht hat`);
		} else if (was < 0.77 && s) {
			e.foto_setzen(s.id, new Blob([String(nr)]));
			const id = e.dok.schritte[i].bildId!;
			erwartet.add(id);
			p.eigen.add(id);
			for (const w of weggenommen()) p.weg.add(w);
		} else if (was < 0.84) p.leitung.netz = !p.leitung.netz;
		else if (was < 0.88) {
			// Der Tab geht zu. Gleich ist er wieder offen, mit einer eigenen Bearbeitung.
			e.schliessen();
			verwaist.push(p);
			plaetze[plaetze.indexOf(p)] = oeffnen(p.name, p);
		} else if (was < 0.93) void e.holen();
		else if (was < 0.96) {
			const gesagt = p.gesagt.length;
			void e.sichern(true).then((ja) => {
				if (ja && p.gesagt.length > gesagt) fertig_nach_streit = `${p.name}: „Fertig“ galt nach einem Streit`;
			});
		} else await nachholen();
		p.leitung.hin = bis(2) * bis(1500);
		p.leitung.zurueck = bis(2) * bis(1500);
	};
	let fertig_nach_streit: string | null = null;

	async function nachholen() {
		const p = verwaist.shift();
		if (!p) return;
		const neu = new RezeptEditor(kopie(p.ablage.inhalt ?? rezept.stand), { leitung: p.leitung as Leitung, ablage: p.ablage, gemerkt: p.ablage.inhalt, sagen: (t) => p.gesagt.push(t) });
		await neu.fotos_laden();
		const lief = (async () => {
			await neu.aufholen();
			await neu.wieder_da();
		})();
		await vi.advanceTimersByTimeAsync(20_000);
		await lief;
		const sauber = neu.sauber;
		neu.schliessen();
		if (!sauber) verwaist.push(p);
	}

	for (let n = 0; n < SCHRITTE; n++) {
		await tun(plaetze[bis(2)]);
		await vi.advanceTimersByTimeAsync(bis(3) === 0 ? bis(4000) : bis(900));
	}

	// Alle wieder am Netz, alles geht hoch.
	for (const p of [...plaetze, ...verwaist]) Object.assign(p.leitung, { netz: true, hin: 0, zurueck: 0 });
	await vi.advanceTimersByTimeAsync(30_000);
	for (let n = 0; n < 20 && verwaist.length > 0; n++) await nachholen();
	for (let n = 0; n < 3; n++) {
		for (const p of plaetze) void p.editor.wieder_da().then(() => p.editor.holen());
		await vi.advanceTimersByTimeAsync(10_000);
	}

	if (fertig_nach_streit) throw new Error(fertig_nach_streit);
	expect(verwaist).toEqual([]);
	for (const p of plaetze) {
		expect([p.name, p.editor.zustand, p.editor.sauber]).toEqual([p.name, 'gesichert', true]);
		expect(p.ablage.inhalt).toBeNull();
		expect(gleich(p.editor.dok, rezept.stand.dokument)).toBe(true);
	}
	const da = new Set([rezept.stand.dokument, ...rezept.fassungen.values()].flatMap((d) => [...spuren(d)]));
	const weg = new Set([...plaetze].flatMap((p) => [...p.weg]));
	expect([...erwartet].filter((w) => !da.has(w) && !weg.has(w))).toEqual([]);
	for (const p of plaetze) p.editor.schliessen();
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const nur = process.env.LAUF;
it.each(nur ? [Number(nur)] : Array.from({ length: 8 }, (_, i) => i))('verliert keine Eingabe spurlos (%i)', { timeout: 60_000 }, async (teil) => {
	for (let saat = nur ? teil : teil * (LAEUFE / 8) + 1; saat <= (nur ? teil : (teil + 1) * (LAEUFE / 8)); saat++) {
		try {
			await lauf(saat);
		} catch (f) {
			throw new Error(`Lauf ${saat}: ${(f as Error).message}`, { cause: f });
		}
	}
});
