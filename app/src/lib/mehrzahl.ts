/**
 * Einzahl und Mehrzahl als dasselbe Lebensmittel (2026-12-04).
 *
 * "1 Zwiebel" im Rezept und "3 Zwiebeln" im Vorrat sollen auf denselben
 * Datensatz zeigen, sonst stimmt "Was kann ich kochen?" nicht. Styr rät
 * dafür keine Grammatik, sondern probiert beim Anlegen die häufigen
 * deutschen Endungen durch: -n, -en, -e, -er, -s. Gefunden wird nur, was
 * es schon gibt; ein Treffer ist also immer ein Name, den jemand selbst
 * getippt hat.
 *
 * Bewusst nicht: Umlaute (Apfel/Äpfel, Nuss/Nüsse). Die Regeln dafür
 * raten zu oft falsch; dort hilft weiter der Vorschlag beim Tippen.
 *
 * Seit 2026-12-06 (styr-intern #1) gilt jede Regel in **beide** Richtungen
 * gleich: Was "Eis" nicht zu "Ei" macht, macht auch "Ei" nicht zu "Eis".
 * Vorher galt die Sperre für kurze Wörter nur beim Abschneiden.
 * "-er" bildet ohne Umlaut fast nur bei Ei und Licht eine Mehrzahl; als
 * freie Regel machte es aus "Toaster" einen "Toast" und aus "Fischer"
 * einen "Fisch". Was dann noch zufällig passt ("Reis"/"Reise"), steht
 * in FALSCHE_FREUNDE.
 */

type Regel = {
	endung: string;
	/** Kürzester Wortstamm ohne die Endung. */
	stamm: number;
	/** Nur Stämme, auf die das passt. */
	nur?: RegExp;
};

const REGELN: Regel[] = [
	{ endung: 'n', stamm: 3 },
	{ endung: 'en', stamm: 3 },
	{ endung: 'e', stamm: 3 },
	{ endung: 'er', stamm: 2, nur: /(?:ei|licht|kind|rind|bild|brett|lied|kleid|nest|schild)$/ },
	{ endung: 's', stamm: 4 }
];

/** Paare, die nach den Regeln passen, aber zwei verschiedene Dinge sind. */
const FALSCHE_FREUNDE = new Set(
	[
		['reis', 'reise'],
		['kohl', 'kohle'],
		['schal', 'schale'],
		['grill', 'grille'],
		['rahm', 'rahmen'],
		['sekt', 'sekte'],
		['mai', 'mais']
	].flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`])
);

/** Andere Schreibweisen desselben Namens, klein geschrieben, ohne den Namen selbst. */
export function namensvarianten(name: string): string[] {
	const n = name.trim().toLowerCase();
	if (n.length < 2 || /\s/.test(n)) return [];
	const varianten = new Set<string>();
	for (const { endung, stamm, nur } of REGELN) {
		// Anhängen: Der Name selbst ist der Stamm.
		if (n.length >= stamm && (!nur || nur.test(n))) varianten.add(n + endung);
		// Abschneiden: Was übrig bleibt, ist der Stamm.
		if (n.endsWith(endung)) {
			const rest = n.slice(0, -endung.length);
			if (rest.length >= stamm && (!nur || nur.test(rest))) varianten.add(rest);
		}
	}
	varianten.delete(n);
	return [...varianten].filter((v) => !FALSCHE_FREUNDE.has(`${n}|${v}`));
}
