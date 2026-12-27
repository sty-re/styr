/**
 * Umschalter (`role="radiogroup"`) mit den Pfeiltasten, für die ganze App an
 * einer Stelle (routes/+layout.svelte, 2026-12-27): Der nächste bekommt den
 * Fokus und gilt, wie in jeder solchen Gruppe. Im Kontextmenü nicht, dort ist
 * mit der Wahl das Menü zu.
 */
export function umschalter_taste(e: KeyboardEvent): void {
	const weiter = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
	if (!weiter || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
	const knopf = (e.target as Element | null)?.closest<HTMLElement>('[role="radio"]');
	const gruppe = knopf?.closest('[role="radiogroup"]');
	if (!knopf || !gruppe || gruppe.closest('[role="menu"]')) return;
	const alle = [...gruppe.querySelectorAll<HTMLElement>('[role="radio"]:not(:disabled)')];
	const naechster = alle[(alle.indexOf(knopf) + weiter + alle.length) % alle.length];
	e.preventDefault();
	naechster.focus();
	// Wo ein zweiter Tipp die Wahl wieder aufhebt („Umluft“), nähme der Klick sie weg.
	if (naechster.getAttribute('aria-checked') !== 'true') naechster.click();
}
