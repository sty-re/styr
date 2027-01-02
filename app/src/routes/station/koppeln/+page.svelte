<script lang="ts">
	/**
	 * Koppelseite einer Scanstation (styr-intern #74). Gebaut für ein Display
	 * auf Armlänge ohne Tastatur: Das Feld hat den Fokus, der Scanner
	 * tippt den Strichcode aus Styr hinein und schickt ihn mit Enter ab.
	 */
	import { enhance } from '$app/forms';
	import { befristen, gescheitert, uebernehmen } from '#lib/netz';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const fehler = $derived(form?.fehler ?? data.fehler);
	let feld: HTMLInputElement | undefined = $state();
	let sendet = $state(false);

	$effect(() => {
		feld?.focus();
	});
</script>

<svelte:head><title>Station koppeln – Styr</title></svelte:head>

<Seite>
	<div class="koppeln">
		<Symbol name="strichcode" groesse="2.6em" />
		<h1>Scanstation koppeln</h1>
		<p>
			In Styr am iPhone: <strong>Einstellungen › Scanstationen › Koppeln</strong>. Den Strichcode vor den
			Scanner halten oder den Code hier eintippen.
		</p>
		<form
			method="POST"
			use:enhance={(hinaus) => {
				sendet = true;
				befristen(hinaus);
				return async (eingang) => {
					sendet = false;
					if (!gescheitert(eingang.result)) await uebernehmen(eingang);
					feld?.focus();
				};
			}}
		>
			<label class="nur-vorlesen" for="code">Koppelcode</label>
			<input
				id="code"
				name="code"
				bind:this={feld}
				autocomplete="off"
				autocapitalize="characters"
				spellcheck="false"
				placeholder="ABCDE-FGH23"
				enterkeyhint="go"
			/>
			<button type="submit" disabled={sendet}>Koppeln</button>
		</form>
		{#if fehler}
			<p class="fehler" role="alert">{fehler}</p>
		{/if}
	</div>
</Seite>

<style>
	.koppeln {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--raum-3);
		padding: var(--raum-6) 0 var(--raum-7);
		color: var(--text-dritt);
	}
	h1 {
		font-size: var(--titel-2);
		font-weight: 600;
		color: var(--text);
		margin: var(--raum-2) 0 0;
	}
	p {
		font-size: var(--koerper);
		color: var(--text-zweit);
		max-width: 30rem;
		margin: 0;
	}
	form {
		display: flex;
		gap: var(--raum-3);
		margin-top: var(--raum-3);
	}
	input {
		font: inherit;
		font-size: var(--titel-3);
		font-family: ui-monospace, monospace;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		width: 13ch;
		padding: var(--raum-2) var(--raum-3);
		border-radius: var(--radius-rund);
		border: 1px solid var(--linie-stark);
		background: var(--flaeche-hoch);
		color: var(--text);
	}
	button {
		min-height: var(--zeile);
		padding: 0 var(--raum-5);
		border: none;
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.fehler {
		color: var(--schwere-kritisch);
		font-size: var(--unterzeile);
	}

	button:disabled {
		background: var(--ruhend);
		color: var(--text-zweit);
		cursor: default;
	}
</style>
