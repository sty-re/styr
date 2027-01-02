/** Sichtbare Rückmeldungen von Styr, vom einzelnen Satz bis zum Ergebnis eines Scans. */
import type { Action } from 'svelte/action';
import { ansagen } from './ansage';

/**
 * Die Anzeige liefert auch den Text zum Vorlesen. Ständige Anzeigen wie die Portionenzahl
 * sprechen erst, wenn sich ihr Wert ändert. Eine neu erschienene Meldung spricht gleich.
 */
export const statusmeldung: Action<HTMLElement, 'aenderung' | undefined> = (knoten, wann) => {
	const lesen = () => (knoten.getAttribute('aria-label') ?? knoten.innerText).trim().replace(/\s+/g, ' ');
	let zuletzt = wann === 'aenderung' ? lesen() : '';
	function melden() {
		const text = lesen();
		if (text === zuletzt) return;
		zuletzt = text;
		if (!text) return;
		// Ist inzwischen ein anderer Schritt dran oder liegt ein Blatt darüber, gehört die Stimme ihm.
		ansagen(() => {
			if (!knoten.isConnected || !knoten.getClientRects().length || knoten.closest('[inert]')) return;
			const oben = document.activeElement?.closest('dialog:modal') ?? document.querySelector('dialog:modal');
			if (oben && !oben.contains(knoten)) return;
			return zuletzt;
		});
	}
	melden();
	const wache = new MutationObserver(melden);
	wache.observe(knoten, { subtree: true, childList: true, characterData: true, attributeFilter: ['aria-label'] });
	return { destroy: () => wache.disconnect() };
};
