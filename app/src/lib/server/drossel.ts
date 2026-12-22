/**
 * Einfache Ratenbegrenzung im Speicher: höchstens so viele Vorgänge je
 * Schlüssel in einem gleitenden Fenster. Styr läuft als ein Prozess, ein
 * Neustart fängt von vorn an.
 */
export function drossel(hoechstens: number, fenster_ms: number) {
	const zeiten = new Map<string, number[]>();
	return {
		/** Zählt einen Vorgang. `false`, wenn es zu viele sind; er zählt dann nicht. */
		erlaubt(schluessel: string, jetzt = Date.now()): boolean {
			// Alte Einträge fallen weg, damit fremde Adressen den Speicher nicht füllen.
			if (zeiten.size > 1000) {
				for (const [k, z] of zeiten) if (z.every((t) => jetzt - t >= fenster_ms)) zeiten.delete(k);
			}
			const frisch = (zeiten.get(schluessel) ?? []).filter((t) => jetzt - t < fenster_ms);
			const ok = frisch.length < hoechstens;
			if (ok) frisch.push(jetzt);
			zeiten.set(schluessel, frisch);
			return ok;
		},
		leeren: () => zeiten.clear()
	};
}
