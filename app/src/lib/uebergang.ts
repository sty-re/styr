/**
 * Schieben wie in einer iOS-Navigation (2026-12-05).
 *
 * Geht es innerhalb eines Bereichs eine Ebene tiefer (Rezepte → Rezept),
 * schiebt sich die neue Seite von rechts herein, die alte rückt ein
 * Stück nach links und dunkelt ab. Zurück läuft es umgekehrt. Tabs
 * wechseln ohne Bewegung, wie im System. motion.md: kurz, zweckmäßig,
 * bei „Bewegung reduzieren“ gar nicht.
 *
 * Die Zurück-Wischgeste vom Rand animiert Safari schon selbst. Damit es
 * nicht doppelt schiebt, bewegt sich ein Zurück aus der Geschichte nur,
 * wenn es vom Knopf „‹ …“ kam (`zurueck_per_knopf()`) oder der Browser
 * ausdrücklich sagt, dass er selbst nichts gezeigt hat
 * (`hasUAVisualTransition === false`).
 *
 * Umgesetzt mit View Transitions (Safari 18). Wo es die nicht gibt,
 * wechselt die Seite wie bisher.
 */
import type { onNavigate } from '$app/navigation';
import { ohne_basis } from './pfad';

type OnNavigate = Parameters<Parameters<typeof onNavigate>[0]>[0];

let per_knopf = false;
let ua_zeigt: boolean | undefined;

/** Vor `history.back()` aus einem Zurück-Knopf aufrufen. */
export function zurueck_per_knopf() {
	per_knopf = true;
}

if (typeof window !== 'undefined') {
	// Im Einfangen, also vor SvelteKits eigenem popstate-Lauscher.
	window.addEventListener(
		'popstate',
		(e) => {
			ua_zeigt = (e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition;
		},
		{ capture: true }
	);
}

const teile = (pfad: string) => pfad.split('/').filter(Boolean);

/** Für `onNavigate` im Layout. */
export function uebergang(nav: OnNavigate) {
	const knopf = per_knopf;
	per_knopf = false;
	const ua = ua_zeigt;
	ua_zeigt = undefined;

	const doc = document as Document & {
		startViewTransition?: (f: () => Promise<void>) => { finished: Promise<void> };
	};
	if (!doc.startViewTransition) return;
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	if (!nav.from || !nav.to || nav.from.url.origin !== nav.to.url.origin) return;

	const von = teile(ohne_basis(nav.from.url.pathname));
	const nach = teile(ohne_basis(nav.to.url.pathname));
	if (von[0] !== nach[0] || von.length === nach.length) return;
	if (nav.type === 'popstate' && !knopf && ua !== false) return;
	// In der geteilten Ansicht (rezepte/+layout.svelte) bleibt die Liste
	// stehen; nur der Inhalt wechselt, wie am iPad. Nichts schiebt.
	if (matchMedia('(min-width: 1100px)').matches) return;

	const richtung = nach.length > von.length ? 'vor' : 'zurueck';
	return new Promise<void>((bereit) => {
		document.documentElement.dataset.richtung = richtung;
		const t = doc.startViewTransition!(async () => {
			bereit();
			await nav.complete;
		});
		t.finished.finally(() => delete document.documentElement.dataset.richtung);
	});
}
