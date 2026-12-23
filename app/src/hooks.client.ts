import type { HandleClientError } from '@sveltejs/kit/hooks';
import { aufnahmen_nachholen } from '#lib/aufnahme_schlange';

/* Was beim Aufnehmen ohne Netz im Gerät blieb, geht hoch, auch wenn die Seite dazu längst zu ist. */
void aufnahmen_nachholen();
window.addEventListener('online', () => void aufnahmen_nachholen());

/**
 * Netzfehler kennzeichnen (2026-12-06, styr-intern #6).
 *
 * SvelteKit 3 reicht einen gescheiterten `fetch` aus `use:enhance` nicht
 * mehr als `TypeError` weiter, sondern als `{ status: 500, message:
 * 'Internal Error' }`. `am_netz()` in `lib/netz.ts` erkannte einen
 * Netzfehler deshalb nur noch, wenn das Gerät selbst „offline“ meldete –
 * nicht, wenn es Empfang hat, Styr aber nicht erreicht (Tailscale aus,
 * schwaches Netz im Laden). Hier sieht man den ursprünglichen Fehler
 * noch und merkt es sich als `netz: true`.
 *
 * Als Netz zählt auch ein Gateway-Fehler (502–504): Den schickt der
 * Tailscale-Sidecar, wenn er Styr selbst nicht erreicht. Fehler aus einer
 * Aktion von Styr kommen als fertige Antwort und laufen hier nicht durch.
 */
export const handleError: HandleClientError = (eingang) => {
	const netz =
		(eingang.kind === 'unknown' && eingang.error instanceof TypeError) ||
		(eingang.kind === 'framework' && [502, 503, 504].includes(eingang.error.status));
	return netz ? { netz: true } : undefined;
};
