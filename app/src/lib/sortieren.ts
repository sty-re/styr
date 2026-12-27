/**
 * Umsortieren durch Ziehen (Svelte-Action, 2026-12-23), für die Schritte
 * im Rezepteditor, waagerecht wie senkrecht. Mit der Maus zieht man
 * gleich los, mit dem Finger nach einem langen Druck, damit Wischen weiter
 * rollt. Ein langer Druck ohne Bewegung öffnet das Menü, wie sonst auch.
 * Kommt ein zweiter Finger dazu, bleibt alles, wie es war.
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
	/** `wer`: die Nummer des Fingers, der zieht. `reihe` und `masse` gehören zusammen, so wie die Liste beim Messen stand. */
	type Zug = { wer: number; stelle: number; el: HTMLElement; x: number; y: number; roll: number; finger: boolean; bereit: boolean; zieht: boolean; reihe: HTMLElement[]; masse: { von: number; mass: number }[] };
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
		zug.reihe = teile();
		zug.masse = zug.reihe.map(lage);
		zug.el.dataset.zieht = '';
		if (zug.finger) tick();
	}

	/**
	 * Beim Ziehen kam oder ging ein Schritt, etwa weil jemand anderes
	 * gesichert hat. Dann wird neu gemessen, und der gezogene bleibt unter dem
	 * Finger. Sonst wanderte der, der jetzt an seiner alten Stelle steht.
	 * false: Den gezogenen gibt es nicht mehr.
	 */
	function nachmessen(z: Zug): boolean {
		const reihe = teile();
		if (reihe.length === z.reihe.length && reihe.every((el, i) => el === z.reihe[i])) return true;
		const stelle = reihe.indexOf(z.el);
		if (stelle < 0) return false;
		const masse = reihe.map(lage);
		z[a.senkrecht() ? 'y' : 'x'] += masse[stelle].von - z.masse[z.stelle].von;
		Object.assign(z, { reihe, masse, stelle });
		return true;
	}

	/** Wie weit gezogen ist und an welche Stelle das führt. */
	function ziel(z: Zug): { weg: number; ziel: number } {
		const weg = zeiger - (a.senkrecht() ? z.y : z.x) + gerollt() - z.roll;
		const ich = z.masse[z.stelle];
		const mitte = ich.von + ich.mass / 2 + weg;
		return { weg, ziel: z.masse.reduce((n, m, i) => (i !== z.stelle && mitte > m.von + m.mass / 2 ? n + 1 : n), 0) };
	}

	function zeichnen() {
		if (!zug?.zieht) return;
		const z = zug;
		if (!nachmessen(z)) return fertig();
		const { weg, ziel: nach } = ziel(z);
		const ich = z.masse[z.stelle];
		const luecke = z.masse[1] ? z.masse[1].von - z.masse[0].von - z.masse[0].mass : 0;
		const achse = a.senkrecht() ? 'translateY' : 'translateX';
		z.reihe.forEach((el, i) => {
			const px = i === z.stelle ? weg : i > z.stelle && i <= nach ? -(ich.mass + luecke) : i < z.stelle && i >= nach ? ich.mass + luecke : 0;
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
		if (zug) {
			// Wohin es mit zwei Fingern gehen soll, weiß niemand. Und das Loslassen soll nichts antippen.
			schlucken = zug.bereit;
			return fertig();
		}
		schlucken = false;
		if (e.button !== 0) return;
		const el = (e.target as HTMLElement).closest<HTMLElement>('[data-sortiere]');
		const stelle = el ? teile().indexOf(el) : -1;
		if (!el || stelle < 0) return;
		zug = { wer: e.pointerId, stelle, el, x: e.clientX, y: e.clientY, roll: gerollt(), finger: e.pointerType !== 'mouse', bereit: false, zieht: false, reihe: [], masse: [] };
		if (zug.finger) uhr = setTimeout(anheben, DRUCK_MS);
		window.addEventListener('pointermove', bewegt);
		window.addEventListener('pointerup', los);
		window.addEventListener('pointercancel', abbrechen);
	}

	function bewegt(e: PointerEvent) {
		if (e.pointerId !== zug?.wer) return;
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

	function los(e: PointerEvent) {
		if (e.pointerId !== zug?.wer) return;
		const z = zug;
		const rechteck = z.el.getBoundingClientRect();
		// Erst dann steht fest, welche Stelle er jetzt hat.
		const da = !z.bereit || nachmessen(z);
		const nach = z.zieht && da ? ziel(z).ziel : z.stelle;
		fertig();
		if (!z.bereit) return;
		schlucken = true;
		if (!da) return;
		if (!z.zieht) a.onmenue(z.stelle, rechteck);
		else if (nach !== z.stelle) a.onsortiert(z.stelle, nach);
	}
	const abbrechen = (e: PointerEvent) => {
		if (e.pointerId === zug?.wer) fertig();
	};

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
