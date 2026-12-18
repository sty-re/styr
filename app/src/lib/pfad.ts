/**
 * Laufzeit-Basis-Pfad für Home Assistant Ingress (und leer im Normalbetrieb).
 *
 * Im Browser liefert `resolve('/')` aus `$app/paths` dank SvelteKit 3
 * (`paths.relative: true`) automatisch `/api/hassio_ingress/<token>/`.
 * Beim SSR kommt derselbe Wert aus `page.data.basis` (gesetzt in
 * `routes/+layout.server.ts` aus `locals.ingressPfad`).
 * Im Normalbetrieb ist `basis()` leer – dann geben `pfad()` und
 * `ohne_basis()` jeden Pfad unverändert zurück.
 */
import { resolve } from '$app/paths';
import { page } from '$app/state';

export function basis(): string {
	if (typeof window !== 'undefined') {
		return resolve('/').replace(/\/$/, '');
	}
	try {
		return page.data?.basis ?? '';
	} catch {
		return '';
	}
}

/** Setzt bei Bedarf den aktiven Basis-Pfad vor einen App-Pfad (`/heute` → `/api/hassio_ingress/…/heute`). */
export function pfad(ziel: string): string {
	if (!ziel.startsWith('/') || ziel.startsWith('//')) return ziel;
	const b = basis();
	if (!b || ziel === b || ziel.startsWith(`${b}/`) || ziel.startsWith(`${b}?`)) return ziel;
	return `${b}${ziel}`;
}

/** Entfernt einen aktiven Basis-Pfad vom Pfadnamen (für Vergleiche wie `ohne_basis(page.url.pathname)`). */
export function ohne_basis(pathname: string): string {
	const b = basis();
	if (b && (pathname === b || pathname.startsWith(`${b}/`))) {
		return pathname.slice(b.length) || '/';
	}
	return pathname;
}

/** Cookie-`path` unter Berücksichtigung des Basis-Pfads (`/` → `/api/hassio_ingress/…/`). */
export function cookie_pfad(sub = '/'): string {
	const b = basis();
	if (!b) return sub;
	if (sub === '/') return `${b}/`;
	return sub.startsWith('/') ? `${b}${sub}` : `${b}/${sub}`;
}
