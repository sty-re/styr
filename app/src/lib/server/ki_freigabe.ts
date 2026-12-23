/**
 * **Die eine Stelle, die eine Anfrage an einen Anbieter freigibt** (docs/ki.md).
 *
 * Hinaus geht nur, was jemand mit genau diesen Empfängern gesehen hat. Wer
 * etwas hinausschicken will, nennt die Kennung der gezeigten Empfänger, gleich
 * ob Editor, Aufnahme, CLI oder MCP. Passt sie zur heutigen Einrichtung, gibt
 * es dafür eine `Freigabe`, sonst 409 mit den heutigen. `schicken()` in ki.ts
 * ist die einzige Tür nach draußen und nimmt nichts ohne sie.
 */
import { createHash } from 'node:crypto';
import { Fachfehler } from './fehler';
import { ki_konfig, wohin } from './ki_konfig';

/**
 * `lesen`: Fotos, Texte, Sätze. `sprache`: Gesprochenes, samt dem, was danach
 * mit seinem Text geschieht. `aufschreiben`: nur die Tonaufnahme, der Text
 * kommt zurück.
 */
export type Vorgang = 'lesen' | 'sprache' | 'aufschreiben';

const host = (adresse: string) => new URL(adresse).host;

/** Alle, zu denen dieser Vorgang führen kann, der Reihe nach. Leer: nicht eingerichtet. */
function adressen(v: Vorgang): string[] {
	const { lesen, sprache } = ki_konfig();
	if (v === 'lesen') return lesen ? [lesen.adresse] : [];
	if (!sprache) return [];
	return [sprache.adresse, ...(v === 'sprache' && lesen ? [lesen.adresse] : [])];
}

/** So merkt es sich Styr an der Person (`benutzer.ki_hinweise`). */
const merkmal = (v: Vorgang) => `${v}:${adressen(v).map(host).join('+')}`;

/** Steht für genau die heutigen Empfänger. Ein Hash: Die Adresse eines Servers im eigenen Netz muss draußen niemand kennen. null: nicht eingerichtet. */
export const kennung = (v: Vorgang): string | null => (adressen(v).length === 0 ? null : createHash('sha256').update(merkmal(v)).digest('hex').slice(0, 16));

export type Empfaenger = {
	kennung: string;
	/** Namen der Anbieter, ohne die im eigenen Netz. */
	an: string[];
	/** Wohin es geht, in einem Satz. */
	satz: string;
	/** Nur im Server: unter welchem Namen es an der Person steht. */
	merkmal: string;
};
export async function empfaenger(v: Vorgang): Promise<Empfaenger | null> {
	const k = kennung(v);
	if (k === null) return null;
	const an = [...new Set((await Promise.all(adressen(v).map((a) => wohin(a)))).filter((x) => x !== null))];
	return { kennung: k, an, satz: an.length > 0 ? `Das geht an ${an.join(' und ')}.` : 'Das bleibt im eigenen Netz.', merkmal: merkmal(v) };
}

/** Die genannten Empfänger sind nicht die von heute. Es ging nichts hinaus. */
export class FalscheEmpfaenger extends Fachfehler {}

const DARF = Symbol('nur freigeben()');
/** Gilt für die Empfänger, die jemand gesehen hat. Nur `freigeben()` stellt eine aus. */
export class Freigabe {
	readonly #hosts: ReadonlySet<string>;
	readonly merkmal: string;
	constructor(schluessel: typeof DARF, v: Vorgang) {
		if (schluessel !== DARF) throw new Error('Eine Freigabe stellt nur freigeben() aus.');
		this.#hosts = new Set(adressen(v).map(host));
		this.merkmal = merkmal(v);
	}
	/** Darf es an diese Adresse? Wirft, wenn sie nicht unter den gezeigten war. */
	pruefen(adresse: string) {
		if (!this.#hosts.has(host(adresse))) throw new FalscheEmpfaenger('Inzwischen ist ein anderer Anbieter eingerichtet. Es ging nichts hinaus.', 409);
	}
}

/**
 * Gibt frei, wenn `gezeigt` die heutigen Empfänger eines dieser Vorgänge
 * nennt. Sonst wirft es `FalscheEmpfaenger` mit den heutigen.
 */
export async function freigeben(vorgaenge: readonly [Vorgang, ...Vorgang[]], gezeigt: unknown): Promise<Freigabe> {
	const v = vorgaenge.find((x) => kennung(x) !== null && kennung(x) === gezeigt);
	if (v) return new Freigabe(DARF, v);
	const heute = await empfaenger(vorgaenge[0]);
	if (!heute) throw new Fachfehler('Das ist in diesem Styr nicht eingerichtet.', 404);
	const { merkmal: _, ...zeigen } = heute;
	throw new FalscheEmpfaenger(
		`${gezeigt === undefined || gezeigt === null ? 'Dafür braucht es „empfaenger“.' : 'Die Empfänger sind heute andere, es ging nichts hinaus.'} ${heute.satz} Ist das in Ordnung, noch einmal mit empfaenger „${heute.kennung}“.`,
		409,
		{ empfaenger: zeigen }
	);
}
