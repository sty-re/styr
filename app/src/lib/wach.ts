/** Hält das Display an, solange gekocht wird. Gibt das Ende zurück, für `onMount`. */
type Sperre = { release: () => Promise<void>; addEventListener: (t: 'release', f: () => void) => void };

export function wach_halten(): () => void {
	const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sperre> } }).wakeLock;
	if (!wl) return () => {};
	let sperre: Sperre | null = null;
	let zu = false;
	const holen = async () => {
		if (zu || sperre || document.visibilityState !== 'visible') return;
		try {
			const s = await wl.request('screen');
			if (zu) return void s.release();
			sperre = s;
			s.addEventListener('release', () => (sperre = null));
		} catch {
			/* kein Strom, kein Recht: Dann geht das Display eben aus. */
		}
	};
	// Im Hintergrund fällt die Sperre, beim Zurückkommen neu holen.
	const sichtbar = () => void holen();
	document.addEventListener('visibilitychange', sichtbar);
	void holen();
	return () => {
		zu = true;
		document.removeEventListener('visibilitychange', sichtbar);
		void sperre?.release();
	};
}
