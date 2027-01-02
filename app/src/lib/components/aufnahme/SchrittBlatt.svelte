<script lang="ts">
	/** Einen Schritt der Aufnahme berichtigen: Verb, Satz, Zeit, Foto, löschen. */
	import type { Handlung } from '#lib/aufnahme';
	import { dauer_text } from '#lib/schritt_details';
	import type { Rezeptschritt } from '#lib/rezept_dokument';
	import Formblatt from '../Formblatt.svelte';

	let blatt: Formblatt;
	let {
		schritt,
		laeuft,
		zeit_s,
		verben,
		ontun,
		onschliessen
	}: {
		schritt: Rezeptschritt | null;
		/** Seine Uhr läuft noch. */
		laeuft: boolean;
		zeit_s: number | null;
		verben: string[];
		ontun: (h: Handlung) => void;
		onschliessen: () => void;
	} = $props();

	let text = $state('');
	let minuten = $state('');
	let minuten_vorher = '';
	let s = $state.raw<Rezeptschritt | null>(null);
	let wechseln = $state(false);
	$effect(() => {
		if (!schritt || schritt.id === s?.id) {
			if (!schritt) s = null;
			return;
		}
		s = schritt;
		text = schritt.text;
		minuten = minuten_vorher = zeit_s === null ? '' : String(Math.round(zeit_s / 6) / 10).replace('.', ',');
		wechseln = false;
	});

	function tun(h: Handlung) {
		blatt.weg(() => {
			ontun(h);
			onschliessen();
		});
	}
	function fertig() {
		if (!s) return;
		if (text.trim() !== s.text) ontun({ art: 'text', schritt: s.id, text });
		if (minuten.trim() !== minuten_vorher) {
			const m = Number(minuten.trim().replace(',', '.'));
			if (!minuten.trim() || (Number.isFinite(m) && m > 0)) ontun({ art: 'zeit', schritt: s.id, sekunden: minuten.trim() ? Math.round(m * 60) : null });
		}
		onschliessen();
	}
</script>

<Formblatt bind:this={blatt} fragt offen={schritt !== null} titel="Schritt" klein {onschliessen}>
	{#snippet links(weg)}<button type="button" class="auf-kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="button" class="auf-kopfknopf" onclick={fertig}>Fertig</button>{/snippet}
	<form
		onsubmit={(e) => {
			e.preventDefault();
			fertig();
		}}
	>
		{#if wechseln}
			<div class="auf-worte verben">
				<button type="button" class="auf-text" onclick={() => (wechseln = false)}>Zurück</button>
				{#each verben as v (v)}<button type="button" class="auf-text" onclick={() => s && tun({ art: 'verb', verb: v, schritt: s.id })}>{v}</button>{/each}
			</div>
		{/if}
		<!-- Beim Verbwechsel bleiben die Eingaben für „Weiter bearbeiten“ im Blatt. -->
		<div hidden={wechseln}>
			<textarea bind:value={text} rows="3" aria-label="Was getan wird" placeholder="Was wird getan?"></textarea>
			<label class="auf-zeile">
				<span>{laeuft ? 'Zeit, läuft noch' : 'Minuten'}</span>
				<input bind:value={minuten} inputmode="decimal" placeholder={schritt?.dauer_s ? dauer_text(schritt.dauer_s) : 'keine'} autocomplete="off" enterkeyhint="done" />
			</label>
			<div class="auf-worte">
				<button type="button" class="auf-text" onclick={() => (wechseln = true)}>Anderes Verb</button>
				{#if schritt?.bildId}<button type="button" class="auf-text" onclick={() => s && tun({ art: 'foto', bild: null, schritt: s.id })}>Foto entfernen</button>{/if}
				<button type="button" class="auf-text rot" onclick={() => s && tun({ art: 'schritt_weg', schritt: s.id })}>Löschen</button>
			</div>
		</div>
		<button type="submit" hidden aria-label="Fertig"></button>
	</form>
</Formblatt>

<style>
	form {
		padding: var(--raum-2) 0 var(--raum-3);
	}

	textarea {
		width: 100%;
		margin-bottom: var(--raum-3);
		padding: 0;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		font-size: 1.4rem;
		line-height: 1.35;
		resize: none;
		outline: none;
	}
</style>
