/**
 * „+“ für ein neues Rezept (2026-12-06, seit 2026-12-23 ohne Dialog): Es
 * legt einen leeren Entwurf an und öffnet gleich den Editor. Wer dort als
 * Name den Link zu einem Rezept im Netz einfügt, bekommt es von der
 * Webseite geholt (lib/server/rezept_import.ts), das dauert ein, zwei
 * Sekunden. Ein Entwurf, in den nichts kam, verschwindet beim Verlassen.
 */
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { hinweis_zeigen } from './hinweis.svelte';
import { keine_verbindung, offline } from './netz';
import { pfad } from './pfad';
import { neues_rezept as anlegen } from './rezept_leitung';

export const ist_link = (t: string) => /^(https?:\/\/|[\w-]+(\.[\w-]+)+\/)\S*$/i.test(t.trim());
export const host = (t: string) => {
	try {
		return new URL(/^https?:/i.test(t) ? t : `https://${t}`).hostname.replace(/^www\./, '');
	} catch {
		return 'der Seite';
	}
};

let beginnt = false;

export async function neues_rezept() {
	const wer = page.data.benutzer?.id;
	if (beginnt || !wer) return;
	if (offline()) return keine_verbindung();
	beginnt = true;
	try {
		const a = await anlegen(wer);
		if (a.art === 'da') await goto(pfad(`/rezepte/${a.id}/bearbeiten`));
		else if (a.art === 'netz') keine_verbindung();
		// Die Seite gehört noch jemandem, der hier nicht mehr angemeldet ist.
		else if (a.art === 'abgemeldet') location.assign(pfad('/rezepte'));
		else hinweis_zeigen({ text: 'Das hat nicht geklappt.' });
	} finally {
		beginnt = false;
	}
}
