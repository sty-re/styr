/**
 * „+“ für ein neues Rezept (2026-12-06, seit 2026-12-23 ohne Dialog): Es
 * legt einen leeren Entwurf an und öffnet gleich den Editor. Wer dort als
 * Name den Link zu einem Rezept im Netz einfügt, bekommt es von der
 * Webseite geholt (lib/server/rezept_import.ts), das dauert ein, zwei
 * Sekunden. Ein Entwurf, in den nichts kam, verschwindet beim Verlassen.
 */
import { deserialize } from '$app/forms';
import { goto } from '$app/navigation';
import { hinweis_zeigen } from './hinweis.svelte';
import { am_netz, keine_verbindung, offline } from './netz';
import { pfad } from './pfad';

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
	if (beginnt) return;
	if (offline()) return keine_verbindung();
	beginnt = true;
	try {
		const a = await fetch(pfad('/rezepte/neu'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
		if (!a.ok) throw new Error(String(a.status));
		const { id } = (await a.json()) as { id: string };
		await goto(pfad(`/rezepte/${id}/bearbeiten`));
	} catch (f) {
		if (am_netz(f)) keine_verbindung();
		else hinweis_zeigen({ text: 'Das hat nicht geklappt.' });
	} finally {
		beginnt = false;
	}
}

/** Holt das Rezept von der Webseite. Entweder der Weg dorthin oder ein Satz, warum es nicht ging. */
export async function rezept_holen(link: string): Promise<{ weg: string } | { fehler: string }> {
	const daten = new FormData();
	daten.set('titel', link.trim());
	try {
		const a = await fetch(pfad('/rezepte?/anlegen'), { method: 'POST', body: daten, headers: { 'x-sveltekit-action': 'true' } });
		const e = deserialize(await a.text());
		if (e.type === 'redirect') return { weg: e.location };
		return { fehler: e.type === 'failure' && typeof e.data?.fehler === 'string' ? e.data.fehler : 'Das hat nicht geklappt.' };
	} catch (f) {
		return { fehler: am_netz(f) ? 'Keine Verbindung. Später noch einmal versuchen.' : 'Das hat nicht geklappt.' };
	}
}
