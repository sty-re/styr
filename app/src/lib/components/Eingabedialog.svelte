<script lang="ts">
	/** Mengen, Namen und Überschriften haben ein einziges Feld. Styr prüft Hauscodes beim Sichern auf dem Server. */
	import { untrack } from 'svelte';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import Formblatt from './Formblatt.svelte';

	let {
		offen,
		titel,
		text,
		wert = '',
		bisher,
		platzhalter = '',
		aktion = 'Sichern',
		beschaeftigt = false,
		fehler = null,
		pflicht = false,
		onsichern,
		onschliessen
	}: {
		offen: boolean;
		titel: string;
		text?: string;
		wert?: string;
		/** Was jetzt gilt, wenn das Feld schon mit etwas anderem aufgeht. Steht es wieder da, gibt es nichts zu sichern. */
		bisher?: string;
		platzhalter?: string;
		aktion?: string;
		beschaeftigt?: boolean;
		fehler?: string | null;
		/** Ohne Eingabe bleibt die Aktion gesperrt. */
		pflicht?: boolean;
		onsichern: (wert: string) => void;
		onschliessen: () => void;
	} = $props();

	const id = $props.id();
	let eingabe = $state('');
	/** Nach einer Rückfrage geht es mit dem wieder auf, was schon getippt war. */
	const ungesichert = $derived(offen && bisher !== undefined && eingabe.trim() !== bisher);
	const gezeigt = zuletzt(() => (offen ? { titel, text, fehler, aktion, bisher: bisher ?? wert } : null));

	// Nur beim Öffnen vorbelegen. Nach einem Fehler bleibt die Eingabe stehen.
	$effect.pre(() => {
		if (offen) eingabe = untrack(() => wert);
	});

	function absenden(e: SubmitEvent) {
		e.preventDefault();
		if (beschaeftigt || (pflicht && !eingabe.trim())) return;
		onsichern(eingabe.trim());
	}
</script>

<Formblatt {offen} titel={gezeigt.wert?.titel ?? titel} klein tippen fragt={ungesichert ? 'immer' : true} ruht={aktion === 'Sichern' && eingabe.trim() === (gezeigt.wert?.bisher ?? '')} {onschliessen} onweg={gezeigt.leeren}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form={id} class="kopfknopf fett" disabled={beschaeftigt || (pflicht && !eingabe.trim())}>{gezeigt.wert?.aktion ?? aktion}</button>
	{/snippet}
	<form {id} onsubmit={absenden}>
		<div class="blatt-karte">
			<div class="blatt-zeile">
				<input
					class="blatt-feld links"
					bind:value={eingabe}
					placeholder={platzhalter}
					aria-label={gezeigt.wert?.titel ?? titel}
					aria-describedby={gezeigt.wert?.fehler || gezeigt.wert?.text ? id + '-text' : undefined}
					autocomplete="off"
					enterkeyhint="done"
					readonly={beschaeftigt}
				/>
			</div>
		</div>
		{#if gezeigt.wert?.fehler}
			<p id="{id}-text" class="blatt-fussnote blatt-fehler" role="alert">{gezeigt.wert.fehler}</p>
		{:else if gezeigt.wert?.text}
			<p id="{id}-text" class="blatt-fussnote">{gezeigt.wert.text}</p>
		{/if}
	</form>
</Formblatt>
