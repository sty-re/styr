/**
 * Gesprochenes für Kurzbefehle und Sprachassistenten (2026-12-04).
 * Rein, ohne Server, damit es sich testen lässt.
 */

/**
 * „Milch, Butter und zwei Liter Sahne“ → drei Einträge. Siri diktiert
 * Aufzählungen genau so; getrennt wird an Komma, Semikolon, Zeilenumbruch,
 * „und“, „sowie“ und „plus“. „Salz und Pfeffer“ werden damit zwei
 * Posten – auf einer Einkaufsliste genau richtig. Nicht getrennt wird
 * am Dezimalkomma („1,5 kg“).
 */
export function aufzaehlung_trennen(text: string): string[] {
	return text
		// Ein Komma zwischen zwei Ziffern ist ein Dezimalkomma: „1,5 kg Zucker“
		// bleibt ein Eintrag (styr-intern #4).
		.split(/(?<!\d),|,(?!\d)|[;\n]|\s+(?:und|sowie|plus)\s+/i)
		.map((t) => t.trim().replace(/[.!?]+$/, '').trim())
		.filter((t) => t.length > 0)
		.slice(0, 20);
}

/** ["Milch"] → "Milch", ["A","B","C"] → "A, B und C". */
export function aufzaehlen(namen: string[]): string {
	if (namen.length <= 1) return namen[0] ?? '';
	return `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}`;
}

/** Der Satz, den Siri oder der Assistent danach vorliest. */
export function eingetragen_sagen(neu: string[], schon: string[]): string {
	const teile: string[] = [];
	if (neu.length > 0) teile.push(`${aufzaehlen(neu)} ${neu.length === 1 ? 'steht' : 'stehen'} jetzt auf der Einkaufsliste.`);
	if (schon.length > 0) teile.push(`${aufzaehlen(schon)} ${schon.length === 1 ? 'stand' : 'standen'} schon drauf.`);
	return teile.join(' ') || 'Ich habe nichts verstanden, was auf die Liste soll.';
}

/** Für „Was steht auf der Einkaufsliste?“, mit Laden: „Was brauchen wir bei ALDI?“ */
export function liste_sagen(posten: string[], laden?: string): string {
	if (posten.length === 0) return laden ? `Für ${laden} steht nichts auf der Liste.` : 'Die Einkaufsliste ist leer.';
	const verb = posten.length === 1 ? 'steht' : 'stehen';
	return laden
		? `Für ${laden} ${verb} auf der Liste: ${aufzaehlen(posten)}.`
		: `Auf der Einkaufsliste ${verb}: ${aufzaehlen(posten)}.`;
}
