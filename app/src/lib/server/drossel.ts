/**
 * Einfache Ratenbegrenzung im Speicher: höchstens so viele Vorgänge je
 * Schlüssel in einem gleitenden Fenster. Styr läuft als ein Prozess, ein
 * Neustart fängt von vorn an.
 */

/** Mehr Schlüssel merkt sich keine Drossel. Kommen mehr, fällt der heraus, der am längsten nichts tat. */
export const DROSSEL_PLAETZE = 1000;

export function drossel(hoechstens: number, fenster_ms: number) {
	const zeiten = new Map<string, number[]>();
	const frisch = (schluessel: string, jetzt: number) =>
		(zeiten.get(schluessel) ?? []).filter((t) => jetzt - t < fenster_ms);
	return {
		/** Sind es schon zu viele? Zählt nicht. */
		gesperrt: (schluessel: string, jetzt = Date.now()): boolean => frisch(schluessel, jetzt).length >= hoechstens,
		/** Zählt einen Vorgang. `false`, wenn es zu viele sind; er zählt dann nicht. */
		erlaubt(schluessel: string, jetzt = Date.now()): boolean {
			const z = frisch(schluessel, jetzt);
			const ok = z.length < hoechstens;
			if (ok) z.push(jetzt);
			// Neu eingefügt steht er hinten: Vorn ist immer der älteste.
			zeiten.delete(schluessel);
			if (zeiten.size >= DROSSEL_PLAETZE) zeiten.delete(zeiten.keys().next().value!);
			zeiten.set(schluessel, z);
			return ok;
		},
		leeren: () => zeiten.clear(),
		groesse: () => zeiten.size
	};
}
