/**
 * Server und Ablage aus Pappe für die Tests des Rezepteditors. Der Server
 * verhält sich wie der echte (Version, 409, unbekannte Fotos fallen weg,
 * eine Fassung je Id), nur langsam oder mit Lücken, wenn der Test es will.
 */
import type { Ablage, Gemerkt, Leitung, Scheitern, Stand } from '#lib/rezept_editor.svelte';
import { alle_zutaten, type Rezeptdokument } from '#lib/rezept_dokument';

export const kopie = <T>(x: T): T => structuredClone(x);
const NETZ = { art: 'netz' } as const;

export class Pappserver implements Leitung {
	stand: Stand;
	netz = true;
	/** Wie lange eine Anfrage dauert: `hin` bis sie ankommt, `zurueck` bis die Antwort da ist. */
	hin = 0;
	zurueck = 0;
	gleichzeitig = 0;
	hoechstens = 0;
	anfragen = 0;
	fassungen = new Map<string, Rezeptdokument>();
	fotos: (string | null)[] = [];
	titelbild: Blob | null = null;
	constructor(dokument: Rezeptdokument, entwurf = false) {
		this.stand = { version: 1, entwurf, dokument: kopie(dokument) };
	}
	/** Der Weg hin und zurück. Fehlt das Netz am Ende, geht nur die Antwort verloren. */
	async #weg<T>(tun: () => T): Promise<T | typeof NETZ> {
		if (this.hin) await new Promise((r) => setTimeout(r, this.hin));
		if (!this.netz) return NETZ;
		const antwort = kopie(tun());
		if (this.zurueck) await new Promise((r) => setTimeout(r, this.zurueck));
		return this.netz ? antwort : NETZ;
	}
	async sichern(version: number, dokument: Rezeptdokument, fertig: boolean) {
		this.anfragen++;
		this.hoechstens = Math.max(this.hoechstens, ++this.gleichzeitig);
		try {
			return await this.#weg(() => this.annehmen(version, dokument, fertig));
		} finally {
			this.gleichzeitig--;
		}
	}
	annehmen(version: number, dokument: Rezeptdokument, fertig: boolean, von?: string) {
		if (version !== this.stand.version) return { art: 'veraltet' as const, stand: this.stand };
		const d = kopie(dokument);
		for (const s of d.schritte) if (s.bildId && !this.fotos.includes(s.bildId)) s.bildId = null;
		// Lebensmittel zuordnen, mit dem Namen, den es schon hat.
		for (const z of alle_zutaten(d))
			if (!z.lebensmittelId) Object.assign(z, { lebensmittelId: crypto.randomUUID(), name: z.name === 'Zwiebel' ? 'Zwiebeln' : z.name });
		this.stand = { version: version + 1, entwurf: this.stand.entwurf && !fertig, dokument: d, von };
		return { art: 'gesichert' as const, stand: this.stand };
	}
	lesen = () => this.#weg(() => ({ art: 'stand' as const, stand: this.stand }));
	behalten = (id: string, d: Rezeptdokument): Promise<{ art: 'gesichert' } | Scheitern> =>
		this.#weg(() => {
			this.fassungen.set(id, kopie(d));
			return { art: 'gesichert' as const };
		});
	hochladen = (id: string | null, daten: Blob | null): Promise<{ art: 'gesichert' } | Scheitern> =>
		this.#weg(() => {
			if (id === null) this.titelbild = daten;
			this.fotos.push(id);
			return { art: 'gesichert' as const };
		});
	/** Jemand anderes sichert. */
	fremd(wie: (d: Rezeptdokument) => Rezeptdokument) {
		this.annehmen(this.stand.version, wie(kopie(this.stand.dokument)), false, 'Anna');
	}
}

export class Schublade implements Ablage {
	inhalt: Gemerkt | null = null;
	bilder = new Map<string | null, Blob | null>();
	voll = false;
	schreiben(g: Gemerkt) {
		if (this.voll) return false;
		this.inhalt = kopie(g);
		return true;
	}
	loeschen() {
		this.inhalt = null;
	}
	async foto_schreiben(id: string | null, daten: Blob | null) {
		this.bilder.set(id, daten);
	}
	async foto_loeschen(id: string | null) {
		this.bilder.delete(id);
	}
	async fotos() {
		return [...this.bilder].map(([id, daten]) => ({ id, daten }));
	}
}
