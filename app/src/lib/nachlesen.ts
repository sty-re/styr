/**
 * Die Daten der Seite frisch holen, auch wenn der Server gerade nicht
 * antwortet, und nie auf Kosten der Seite (lib/still.ts). Aus Pleje.
 */
import { refreshAll } from '$app/navigation';
import { page } from '$app/state';
import { still } from './still';
import { server_abwarten } from './wecken';

let hier = new AbortController();
/** Nach jedem Wechsel der Seite: Dort steht Frisches, auch wenn der Abruf für die davor noch hängt. */
export function seite_gewechselt() {
	hier.abort();
	hier = new AbortController();
}

async function hier_laden(): Promise<boolean> {
	const { href } = page.url;
	const da = await still(() => refreshAll(), hier.signal);
	// Ging inzwischen eine andere Seite auf, dort noch einmal: Vielleicht zeigt sie den Stand von vorhin, und die Zahlen im Rahmen sind noch die alten.
	return page.url.href === href ? da : hier_laden();
}

/**
 * Nach einer Änderung oder einer Meldung. Wachte Styr dabei auf, gilt, was das
 * Nachlesen danach ergibt. Kam das Frische aus einem anderen Grund nicht, holt
 * es Styr im Hintergrund nach: Sonst stünde der alte Stand da, und niemand sagte es.
 */
export async function laden(): Promise<boolean> {
	const { signal } = hier;
	if (await hier_laden()) return true;
	if (signal.aborted) return laeuft ?? false;
	void nachlesen();
	return false;
}

/** Ist der Server länger weg, so oft und in diesem Abstand noch einmal. Danach lädt Styr beim nächsten Aufwachen ohnehin. */
const VERSUCHE = 12;
const PAUSE_MS = 10_000;

let laeuft: Promise<boolean> | null = null;
let nochmal: ReturnType<typeof setTimeout> | undefined;

/** Lädt, sobald der Server wieder da ist. `true`, wenn es jetzt frisch dasteht. Bei `false` geht es im Hintergrund weiter. Wer dazwischen fragt, wartet mit. */
export function nachlesen(mal = 1): Promise<boolean> {
	clearTimeout(nochmal);
	return (laeuft ??= (async () => {
		let signal: AbortSignal;
		do {
			({ signal } = hier);
			if ((await server_abwarten()) && (await hier_laden())) return true;
			// Wachte Styr währenddessen auf, hing das in einer Leitung, die es nicht mehr gibt: von vorn.
		} while (signal.aborted);
		if (mal < VERSUCHE) nochmal = setTimeout(() => void nachlesen(mal + 1), PAUSE_MS);
		return false;
	})().finally(() => (laeuft = null)));
}

/** Eben aufgewacht. Was davor begann, hielte das hier sonst bis zu zwanzig Sekunden auf. */
export function aufgewacht(): Promise<boolean> {
	seite_gewechselt();
	return nachlesen();
}
