/**
 * Was man in der Küche tut (2026-12-23). Im Editor und an der Waage
 * beginnt ein Schritt mit einem Verb; Styr macht daraus einen Satz, den
 * man frei ändern kann, und kennt den üblichen Platz dazu.
 */
export type Verb = {
	name: string;
	/** Das Ende des Satzes: „Zwiebel und Knoblauch“ + „schneiden“. */
	satz: string;
	platz: string | null;
	laeuft_allein: boolean;
};

const v = (name: string, platz: string | null = null, laeuft_allein = false, satz = name.toLocaleLowerCase('de')): Verb => ({
	name,
	satz,
	platz,
	laeuft_allein
});

export const VERBEN: readonly Verb[] = [
	v('Schneiden'),
	v('Mischen'),
	v('Kneten'),
	v('Anbraten', 'herd'),
	v('Köcheln', 'herd', true, 'köcheln lassen'),
	v('Backen', 'ofen', true),
	v('Ruhen', null, true, 'ruhen lassen'),
	v('Kochen', 'herd', true),
	v('Dazugeben', 'herd'),
	v('Verrühren'),
	v('Pürieren'),
	v('Abschmecken'),
	v('Schmelzen', 'herd'),
	v('Vorheizen', 'ofen', true),
	v('Kühlen', 'kühlschrank', true, 'kalt stellen'),
	v('Schichten'),
	v('Anrichten')
];

export const verb_finden = (name: string): Verb | null => {
	const n = name.trim().toLocaleLowerCase('de');
	return VERBEN.find((x) => x.name.toLocaleLowerCase('de') === n) ?? null;
};

/* --- Platz und Hände aus dem Satz ------------------------------------ */

export type Ablauf = Pick<Verb, 'platz' | 'laeuft_allein'>;

const NICHTS: Ablauf = { platz: null, laeuft_allein: false };
const HERD: Ablauf = { platz: 'herd', laeuft_allein: false };
const HERD_ALLEIN: Ablauf = { platz: 'herd', laeuft_allein: true };
const OFEN: Ablauf = { platz: 'ofen', laeuft_allein: true };
const KUEHL: Ablauf = { platz: 'kühlschrank', laeuft_allein: true };
const RUHT: Ablauf = { platz: null, laeuft_allein: true };

const gleiche = (worte: string, a: Ablauf) => worte.split(' ').map((w): [string, Ablauf] => [w, a]);
/** Was über `VERBEN` hinaus in Rezepten steht. Handgriffe stehen dabei, damit das letzte Verb gewinnt. */
const ABLAUF = new Map<string, Ablauf>([
	...VERBEN.map((x): [string, Ablauf] => [x.name.toLocaleLowerCase('de'), { platz: x.platz, laeuft_allein: x.laeuft_allein }]),
	...gleiche('überbacken aufbacken fertigbacken gratinieren aufheizen', OFEN),
	...gleiche('simmern schmoren garen dämpfen einkochen reduzieren weiterköcheln', HERD_ALLEIN),
	...gleiche('braten andünsten dünsten anschwitzen anrösten rösten karamellisieren aufkochen erhitzen erwärmen frittieren ablöschen', HERD),
	...gleiche('gehen ziehen quellen marinieren einweichen abkühlen auskühlen trocknen', RUHT),
	...gleiche('kaltstellen durchkühlen gefrieren einfrieren', KUEHL),
	...gleiche('rühren umrühren unterrühren einrühren unterheben würfeln hacken schälen reiben formen ausrollen belegen bestreuen würzen salzen verteilen servieren abgießen', NICHTS)
]);
/** Kommt dieses Wort in Rezepten als Tätigkeit vor? */
export const kennt_verb = (wort: string): boolean => ABLAUF.has(wort.toLocaleLowerCase('de'));
/** Herd-Verben, die mit einer Gradzahl in den Ofen gehören („bei 180 °C schmoren“). */
const AUCH_IM_OFEN = /^(?:braten|schmoren|garen|rösten|dämpfen)$/;

/**
 * Wo ein Schritt läuft und ob ohne einen: aus dem letzten Verb im Satz
 * und der Hitze. „Bei 180 °C 40 Minuten backen“ gehört in den Ofen und
 * läuft allein, „Zwiebeln anbraten“ braucht die Hände. Sagt der Satz
 * nichts, bleibt beides leer.
 *
 * Den Ofen belegt ein Schritt auch, wenn danach noch etwas kommt: „45
 * Minuten backen, danach 10 Minuten ruhen lassen“.
 */
export function ablauf_ableiten(text: string, hitze: { grad: number | null; hitze: string | null } = { grad: null, hitze: null }): Ablauf {
	const worte = text.match(/\p{L}+/gu) ?? [];
	const verben = worte.flatMap((wort, i): Ablauf[] => {
		const klein = wort.toLocaleLowerCase('de');
		// Großgeschrieben ist es ein Hauptwort („nach dem Backen“), außer am Anfang.
		if (i > 0 && wort !== klein) return [];
		if ((klein === 'stellen' || klein === 'gestellt') && worte[i - 1]?.toLocaleLowerCase('de') === 'kalt') return [KUEHL];
		const a = ABLAUF.get(klein);
		return a ? [hitze.grad !== null && AUCH_IM_OFEN.test(klein) ? OFEN : a] : [];
	});
	const letztes = verben.at(-1);
	if (letztes) return letztes.platz !== 'ofen' && verben.some((v) => v.platz === 'ofen') ? { ...letztes, platz: 'ofen' } : letztes;
	if (hitze.grad !== null) return OFEN;
	return hitze.hitze ? HERD : NICHTS;
}

const gross = (t: string) => t.charAt(0).toLocaleUpperCase('de') + t.slice(1);

/** „Zwiebel, Öl und Hackfleisch anbraten.“, ohne Zutaten „Alles anbraten.“ */
export function satz_bauen(verb: Verb, zutaten: readonly string[]): string {
	if (verb.name === 'Vorheizen') return 'Ofen vorheizen.';
	const namen = [...new Set(zutaten.map((z) => z.trim()).filter(Boolean))];
	const was = namen.length > 1 ? `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}` : (namen[0] ?? 'Alles');
	return gross(`${was} ${verb.satz}.`);
}

/* --- Wächst der Satz noch mit? --------------------------------------- */

/**
 * Hat Styr diesen Satz aus Verb und Zutaten gebaut, und hat ihn seitdem
 * niemand geändert? Dann das Verb, sonst null. Gemerkt wird das nirgends:
 * Der Satz selbst zeigt es, auch nach dem Neuladen.
 */
export function verb_des_satzes(text: string, zutaten: readonly string[]): Verb | null {
	const bekannt = VERBEN.find((x) => satz_bauen(x, zutaten) === text);
	if (bekannt) return bekannt;
	const rest = text.match(/(?<= )(\p{Ll}+(?: lassen| stellen)?)\.$/u)?.[1];
	if (!rest) return null;
	const eigenes = eigenes_verb(rest);
	return satz_bauen(eigenes, zutaten) === text ? eigenes : null;
}

/** Ein Verb, das nicht in der Liste steht. */
export const eigenes_verb = (wort: string): Verb => {
	const satz = wort.trim().toLocaleLowerCase('de');
	return { name: gross(satz), satz, ...ablauf_ableiten(satz) };
};

/** So oft muss der Haushalt ein Verb schon geschrieben haben, bis Styr es anbietet. */
const AB_WIE_OFT = 3;
/** Kein Tun: „… bis sie weich werden.“ */
const KEIN_VERB = /^(?:lassen|werden|haben|können|sollen|müssen|stellen|legen|geben|nehmen|machen|lösen|warten|sein)$/;

/** Verben, mit denen in diesem Haushalt Sätze enden und die Styr nicht kennt, das häufigste zuerst. */
export function eigene_verben(texte: readonly string[], hoechstens = 6): string[] {
	const zahl = new Map<string, number>();
	for (const t of texte)
		for (const satz of t.split(/[.!;]\s*/)) {
			const wort = satz.trim().match(/ (\p{Ll}{3,}(?:en|ern|eln))$/u)?.[1];
			if (wort && !KEIN_VERB.test(wort) && !verb_finden(wort)) zahl.set(wort, (zahl.get(wort) ?? 0) + 1);
		}
	return [...zahl]
		.filter(([, n]) => n >= AB_WIE_OFT)
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
		.slice(0, hoechstens)
		.map(([wort]) => gross(wort));
}

/** Ein Schritt in einer Zeile, für Leiste und Zeitplan: der erste Satz ohne Punkt. */
export const kurz_text = (text: string): string =>
	(text.trim().match(/^.*?[.!?](?=\s+\p{Lu}|$)/su)?.[0] ?? text.trim()).replace(/[.!?]$/, '');

/** Noch kürzer, wo nur ein Wort Platz hat: „Zwiebel und Knoblauch würfeln.“ → „Würfeln“. */
export function kurz_verb(text: string): string {
	const worte = kurz_text(text).match(/\p{L}+/gu) ?? [];
	const verb = worte.findLast((w, i) => (i === 0 || w === w.toLocaleLowerCase('de')) && ABLAUF.has(w.toLocaleLowerCase('de')));
	return gross(verb ?? worte.at(-1) ?? '');
}
