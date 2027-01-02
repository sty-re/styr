<script lang="ts">
	/**
	 * Eine Stelle, die beim Lesen eines Fotos oder Textes unsicher war
	 * (lib/fraglich.ts). „Stimmt“ bestätigt sie; wer sie ändert, hat sie
	 * auch angesehen. An einer Zeile steht nur der Knopf, unter einem Satz
	 * dazu, was los ist.
	 */
	import { bestaetigen, ist_fraglich } from '#lib/fraglich';
	import type { RezeptEditor } from '#lib/rezept_editor.svelte';

	let { editor, was, name, satz = false }: { editor: RezeptEditor; /** Id oder `titel`, `portionen`. */ was: string; /** Zum Vorlesen, was da stimmt. */ name: string; satz?: boolean } = $props();
</script>

{#if ist_fraglich(editor.dok, was)}
	<span class="stimmt" class:satz>
		{#if satz}<span>Schlecht zu lesen</span>{/if}
		<button type="button" aria-label="{name} stimmt" onclick={() => editor.aendern((d) => bestaetigen(d, was))}>Stimmt</button>
	</span>
{/if}

<style>
	.stimmt {
		flex: none;
		display: inline-flex;
		align-items: center;
	}

	.satz {
		display: flex;
		justify-content: space-between;
		gap: var(--raum-4);
		margin-top: var(--raum-2);
		color: var(--schwere-warnung);
		font-size: 1.06rem;
	}

	button {
		min-width: 44px;
		min-height: 48px;
		padding: 0 0 0 var(--raum-4);
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: 1.06rem;
		font-weight: 600;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	button:active {
		opacity: 0.6;
	}
</style>
