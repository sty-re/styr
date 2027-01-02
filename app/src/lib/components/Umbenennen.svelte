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
	import { aktion_rufen, neu_laden, zur_anmeldung } from '#lib/netz';
	import { pfad } from '#lib/pfad';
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

	/** Schickt es ab. Geht es schief, steht der Grund unter dem Feld, und zurück kommt `null`. */
	async function senden<T>(name: string, felder: Record<string, string>): Promise<T | null> {
		const r = await aktion_rufen<T>(pfad(`/vorrat?/${name}`), felder);
		if (r.art === 'ok') return r.daten;
		if (r.art === 'abgemeldet') zur_anmeldung();
		// Vielleicht ging nur die Antwort verloren. Was gilt, steht gleich da, und noch einmal schadet nicht.
		else if (r.art === 'netz') void neu_laden();
		fehler = r.art === 'nein' ? (r.fehler ?? 'Das hat nicht geklappt.') : 'Keine Verbindung zu Styr. Bitte noch einmal versuchen.';
		return null;
	}

	async function sichern(name: string) {
		if (!lebensmittel || beschaeftigt) return;
		if (name === lebensmittel.name) return onschliessen();
		getippt = name;
		beschaeftigt = true;
		fehler = null;
		try {
			const r = await senden<{ ergebnis: { art: 'umbenannt'; name: string } | { art: 'gibt_es'; ziel: { id: string; name: string } } }>('umbenennen', { lebensmittel: lebensmittel.id, name });
			if (!r) return;
			const e = r.ergebnis;
			if (e.art === 'gibt_es') {
				vergeben = e.ziel;
				return;
			}
			await neu_laden();
			onfertig(e.name);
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
			vergeben = null;
			if (!r) return;
			await neu_laden();
			onfertig(ziel.name);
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
	bisher={lebensmittel?.name ?? ''}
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
