/**
 * Wohin etwas geht, sagt Styr jeder Person, bevor es zum ersten Mal geht
 * (docs/ki.md). Hier steht für eine geladene Seite, welche Empfänger
 * eingerichtet sind und ob es schon gesagt ist. Jede Anfrage nennt die
 * gezeigten (`ziel`). Hat sich die Einrichtung geändert, schickt der Server
 * nichts hinaus und antwortet mit den neuen (lib/server/ki_hinweis.ts), dann
 * fragt die Seite noch einmal.
 */

/** `lesen`: Fotos, Texte, Sätze. `sprache`: Gesprochenes, samt dem, was danach mit seinem Text geschieht. */
export type Art = 'lesen' | 'sprache';
export type Angebot = {
	/** Wohin, null: im eigenen Netz. */
	wohin: string | null;
	/** Nur bei `sprache`: wohin danach der Text gehen kann. Fehlt, wenn ihn niemand liest. */
	danach?: string | null;
	/** Dieser Person noch nicht gesagt. */
	neu: boolean;
	/** Steht für genau diese Empfänger. */
	ziel: string;
};
export type Angebote = Record<Art, Angebot | null>;

export function sprechen_satz({ wohin, danach }: Pick<Angebot, 'wohin' | 'danach'>): string {
	if (!wohin && !danach) return 'Was du sprichst, bleibt in deinem Netz.';
	if (!wohin) return `Aufgeschrieben wird in deinem Netz. Der Text davon kann danach zum Lesen an ${danach} gehen.`;
	if (danach === wohin) return `Was du sprichst, geht zum Aufschreiben und Lesen an ${wohin}.`;
	const aufschreiben = `Was du sprichst, geht zum Aufschreiben an ${wohin}.`;
	return danach ? `${aufschreiben} Der Text davon kann danach zum Lesen an ${danach} gehen.` : aufschreiben;
}

export class Hinweise {
	#angebote = $state.raw<Angebote>({ lesen: null, sprache: null });
	constructor(a: Angebote) {
		this.#angebote = a;
	}
	/** Muss es vorher noch jemand hören? */
	muss = (art: Art): boolean => this.#angebote[art]?.neu ?? false;
	gesagt = (art: Art) => {
		const a = this.#angebote[art];
		if (a) this.#angebote = { ...this.#angebote, [art]: { ...a, neu: false } };
	};
	ziel = (art: Art): string => this.#angebote[art]?.ziel ?? '';
	/** Der Server sagt, dass andere Empfänger eingerichtet sind. */
	neue = (a: Angebote) => void (this.#angebote = a);

	/** „Die Fotos gehen zum Lesen an Anthropic.“ */
	lesen_satz(was: 'Die Fotos' | 'Die Sätze' | 'Der Text'): string {
		const einer = was === 'Der Text';
		const wohin = this.#angebote.lesen?.wohin;
		return wohin ? `${was} ${einer ? 'geht' : 'gehen'} zum Lesen an ${wohin}.` : `${was} ${einer ? 'bleibt' : 'bleiben'} in deinem Netz.`;
	}
	sprechen_satz = (): string => sprechen_satz(this.#angebote.sprache ?? { wohin: null });
}
