/**
 * Im Hintergrund beginnt keine Anfrage an einen Anbieter (docs/ki.md): Wer das
 * Telefon weglegt, soll nicht später erfahren, dass danach noch etwas
 * hinausging. Wartet, bis die Seite zu sehen ist, oder bis jemand abbricht.
 */
export function bis_sichtbar(signal: AbortSignal, seite: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | undefined = globalThis.document): Promise<void> {
	return new Promise((fertig) => {
		if (!seite || seite.visibilityState !== 'hidden' || signal.aborted) return fertig();
		const sehen = () => {
			if (seite.visibilityState === 'hidden' && !signal.aborted) return;
			seite.removeEventListener('visibilitychange', sehen);
			signal.removeEventListener('abort', sehen);
			fertig();
		};
		seite.addEventListener('visibilitychange', sehen);
		signal.addEventListener('abort', sehen);
	});
}
