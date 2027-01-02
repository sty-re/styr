/**
 * Der letzte Wert, der nicht leer war (2026-12-14, aus der Torterei).
 *
 * Blätter fahren beim Schließen hinaus, sind also noch zu sehen, wenn
 * ihr Anlass schon weg ist. Ohne das fiele das Blatt „Vorrat ändern“
 * unterwegs leer in sich zusammen.
 *
 * `leeren` gehört an `onweg` von `Formblatt.svelte`: Danach ist der Inhalt
 * wieder abgebaut, und beim nächsten Öffnen steht nichts Getipptes von
 * vorher darin.
 */
export function zuletzt<T>(lesen: () => T | null | undefined) {
	let alt: T | null = null;
	let geleert = $state(0);
	const wert = $derived.by(() => {
		void geleert;
		const neu = lesen();
		if (neu != null) alt = neu;
		return alt;
	});
	return {
		get wert() {
			return wert;
		},
		leeren() {
			alt = null;
			geleert++;
		}
	};
}
