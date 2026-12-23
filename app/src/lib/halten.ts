/**
 * Einen Knopf gedrückt halten, um zu sprechen. Antippen bleibt ein
 * gewöhnlicher Klick. Sobald das Halten erkannt ist, folgt auf `beginnen`
 * **immer** genau eins von beiden: `loslassen`, oder `abbrechen`, wenn das
 * System den Finger übernimmt, die Seite verschwindet oder der Knopf. Wird
 * sie schon vorher ausgeblendet, beginnt es gar nicht.
 *
 * Der Knopf muss im Dokument bleiben, solange der Finger darauf liegt:
 * Safari meldet das Loslassen sonst niemandem. Unsichtbar darf er werden.
 *
 *     const am_knopf = halten({ … });
 *     <button use:am_knopf>
 */
export const HALTEN_MS = 400;

type Halten = { /** Nur dann zählt Halten, sonst ist es ein gewöhnlicher Knopf. */ gilt?: () => boolean; beginnen: () => void; loslassen: () => void; abbrechen: () => void };

export function halten(o: Halten): (knopf: HTMLElement) => { destroy: () => void } {
	return (knopf) => {
		let uhr: ReturnType<typeof setTimeout> | undefined;
		let finger: number | null = null;
		let haelt = false;
		/** Der Klick nach dem Halten zählt nicht. */
		let klick_gehoert_dazu = false;

		const ende = (gut: boolean) => {
			clearTimeout(uhr);
			finger = null;
			if (!haelt) return;
			haelt = false;
			if (gut) o.loslassen();
			else o.abbrechen();
		};
		const runter = (e: PointerEvent) => {
			if (e.button !== 0 || finger !== null || o.gilt?.() === false) return;
			klick_gehoert_dazu = false;
			finger = e.pointerId;
			uhr = setTimeout(() => {
				haelt = klick_gehoert_dazu = true;
				o.beginnen();
			}, HALTEN_MS);
		};
		const hoch = (e: PointerEvent) => void (e.pointerId === finger && ende(e.type === 'pointerup'));
		const verdeckt = () => void (document.visibilityState === 'hidden' && ende(false));
		const weg = () => ende(false);
		const klick = (e: MouseEvent) => {
			// Tastatur und VoiceOver klicken ohne Drücken (detail 0).
			if (klick_gehoert_dazu && e.detail !== 0) {
				e.preventDefault();
				e.stopImmediatePropagation();
			}
			klick_gehoert_dazu = false;
		};
		const menue = (e: Event) => void (o.gilt?.() !== false && e.preventDefault());

		knopf.addEventListener('pointerdown', runter);
		knopf.addEventListener('click', klick);
		knopf.addEventListener('contextmenu', menue);
		window.addEventListener('pointerup', hoch);
		window.addEventListener('pointercancel', hoch);
		document.addEventListener('visibilitychange', verdeckt);
		window.addEventListener('pagehide', weg);
		const destroy = () => {
			ende(false);
			knopf.removeEventListener('pointerdown', runter);
			knopf.removeEventListener('click', klick);
			knopf.removeEventListener('contextmenu', menue);
			window.removeEventListener('pointerup', hoch);
			window.removeEventListener('pointercancel', hoch);
			document.removeEventListener('visibilitychange', verdeckt);
			window.removeEventListener('pagehide', weg);
		};
		return { destroy };
	};
}
