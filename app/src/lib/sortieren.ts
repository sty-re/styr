/**
 * Umsortieren durch Ziehen (Svelte-Action, 2026-12-23), für die Schritte
 * im Rezepteditor, waagerecht wie senkrecht. Mit der Maus zieht man
 * gleich los, mit dem Finger nach einem langen Druck, damit Wischen weiter
 * rollt. Ein langer Druck ohne Bewegung öffnet das Menü, wie sonst auch.
 *
 * Sortierbar sind die Kinder mit `data-sortiere`. Die Tastatur bedient die
 * Komponente selbst (Alt und Pfeile).
 */
import type { Action } from 'svelte/action';
import { tick } from './haptik';

type Angaben = {
	senkrecht: () => boolean;
	onsortiert: (von: number, nach: number) => void;
	onmenue: (stelle: number, rechteck: DOMRect) => void;
};

const DRUCK_MS = 380;
const RAND_PX = 44;

export const sortierbar: Action<HTMLElement, Angaben> = (liste, angaben) => {
	let a = angaben!;
	type Zug = { stelle: number; el: HTMLElement; x: number; y: number; roll: number; finger: boolean; bereit: boolean; zieht: boolean; ziel: number; masse: { von: number; mass: number }[] };
	let zug: Zug | null = null;
	let uhr: ReturnType<typeof setTimeout> | undefined;
	let bild = 0;
	let zeiger = 0;
	let schlucken = false;

	const teile = () => [...liste.querySelectorAll<HTMLElement>(':scope > [data-sortiere]')];
	const lage = (el: HTMLElement) => (a.senkrecht() ? { von: el.offsetTop, mass: el.offsetHeight } : { von: el.offsetLeft, mass: el.offsetWidth });
	/** Der Behälter, der rollt: die Liste selbst oder einer darüber. */
	const roller = () => (liste.closest('[data-rollt]') as HTMLElement | null) ?? liste;
	const gerollt = () => (a.senkrecht() ? roller().scrollTop : roller().scrollLeft);

	function anheben() {
		if (!zug) return;
		zug.bereit = true;
		zug.masse = teile().map(lage);
		zug.el.dataset.zieht = '';
		if (zug.finger) tick();
	}

	function zeichnen() {
		if (!zug?.zieht) return;
		const z = zug;
		const weg = zeiger - (a.senkrecht() ? z.y : z.x) + gerollt() - z.roll;
		const ich = z.masse[z.stelle];
		const mitte = ich.von + ich.mass / 2 + weg;
		z.ziel = z.masse.reduce((n, m, i) => (i !== z.stelle && mitte > m.von + m.mass / 2 ? n + 1 : n), 0);
		const luecke = z.masse[1] ? z.masse[1].von - z.masse[0].von - z.masse[0].mass : 0;
		const achse = a.senkrecht() ? 'translateY' : 'translateX';
		teile().forEach((el, i) => {
			const px = i === z.stelle ? weg : i > z.stelle && i <= z.ziel ? -(ich.mass + luecke) : i < z.stelle && i >= z.ziel ? ich.mass + luecke : 0;
			el.style.transform = px ? `${achse}(${px}px)` : '';
		});
		// Am Rand rollt die Liste mit.
		const r = roller().getBoundingClientRect();
		const [anfang, ende] = a.senkrecht() ? [r.top, r.bottom] : [r.left, r.right];
		const schub = zeiger < anfang + RAND_PX ? -8 : zeiger > ende - RAND_PX ? 8 : 0;
		if (schub) roller().scrollBy(a.senkrecht() ? { top: schub } : { left: schub });
		bild = requestAnimationFrame(zeichnen);
	}

	function runter(e: PointerEvent) {
		schlucken = false;
		if (e.button !== 0) return;
		const el = (e.target as HTMLElement).closest<HTMLElement>('[data-sortiere]');
		const stelle = el ? teile().indexOf(el) : -1;
		if (!el || stelle < 0) return;
		zug = { stelle, el, x: e.clientX, y: e.clientY, roll: gerollt(), finger: e.pointerType !== 'mouse', bereit: false, zieht: false, ziel: stelle, masse: [] };
		if (zug.finger) uhr = setTimeout(anheben, DRUCK_MS);
		window.addEventListener('pointermove', bewegt);
		window.addEventListener('pointerup', los);
		window.addEventListener('pointercancel', abbrechen);
	}

	function bewegt(e: PointerEvent) {
		if (!zug) return;
		zeiger = a.senkrecht() ? e.clientY : e.clientX;
		const weit = Math.hypot(e.clientX - zug.x, e.clientY - zug.y);
		if (!zug.bereit) {
			if (zug.finger) {
				// Vor dem langen Druck bewegt: Das ist Rollen.
				if (weit > 8) fertig();
				return;
			}
			if (weit < 6) return;
			anheben();
		}
		if (!zug.zieht && weit > 4) {
			zug.zieht = true;
			liste.dataset.sortiert = '';
			bild = requestAnimationFrame(zeichnen);
		}
	}

	function los() {
		if (!zug) return;
		const { stelle, ziel, bereit, zieht, el } = zug;
		const rechteck = el.getBoundingClientRect();
		fertig();
		if (!bereit) return;
		schlucken = true;
		if (!zieht) a.onmenue(stelle, rechteck);
		else if (ziel !== stelle) a.onsortiert(stelle, ziel);
	}
	const abbrechen = () => fertig();

	function fertig() {
		clearTimeout(uhr);
		cancelAnimationFrame(bild);
		window.removeEventListener('pointermove', bewegt);
		window.removeEventListener('pointerup', los);
		window.removeEventListener('pointercancel', abbrechen);
		if (zug) delete zug.el.dataset.zieht;
		delete liste.dataset.sortiert;
		for (const el of teile()) el.style.transform = '';
		zug = null;
	}

	const beruehrt = (e: TouchEvent) => {
		if (zug?.bereit) e.preventDefault();
	};
	/* Ohne das schickt der Browser nach dem Loslassen noch einen Klick, und der träfe das Menü, das eben aufging. */
	const losgelassen = (e: TouchEvent) => {
		if (schlucken || zug?.bereit) e.preventDefault();
	};
	const klick = (e: MouseEvent) => {
		if (!schlucken) return;
		schlucken = false;
		e.preventDefault();
		e.stopPropagation();
	};
	const rechts = (e: MouseEvent) => {
		const el = (e.target as HTMLElement).closest<HTMLElement>('[data-sortiere]');
		if (!el) return;
		e.preventDefault();
		// Mit dem Finger kommt das nach dem langen Druck; den gibt es schon.
		if (zug?.finger) return;
		fertig();
		a.onmenue(teile().indexOf(el), el.getBoundingClientRect());
	};

	liste.addEventListener('pointerdown', runter);
	liste.addEventListener('touchmove', beruehrt, { passive: false });
	liste.addEventListener('touchend', losgelassen, { passive: false });
	liste.addEventListener('click', klick, true);
	liste.addEventListener('contextmenu', rechts);
	return {
		update(neu) {
			a = neu;
		},
		destroy() {
			fertig();
			liste.removeEventListener('pointerdown', runter);
			liste.removeEventListener('touchmove', beruehrt);
			liste.removeEventListener('touchend', losgelassen);
			liste.removeEventListener('click', klick, true);
			liste.removeEventListener('contextmenu', rechts);
		}
	};
};
