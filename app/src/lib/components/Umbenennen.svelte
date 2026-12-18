<script lang="ts">
	/**
	 * Ein Lebensmittel umbenennen, mit Rückfrage, wenn der Name schon
	 * vergeben ist (2026-12-06). Genutzt von der Ergebniskarte im Scanner
	 * und vom Blatt „Vorrat ändern“.
	 *
	 * Schickt an die Aktionen `umbenennen` und `zusammenfuehren` von
	 * /vorrat (lib/server/zusammenfuehren.ts). Zusammenführen hat kein
	 * Rückgängig, deshalb das Aktionsblatt davor (action-sheets.md:
	 * „Use an action sheet … to offer choices related to an intentional
	 * action“).
	 */
	import { deserialize } from '$app/forms';
	import { pfad } from '#lib/pfad';
	import { invalidateAll } from '$app/navigation';
	import Aktionsblatt from './Aktionsblatt.svelte';
	import Eingabedialog from './Eingabedialog.svelte';

	let {
		lebensmittel,
		onfertig,
		onschliessen
	}: {
		/** Solange gesetzt, ist der Dialog offen. */
		lebensmittel: { id: string; name: string } | null;
		/** Nach Erfolg mit dem Namen, der jetzt gilt. */
		onfertig: (name: string) => void;
		onschliessen: () => void;
	} = $props();

	let beschaeftigt = $state(false);
	let fehler = $state<string | null>(null);
	let vergeben = $state<{ id: string; name: string } | null>(null);
	/** Was zuletzt getippt wurde: Nach „Abbrechen“ in der Rückfrage steht es wieder im Feld. */
	let getippt = $state<string | null>(null);

	$effect(() => {
		if (lebensmittel) {
			fehler = null;
			vergeben = null;
			getippt = null;
		}
	});

	async function senden(name: string, felder: Record<string, string>) {
		const form = new FormData();
		for (const [k, v] of Object.entries(felder)) form.set(k, v);
		const antwort = await fetch(pfad(`/vorrat?/${name}`), { method: 'POST', body: form, headers: { 'x-sveltekit-action': 'true' } });
		return deserialize(await antwort.text());
	}

	async function sichern(name: string) {
		if (!lebensmittel || beschaeftigt) return;
		if (name === lebensmittel.name) return onschliessen();
		getippt = name;
		beschaeftigt = true;
		fehler = null;
		try {
			const r = await senden('umbenennen', { lebensmittel: lebensmittel.id, name });
			if (r.type === 'failure') {
				fehler = String((r.data as { fehler?: string } | undefined)?.fehler ?? 'Das hat nicht geklappt.');
				return;
			}
			if (r.type !== 'success') throw new Error();
			const e = (r.data as { ergebnis: { art: 'umbenannt'; name: string } | { art: 'gibt_es'; ziel: { id: string; name: string } } }).ergebnis;
			if (e.art === 'gibt_es') {
				vergeben = e.ziel;
				return;
			}
			await invalidateAll();
			onfertig(e.name);
		} catch {
			fehler = 'Keine Verbindung zu Styr. Nichts geändert.';
		} finally {
			beschaeftigt = false;
		}
	}

	async function zusammenfuehren() {
		if (!lebensmittel || !vergeben || beschaeftigt) return;
		const ziel = vergeben;
		beschaeftigt = true;
		try {
			const r = await senden('zusammenfuehren', { quelle: lebensmittel.id, ziel: ziel.id });
			if (r.type !== 'success') {
				fehler =
					r.type === 'failure'
						? String((r.data as { fehler?: string } | undefined)?.fehler ?? 'Das hat nicht geklappt.')
						: 'Das hat nicht geklappt.';
				vergeben = null;
				return;
			}
			vergeben = null;
			await invalidateAll();
			onfertig(ziel.name);
		} catch {
			fehler = 'Keine Verbindung zu Styr. Nichts geändert.';
			vergeben = null;
		} finally {
			beschaeftigt = false;
		}
	}
</script>

<Eingabedialog
	offen={lebensmittel !== null && vergeben === null}
	titel="Umbenennen"
	text="Gilt überall: Vorrat, Liste, Rezepte."
	wert={getippt ?? lebensmittel?.name ?? ''}
	{beschaeftigt}
	{fehler}
	pflicht
	onsichern={sichern}
	{onschliessen}
/>

<Aktionsblatt
	offen={vergeben !== null}
	nachricht={vergeben
		? `„${vergeben.name}“ gibt es schon. Zusammenführen? Vorrat, Codes, Liste und Rezepte zeigen danach auf „${vergeben.name}“. Das lässt sich nicht zurücknehmen.`
		: undefined}
	aktionen={[{ text: 'Zusammenführen', tun: zusammenfuehren }]}
	onabbrechen={() => (vergeben = null)}
/>
