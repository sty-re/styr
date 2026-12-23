/**
 * Strg/Cmd+Z in einem Textfeld (2026-12-23): Solange das Feld selbst etwas
 * zurückzunehmen hat, macht das der Browser, Wort für Wort wie gewohnt.
 * Erst danach ist der Editor dran. Der Browser verrät nicht, ob er noch
 * etwas hat, deshalb zählt das hier mit.
 */
type Stand = { anfang: string; wieder: number };
const staende = new WeakMap<Element, Stand>();
type Textfeld = HTMLInputElement | HTMLTextAreaElement;

export const ist_textfeld = (x: EventTarget | null): x is Textfeld =>
	x instanceof HTMLTextAreaElement || (x instanceof HTMLInputElement && !/^(?:checkbox|radio|file|button|submit|time)$/.test(x.type));

/** Das Feld ist betreten, oder der Editor hat seinen Inhalt ersetzt. */
export function feld_beginnt(x: EventTarget | null) {
	if (ist_textfeld(x)) staende.set(x, { anfang: x.value, wieder: 0 });
}

export function feld_geaendert(e: Event) {
	const s = ist_textfeld(e.target) ? staende.get(e.target) : undefined;
	if (!s) return;
	const art = (e as InputEvent).inputType;
	s.wieder = art === 'historyUndo' ? s.wieder + 1 : art === 'historyRedo' ? Math.max(0, s.wieder - 1) : 0;
}

/** Hat das Feld selbst noch etwas zurückzunehmen oder zu wiederholen? */
export function feld_kann(x: EventTarget | null, richtung: 'zurueck' | 'vor'): boolean {
	const s = ist_textfeld(x) ? staende.get(x) : undefined;
	if (!s) return false;
	return richtung === 'zurueck' ? (x as Textfeld).value !== s.anfang : s.wieder > 0;
}
