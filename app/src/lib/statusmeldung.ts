/** Sichtbare Rückmeldungen von Styr, vom einzelnen Satz bis zum Ergebnis eines Scans. */
import type { Action } from 'svelte/action';
import { ansagen } from './ansage';

/** Der sichtbare Text, ohne was in `data-stumm` steht. */
function text_von(k: Node): string {
	if (!(k instanceof HTMLElement)) return k.nodeType === Node.TEXT_NODE ? (k.textContent ?? '') : '';
	if (k.matches('[data-stumm]')) return '';
	return k.querySelector('[data-stumm]') ? [...k.childNodes].map(text_von).join(' ') : k.innerText;
}

/**
 * Die Anzeige liefert auch den Text zum Vorlesen. Ständige Anzeigen wie die Portionenzahl
 * sprechen erst, wenn sich ihr Wert ändert. Eine neu erschienene Meldung spricht gleich.
 * `data-stumm` lässt einen Teil weg, etwa die Knöpfe. Steht es an der Anzeige selbst, schweigt sie,
 * solange es dasteht: Eine Waage sagt erst das ruhige Gewicht.
 */
export const statusmeldung: Action<HTMLElement, 'aenderung' | undefined> = (knoten, wann) => {
	const lesen = () => (knoten.getAttribute('aria-label') ?? text_von(knoten)).trim().replace(/\s+/g, ' ');
	let zuletzt = wann === 'aenderung' ? lesen() : '';
	function melden() {
		if (knoten.matches('[data-stumm]')) return;
		const text = lesen();
		if (text === zuletzt) return;
		zuletzt = text;
		if (!text) return;
		// Ist inzwischen ein anderer Schritt dran oder liegt ein Blatt darüber, gehört die Stimme ihm.
		ansagen(() => {
			// Zwischen Vormerken und Sprechen kann die Anzeige stumm geworden sein, etwa wenn das Gewicht wieder schwankt.
			if (knoten.matches('[data-stumm]')) return;
			if (!knoten.isConnected || !knoten.getClientRects().length || knoten.closest('[inert]')) return;
			const oben = document.activeElement?.closest('dialog:modal') ?? document.querySelector('dialog:modal');
			if (oben && !oben.contains(knoten)) return;
			return zuletzt;
		});
	}
	melden();
	const wache = new MutationObserver(melden);
	wache.observe(knoten, { subtree: true, childList: true, characterData: true, attributeFilter: ['aria-label', 'data-stumm'] });
	return { destroy: () => wache.disconnect() };
};
