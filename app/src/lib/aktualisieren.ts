/** Wo Styr auf einen Zug nachlädt und wann es nach dem Aufwachen von selbst nachliest. */
import { aufgewacht } from './nachlesen';
import { bereiche } from './navigation';
import { keine_verbindung, neu_laden } from './netz';
import { ohne_basis } from './pfad';

export function erlaubt(weg: string): boolean {
	const p = ohne_basis(weg);
	// Die Scanstation hat ihren eigenen Abgleich. Der Editor und die Aufnahme halten Entwürfe im Gerät.
	return bereiche.some((b) => p.startsWith(b.pfad)) && !p.startsWith('/vorrat/station') && !/^\/rezepte\/[^/]+\/(bearbeiten|aufnehmen)/.test(p);
}

export const laden = async () => (await neu_laden()) || keine_verbindung();

/** Nach einer Minute im Hintergrund kann sich die Liste geändert haben. Offene Eingaben bleiben unberührt. */
export function beim_aufwachen() {
	let weg_seit: number | null = null;
	const sichtbarkeit = () => {
		if (document.visibilityState === 'hidden') weg_seit = Date.now();
		else if (weg_seit !== null) {
			const lange = Date.now() - weg_seit > 60_000;
			weg_seit = null;
			if (lange && !document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], input:focus, textarea:focus')) void aufgewacht();
		}
	};
	document.addEventListener('visibilitychange', sichtbarkeit);
	return () => document.removeEventListener('visibilitychange', sichtbarkeit);
}
